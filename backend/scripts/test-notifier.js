// Tests des notifications et de l'escalade sans base de données : npm run test:notifier
process.env.JWT_SECRET = 't'; process.env.QR_SECRET = 't'; process.env.MEDIA_SECRET = 't';
process.env.MESSAGING_PROVIDER = 'log';
const assert = require('assert');
const path = require('path');
const src = (p) => path.join(__dirname, '..', 'src', p);
const models = require(src('models'));
const messaging = require(src('services/messaging'));
const notifier = require(src('services/notifier'));

const T0 = new Date('2026-12-15T10:00:00Z');
const at = (min) => new Date(T0.getTime() + min * 60000);
const mkSite = (iv = {}) => ({ _id: 's1', name: 'Shop Gombe', address: 'Av. du Commerce 12, Gombe', security: { intervention: { guardingDelayMin: 5, policeDelayMin: 15, policeAgreement: false, notifyWarnings: true, ...iv } } });
const mkAlert = (o = {}) => ({ _id: 'a1', organization: 'o1', site: 's1', type: 'intrusion', level: 'critical', confirmed: true, acknowledged: false, createdAt: T0, dispatch: {}, zone: 'Réserve', ...o });

let n = 0;
const test = async (name, fn) => { await fn(); n++; console.log('OK  ', name); };

(async () => {
  // --- Règles pures ---
  await test('SOS braquage : tous les niveaux autorisés immédiatement (police seulement avec convention)', async () => {
    const a = mkAlert({ type: 'panic' });
    assert.deepStrictEqual(notifier.levelsDue(a, mkSite(), at(0)), ['internal', 'guarding']);
    assert.deepStrictEqual(notifier.levelsDue(a, mkSite({ policeAgreement: true }), at(0)), ['internal', 'guarding', 'police']);
  });
  await test('Intrusion confirmée : interne tout de suite, gardiennage à 5 min, police à 15 min si convention', async () => {
    const site = mkSite({ policeAgreement: true });
    const a = mkAlert();
    assert.deepStrictEqual(notifier.levelsDue(a, site, at(1)), ['internal']);
    a.dispatch = { internal: at(0) };
    assert.deepStrictEqual(notifier.levelsDue(a, site, at(4)), []);
    assert.deepStrictEqual(notifier.levelsDue(a, site, at(5)), ['guarding']);
    a.dispatch.guarding = at(5);
    assert.deepStrictEqual(notifier.levelsDue(a, site, at(14)), []);
    assert.deepStrictEqual(notifier.levelsDue(a, site, at(15)), ['police']);
  });
  await test('Sans convention écrite, la police n\'est jamais prévenue', async () => {
    const a = mkAlert({ type: 'panic' });
    assert.ok(!notifier.levelsDue(a, mkSite({ policeAgreement: false }), at(600)).includes('police'));
    const b = mkAlert({ dispatch: { internal: at(0), guarding: at(5) } });
    assert.deepStrictEqual(notifier.levelsDue(b, mkSite(), at(600)), []);
  });
  await test('Une alerte prise en charge n\'escalade plus', async () => {
    const a = mkAlert({ acknowledged: true, dispatch: { internal: at(0) } });
    assert.deepStrictEqual(notifier.levelsDue(a, mkSite({ policeAgreement: true }), at(60)), []);
  });
  await test('SOS déjà pris en charge : les niveaux immédiats restent dus', async () => {
    const a = mkAlert({ type: 'panic', acknowledged: true, dispatch: { internal: at(0) } });
    assert.deepStrictEqual(notifier.levelsDue(a, mkSite(), at(0)), ['guarding']);
  });
  await test('Présence à vérifier (warning) : interne seulement, et pas du tout si notifyWarnings = false', async () => {
    const a = mkAlert({ level: 'warning', confirmed: false });
    assert.deepStrictEqual(notifier.levelsDue(a, mkSite(), at(30)), ['internal']);
    assert.deepStrictEqual(notifier.levelsDue(a, mkSite({ notifyWarnings: false }), at(30)), []);
  });
  await test('Types non concernés : aucun envoi (capteur hors ligne, patrouille en retard)', async () => {
    assert.deepStrictEqual(notifier.levelsDue(mkAlert({ type: 'sensor_offline', level: 'warning' }), mkSite(), at(30)), []);
    assert.deepStrictEqual(notifier.levelsDue(mkAlert({ type: 'patrol_late' }), mkSite(), at(30)), []);
  });
  await test('Texte : sans accents, adresse seulement pour gardiennage/police', async () => {
    const a = mkAlert({ type: 'panic' });
    const g = notifier.buildText(a, mkSite(), 'guarding');
    const i = notifier.buildText(a, mkSite(), 'internal');
    assert.ok(g.includes('BRAQUAGE') && g.includes('Av. du Commerce 12') && g.includes('Reserve'));
    assert.ok(!i.includes('Av. du Commerce'));
  });

  // --- dispatchAlert avec modèles simulés ---
  const db = { alert: mkAlert({ type: 'panic' }), contacts: [], logs: [], sent: [] };
  models.Alert.findById = async () => db.alert;
  models.Alert.updateOne = async (q, u) => {
    const [k, v] = Object.entries(u.$set)[0];
    const lvl = k.split('.')[1];
    if (db.alert.dispatch[lvl]) return { modifiedCount: 0 };
    db.alert.dispatch[lvl] = v;
    return { modifiedCount: 1 };
  };
  let org = { modules: ['patrol', 'sentinel'] };
  let site = mkSite({ policeAgreement: true });
  models.Site.findById = async () => site;
  models.Organization.findById = () => ({ select: async () => org });
  models.Contact.find = async (q) => db.contacts.filter((c) => c.level === q.level && c.active);
  models.NotificationLog.create = async (d) => { db.logs.push(d); return d; };
  const realSend = messaging.sendMessage;
  messaging.sendMessage = async (m) => { db.sent.push(m); return { ok: m.to !== '+243000000000', error: 'refusé', id: 'x', provider: 'log' }; };

  const C = (level, phoneNo, channels = ['sms']) => ({ _id: phoneNo, organization: 'o1', name: level, level, phone: phoneNo, channels, active: true });
  db.contacts = [C('internal', '+243811111111'), C('guarding', '+243822222222', ['sms', 'whatsapp']), C('police', '+243833333333'), C('guarding', '+243000000000')];

  await test('dispatchAlert : SOS prévient chaque niveau une seule fois, un échec n\'arrête pas les autres', async () => {
    const r1 = await notifier.dispatchAlert('a1', at(0));
    assert.deepStrictEqual(r1.map((x) => x.level), ['internal', 'guarding', 'police']);
    assert.strictEqual(db.sent.length, 5); // interne 1 + gardiennage 3 (2 canaux + 1 contact) + police 1
    const r2 = await notifier.dispatchAlert('a1', at(1)); // rappel : rien de plus
    assert.deepStrictEqual(r2, []);
    assert.strictEqual(db.sent.length, 5);
    assert.ok(db.logs.some((l) => l.status === 'failed' && l.to === '+243000000000'));
    assert.ok(db.logs.every((l) => l.alert === 'a1' || !l.alert));
  });
  await test('dispatchAlert : sans module sentinel, rien n\'est envoyé', async () => {
    db.alert = mkAlert({ type: 'panic' }); db.sent.length = 0;
    org = { modules: ['patrol'] };
    assert.deepStrictEqual(await notifier.dispatchAlert('a1', at(0)), []);
    assert.strictEqual(db.sent.length, 0);
    org = { modules: ['patrol', 'sentinel'] };
  });
  await test('dispatchAlert : niveau sans contact -> journal « skipped »', async () => {
    db.alert = mkAlert({ type: 'panic' }); db.sent.length = 0; db.logs.length = 0; db.contacts = [C('internal', '+243811111111')];
    await notifier.dispatchAlert('a1', at(0));
    const skipped = db.logs.filter((l) => l.status === 'skipped').map((l) => l.level).sort();
    assert.deepStrictEqual(skipped, ['guarding', 'police']);
  });
  await test('Fournisseur « none » : échec propre, sans exception', async () => {
    messaging.sendMessage = realSend;
    process.env.MESSAGING_PROVIDER = 'none';
    const r = await messaging.sendMessage({ to: '+243811111111', text: 'x', channel: 'sms' });
    assert.strictEqual(r.ok, false);
    process.env.MESSAGING_PROVIDER = 'twilio'; delete process.env.TWILIO_ACCOUNT_SID;
    const t = await messaging.sendMessage({ to: '+243811111111', text: 'x', channel: 'sms' });
    assert.strictEqual(t.ok, false);
  });

  console.log(`\n${n} tests OK`);
  process.exit(0);
})().catch((e) => { console.error('ÉCHEC', e); process.exit(1); });
