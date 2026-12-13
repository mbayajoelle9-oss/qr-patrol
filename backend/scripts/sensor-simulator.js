// Simule un capteur : envoie des événements signés à l'API locale.
// Usage : SENSOR_ID=<id> SENSOR_SECRET=<clé> node scripts/sensor-simulator.js [presence|motion|person|panic|tamper|heartbeat] [zone]
const crypto = require('crypto');
const base = process.env.API_URL || 'http://localhost:4000';
const id = process.env.SENSOR_ID;
const secret = process.env.SENSOR_SECRET;
if (!id || !secret) { console.error('Définissez SENSOR_ID et SENSOR_SECRET (affichés à la création du capteur).'); process.exit(1); }
const [type = 'presence', zone] = process.argv.slice(2);
const seq = Number(process.env.SEQ || Math.floor(Date.now() / 1000)); // doit toujours augmenter
const body = JSON.stringify({ seq, events: [{ type, zone, confidence: 0.9 }] });
const ts = Math.floor(Date.now() / 1000);
const sig = crypto.createHmac('sha256', secret).update(`${ts}.${body}`).digest('hex');
fetch(`${base}/api/ingest/events`, {
  method: 'POST',
  headers: { 'content-type': 'application/json', 'x-sensor-id': id, 'x-sensor-ts': String(ts), 'x-sensor-sig': sig },
  body,
}).then(async (r) => console.log(r.status, await r.text())).catch((e) => console.error(e.message));
