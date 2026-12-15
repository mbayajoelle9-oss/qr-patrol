// Tests de la logique Sentinelle sans base de données (modèles simulés) : npm run test:sentinel
process.env.JWT_SECRET = 't'; process.env.QR_SECRET = 't'; process.env.MEDIA_SECRET = 't';
const assert = require('assert');
const path = require('path');
const src = (p) => path.join(__dirname, '..', 'src', p);

// --- Simulation minimale des modèles ---------------------------------------
const models = require(src('models'));
const store = { events: [], alerts: [], sensors: new Map(), now: new Date() };
let patrolling = false;
const site = {
  _id: 's1', name: 'Shop Gombe', security: { mode: 'auto', openHours: [{ days: [1, 2, 3, 4, 5], from: '08:00', to: '18:00' }], cooldownSeconds: 120, confirmWindowSeconds: 90 },
};
const org = { modules: ['patrol', 'sentinel', 'shop'] };
models.Site.findById = async () => site;
models.Organization.findById = () => ({ select: async () => org });
models.Sensor.updateOne = async (q, u) => { const s = store.sensors.get(String(q._id)); if (s) Object.assign(s, u); };
models.Patrol.exists = async () => (patrolling ? { _id: 'p' } : null);
models.SensorEvent.create = async (d) => { const e = { _id: `e${store.events.length}`, ...d }; store.events.push(e); return e; };
models.SensorEvent.findOne = (q) => ({
  sort: async () =>
    [...store.events].reverse().find((e) =>
      e.site === q.site && q.type.$in.includes(e.type) && e.at >= q.at.$gte && e.expected === q.expected &&
      (q.kind.$ne ? e.kind !== q.kind.$ne : e.kind === q.kind)) || null,
});
models.Alert.findOne = (q) => ({
  sort: async () =>
    [...store.alerts].reverse().find((a) => a.type === q.type && !a.acknowledged && a.site === q.site && a.createdAt >= q.createdAt.$gte) || null,
});
const alertsSvc = require(src('services/alerts'));
alertsSvc.raiseAlert = async (d) => {
  const a = { _id: `a${store.alerts.length}`, occurrences: 1, acknowledged: false, createdAt: store.now, ...d };
  a.save = async () => {}; a.toJSON = () => a;
  store.alerts.push(a); return a;
};
require(src('services/notifier')).dispatchAlert = async () => []; // pas de SMS dans ce test
const sentinel = require(src('services/sentinel'));
const realProcess = sentinel.processEvent;
sentinel.processEvent = (sensor, input, now) => { store.now = now; return realProcess(sensor, input, now); };
const crypto = require(src('services/sensorCrypto'));

const monday = (h, m = 0) => { const d = new Date(2026, 11, 14, h, m); return d; }; // lundi 14 déc. 2026
const sunday = (h) => new Date(2026, 11, 13, h);
const wifi = { _id: 'w1', organization: 'o1', site: 's1', kind: 'wifi_node', name: 'Wi-Fi réserve', zone: 'Réserve', status: 'online' };
const cam = { _id: 'c1', organization: 'o1', site: 's1', kind: 'camera', name: 'Caméra entrée', zone: 'Entrée', status: 'online' };
store.sensors.set('w1', wifi); store.sensors.set('c1', cam);
const reset = () => { store.events.length = 0; store.alerts.length = 0; patrolling = false; };

(async () => {
  // 1. Horaires d'ouverture
  assert.strictEqual(sentinel.isOpenNow(site, monday(10)), true);
  assert.strictEqual(sentinel.isOpenNow(site, monday(19)), false);
  assert.strictEqual(sentinel.isOpenNow(site, sunday(10)), false);
  assert.strictEqual(sentinel.isArmed(site, monday(10)), false);
  assert.strictEqual(sentinel.isArmed(site, monday(23)), true);
  const night = { security: { mode: 'auto', openHours: [{ days: [5], from: '22:00', to: '06:00' }] } }; // vendredi soir -> samedi matin
  assert.strictEqual(sentinel.isOpenNow(night, new Date(2026, 11, 11, 23)), true); // ven 23h
  assert.strictEqual(sentinel.isOpenNow(night, new Date(2026, 11, 12, 3)), true); // sam 3h
  assert.strictEqual(sentinel.isOpenNow(night, new Date(2026, 11, 12, 7)), false);
  assert.strictEqual(sentinel.isArmed({ security: { mode: 'disarmed' } }, monday(23)), false);
  assert.strictEqual(sentinel.isArmed({ security: { mode: 'armed', openHours: [] } }, monday(10)), true);
  console.log('✔ horaires et armement');

  // 2. Pas d'alerte pendant les heures d'ouverture, ni quand un agent est en ronde
  reset();
  let r = await sentinel.processEvent(wifi, { type: 'presence' }, monday(10));
  assert.strictEqual(r.alert, null); assert.strictEqual(r.event.expected, true);
  patrolling = true;
  r = await sentinel.processEvent(wifi, { type: 'presence' }, monday(23));
  assert.strictEqual(r.alert, null);
  console.log('✔ aucune fausse alerte en journée ou pendant une ronde');

  // 3. Wi-Fi seul la nuit = « à vérifier » ; répétition = même alerte, compteur incrémenté
  reset();
  const t0 = monday(23);
  r = await sentinel.processEvent(wifi, { type: 'presence', at: t0 }, t0);
  assert.strictEqual(r.alert.type, 'intrusion'); assert.strictEqual(r.alert.level, 'warning'); assert.strictEqual(r.alert.confirmed, false);
  const t1 = new Date(t0.getTime() + 20000);
  r = await sentinel.processEvent(wifi, { type: 'motion', at: t1 }, t1);
  assert.strictEqual(store.alerts.length, 1); assert.strictEqual(store.alerts[0].occurrences, 2);
  console.log('✔ Wi-Fi seul : alerte « à vérifier », sans doublon');

  // 4. La caméra confirme dans la fenêtre : alerte promue en critique
  const t2 = new Date(t0.getTime() + 40000);
  r = await sentinel.processEvent(cam, { type: 'person', at: t2 }, t2);
  assert.strictEqual(store.alerts.length, 1); assert.strictEqual(store.alerts[0].confirmed, true); assert.strictEqual(store.alerts[0].level, 'critical');
  console.log('✔ Wi-Fi + caméra : intrusion confirmée');

  // 5. Caméra seule hors fenêtre de confirmation : pas de confirmation croisée
  reset();
  r = await sentinel.processEvent(wifi, { type: 'presence', at: t0 }, t0);
  const late = new Date(t0.getTime() + 5 * 60000);
  store.alerts[0].acknowledged = true; // l'alerte précédente a été traitée
  r = await sentinel.processEvent(cam, { type: 'person', at: late }, late);
  assert.strictEqual(store.alerts.length, 2); // une nouvelle alerte, la caméra a vu quelqu'un
  console.log('✔ alerte traitée puis nouvelle présence : nouvelle alerte');

  // 6. SOS braquage : toujours critique, même en journée ou site désarmé
  reset();
  const panic = { ...wifi, _id: 'b1', kind: 'panic_button', name: 'Bouton caisse', zone: 'Caisse' };
  store.sensors.set('b1', panic);
  site.security.mode = 'disarmed';
  r = await sentinel.processEvent(panic, { type: 'panic' }, monday(10));
  assert.strictEqual(r.alert.type, 'panic'); assert.strictEqual(r.alert.level, 'critical');
  site.security.mode = 'auto';
  console.log('✔ SOS braquage : alerte critique immédiate');

  // 7. Sans le module « sentinel », aucune alerte
  reset();
  org.modules = ['patrol'];
  r = await sentinel.processEvent(wifi, { type: 'presence' }, monday(23));
  assert.strictEqual(r.alert, null); org.modules = ['patrol', 'sentinel', 'shop'];
  console.log('✔ module non acheté : pas d\'alerte');

  // 8. Cryptographie et signature
  const secret = crypto.newSecret();
  assert.strictEqual(crypto.decrypt(crypto.encrypt(secret)), secret);
  const body = JSON.stringify({ seq: 1, events: [{ type: 'presence' }] });
  const sig = crypto.sign(secret, '1700000000', body);
  assert.ok(crypto.safeEqualHex(sig, crypto.sign(secret, '1700000000', body)));
  assert.ok(!crypto.safeEqualHex(sig, crypto.sign(secret, '1700000001', body)));
  assert.ok(!crypto.safeEqualHex(sig, crypto.sign(secret, '1700000000', body + ' ')));
  assert.ok(!crypto.safeEqualHex(sig, 'abc'));
  console.log('✔ chiffrement des clés et signature HMAC');

  // 9. Route d'ingestion : signature, horodatage, rejeu, corps invalide (HTTP réel)
  const http = require('http'); const express = require('express');
  const sensorDoc = { _id: models.Sensor.hydrate({}).id, organization: 'o1', site: 's1', kind: 'wifi_node', active: true, lastSeq: 0, secretEnc: crypto.encrypt(secret) };
  sensorDoc._id = '64b7f0c2a1b2c3d4e5f60718';
  models.Sensor.findById = () => ({ select: async () => sensorDoc });
  models.Organization.findById = () => ({ select: async () => ({ active: true, ...org }) });
  models.Sensor.findOneAndUpdate = async (q, u) => (sensorDoc.lastSeq < q.lastSeq.$lt ? Object.assign(sensorDoc, u) : null);
  const ingest = require(src('routes/ingest'));
  const { errorHandler } = require(src('middleware/error'));
  const app = express();
  app.use(express.json({ verify: (req, _r, buf) => { req.rawBody = buf.toString('utf8'); } }));
  app.use('/api/ingest', ingest); app.use(errorHandler);
  const server = http.createServer(app).listen(0);
  const port = server.address().port;
  const call = (seq, { ts = Math.floor(Date.now() / 1000), badSig = false, tamper = false, events = [{ type: 'heartbeat' }] } = {}) =>
    new Promise((resolve) => {
      const b = JSON.stringify({ seq, events });
      const s = badSig ? 'f'.repeat(64) : crypto.sign(secret, String(ts), b);
      const req = http.request({ port, path: '/api/ingest/events', method: 'POST', headers: { 'content-type': 'application/json', 'x-sensor-id': sensorDoc._id, 'x-sensor-ts': ts, 'x-sensor-sig': s } }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
      req.end(tamper ? b.replace('heartbeat', 'panic') : b);
    });
  assert.strictEqual(await call(1), 202);
  assert.strictEqual(await call(1), 409, 'rejeu refusé');
  assert.strictEqual(await call(2, { badSig: true }), 401);
  assert.strictEqual(await call(3, { tamper: true }), 401, 'corps modifié en transit');
  assert.strictEqual(await call(4, { ts: Math.floor(Date.now() / 1000) - 600 }), 401, 'horodatage trop ancien');
  assert.strictEqual(await call(5, { events: [{ type: 'nimporte' }] }), 400);
  assert.strictEqual(await call(6), 202);
  server.close();
  console.log('✔ ingestion : signature, rejeu, horodatage, corps invalide');
  console.log('\nTous les tests Sentinelle passent.');
  process.exit(0);
})().catch((e) => { console.error('✖', e); process.exit(1); });
