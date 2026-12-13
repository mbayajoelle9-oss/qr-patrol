const crypto = require('crypto');
const config = require('../config');

// Clé de chiffrement des secrets de capteurs : SENSOR_SECRET, sinon dérivée de QR_SECRET
const KEY = crypto
  .createHash('sha256')
  .update(`sentinel:${process.env.SENSOR_SECRET || config.qrSecret}`)
  .digest();

function newSecret() {
  return crypto.randomBytes(32).toString('hex');
}

function encrypt(plain) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', KEY, iv);
  const enc = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), enc].map((b) => b.toString('base64')).join('.');
}

function decrypt(packed) {
  const [iv, tag, enc] = packed.split('.').map((s) => Buffer.from(s, 'base64'));
  const d = crypto.createDecipheriv('aes-256-gcm', KEY, iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(enc), d.final()]).toString('utf8');
}

/** Signature attendue : HMAC-SHA256(secret, `${ts}.${corps brut}`) en hexadécimal. */
function sign(secret, ts, rawBody) {
  return crypto.createHmac('sha256', secret).update(`${ts}.${rawBody}`).digest('hex');
}

function safeEqualHex(a, b) {
  const x = Buffer.from(String(a), 'utf8');
  const y = Buffer.from(String(b), 'utf8');
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

module.exports = { newSecret, encrypt, decrypt, sign, safeEqualHex };
