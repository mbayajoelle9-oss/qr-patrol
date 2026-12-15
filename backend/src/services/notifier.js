// Notifications d'alerte et escalade en trois niveaux :
//   internal : équipe interne (centrale)          -> prévenue tout de suite
//   guarding : société de gardiennage / agents     -> si l'alerte est critique et reste sans prise en charge après un délai
//   police   : forces de l'ordre                   -> uniquement si une convention écrite est enregistrée sur le site
// Les alertes déclenchées par une personne en danger (SOS braquage, SOS agent) préviennent tous les niveaux autorisés sans attendre.
const { Alert, Site, Organization, Contact, NotificationLog } = require('../models');
const { NOTIFY_ALERT_TYPES, ESCALATING_ALERT_TYPES, IMMEDIATE_ALERT_TYPES, RESPONSE_LEVEL_LABELS } = require('../utils/constants');
const { hasModule } = require('./modules');
const messaging = require('./messaging');
const { toCentrale } = require('./realtime');
const config = require('../config');

const DEFAULTS = { guardingDelayMin: 5, policeDelayMin: 15, policeAgreement: false, notifyWarnings: true };
const interventionConfig = (site) => ({ ...DEFAULTS, ...(site?.security?.intervention?.toObject?.() || site?.security?.intervention || {}) });

/** Niveaux à prévenir maintenant pour cette alerte (fonction pure, sans effet de bord). */
function levelsDue(alert, site, now = new Date()) {
  if (!NOTIFY_ALERT_TYPES.includes(alert.type)) return [];
  const cfg = interventionConfig(site);
  const sent = alert.dispatch || {};
  const critical = alert.level === 'critical';
  const immediate = IMMEDIATE_ALERT_TYPES.includes(alert.type);
  const ageMin = (now.getTime() - new Date(alert.createdAt).getTime()) / 60000;
  const due = [];

  if (!sent.internal && (critical || cfg.notifyWarnings)) due.push('internal');

  if (critical && ESCALATING_ALERT_TYPES.includes(alert.type) && (immediate || !alert.acknowledged)) {
    if (!sent.guarding && ageMin >= (immediate ? 0 : cfg.guardingDelayMin)) due.push('guarding');
    if (!sent.police && cfg.policeAgreement && ageMin >= (immediate ? 0 : cfg.policeDelayMin)) due.push('police');
  }
  return due;
}

const clock = (d) =>
  new Date(d).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: config.timezone });

/** Texte du message (sans accents : un SMS reste ainsi sur un seul segment de 160 caractères). */
function buildText(alert, site, level) {
  const kind = {
    panic: 'BRAQUAGE - SOS declenche',
    sos: 'SOS agent',
    intrusion: alert.confirmed ? 'INTRUSION CONFIRMEE' : 'Presence a verifier',
    sensor_tamper: 'Capteur sabote ou coupe',
  }[alert.type];
  const where = [site?.name, alert.zone].filter(Boolean).join(' / ');
  const parts = [`[${RESPONSE_LEVEL_LABELS[level].toUpperCase()}] ${kind}`];
  if (where) parts.push(where);
  parts.push(`a ${clock(alert.createdAt)}`);
  if (level !== 'internal' && site?.address) parts.push(site.address);
  if (level === 'internal' && process.env.PUBLIC_WEB_URL) parts.push(`${process.env.PUBLIC_WEB_URL.replace(/\/$/, '')}/alertes`);
  return parts.join(' - ').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

async function recipients(alert, level) {
  return Contact.find({
    organization: alert.organization,
    level,
    active: true,
    $or: [{ site: null }, ...(alert.site ? [{ site: alert.site }] : [])],
  });
}

async function sendToContact({ alert, site, contact, level, text }) {
  const results = [];
  for (const channel of contact.channels?.length ? contact.channels : ['sms']) {
    const r = await messaging.sendMessage({ to: contact.phone, text, channel });
    await NotificationLog.create({
      organization: alert?.organization || contact.organization,
      alert: alert?._id,
      site: site?._id,
      contact: contact._id,
      level,
      channel,
      to: contact.phone,
      provider: r.provider,
      status: r.ok ? 'sent' : 'failed',
      error: r.ok ? undefined : r.error,
      providerId: r.id,
      text,
    });
    results.push({ channel, ok: !!r.ok, error: r.error });
  }
  return results;
}

/**
 * Envoie ce qui est dû pour une alerte. Chaque niveau n'est envoyé qu'une seule fois : il est « réservé »
 * de façon atomique dans l'alerte avant l'envoi, ce qui protège aussi si deux serveurs tournent en même temps.
 */
async function dispatchAlert(alertId, now = new Date()) {
  const alert = await Alert.findById(alertId);
  if (!alert || !NOTIFY_ALERT_TYPES.includes(alert.type)) return [];
  const [site, org] = await Promise.all([
    alert.site ? Site.findById(alert.site) : null,
    Organization.findById(alert.organization).select('modules'),
  ]);
  if (!hasModule(org, site, 'sentinel')) return [];

  const done = [];
  for (const level of levelsDue(alert, site, now)) {
    const claim = await Alert.updateOne({ _id: alert._id, [`dispatch.${level}`]: { $exists: false } }, { $set: { [`dispatch.${level}`]: now } });
    if (claim.modifiedCount !== 1) continue;
    const contacts = await recipients(alert, level);
    const text = buildText(alert, site, level);
    let sent = 0;
    let failed = 0;
    for (const c of contacts) {
      for (const r of await sendToContact({ alert, site, contact: c, level, text })) r.ok ? sent++ : failed++;
    }
    if (!contacts.length) {
      await NotificationLog.create({ organization: alert.organization, alert: alert._id, site: site?._id, level, status: 'skipped', error: 'Aucun contact configuré pour ce niveau', text });
    }
    done.push({ level, contacts: contacts.length, sent, failed });
  }
  if (done.length) toCentrale(alert.organization, 'alert:dispatch', { id: String(alert._id), levels: done });
  return done;
}

/** Passe chaque minute : envoie les niveaux dont le délai est écoulé sur les alertes non prises en charge. */
async function runEscalation(now = new Date()) {
  const since = new Date(now.getTime() - 24 * 3600 * 1000);
  const pending = await Alert.find({
    type: { $in: NOTIFY_ALERT_TYPES },
    createdAt: { $gte: since },
    $or: [{ acknowledged: false }, { 'dispatch.internal': { $exists: false } }],
  })
    .select('_id')
    .limit(200);
  let n = 0;
  for (const a of pending) n += (await dispatchAlert(a._id, now)).length;
  return n;
}

/** Message de test depuis l'écran des contacts. */
async function sendTest(contact) {
  const text = `[TEST] QR Patrol : ceci est un message de test pour ${contact.name}. Aucune action requise.`;
  return sendToContact({ alert: null, site: null, contact, level: 'test', text });
}

module.exports = { levelsDue, buildText, dispatchAlert, runEscalation, sendTest, interventionConfig };
