const { Sensor, SensorEvent, Alert, Patrol, Site, Organization } = require('../models');
const { PATROL_STATUS } = require('../utils/constants');
const { raiseAlert } = require('./alerts');
const { toCentrale } = require('./realtime');
const { hasModule } = require('./modules');
const notifier = require('./notifier');

const PERSON_EVENTS = ['presence', 'motion', 'person'];

/** Heure locale (fuseau du serveur, TZ=Africa/Kinshasa en production) : jour 0-6 et minutes depuis minuit. */
function localClock(date = new Date()) {
  return { day: date.getDay(), minutes: date.getHours() * 60 + date.getMinutes() };
}
const toMin = (hhmm) => {
  const [h, m] = String(hhmm || '').split(':').map(Number);
  return Number.isFinite(h) ? h * 60 + (m || 0) : null;
};

/** Vrai si la présence est normale à cet instant d'après les horaires d'ouverture du site. */
function isOpenNow(site, date = new Date()) {
  const { day, minutes } = localClock(date);
  for (const w of site.security?.openHours || []) {
    const from = toMin(w.from);
    const to = toMin(w.to);
    if (from == null || to == null) continue;
    if (from <= to) {
      if (w.days?.includes(day) && minutes >= from && minutes < to) return true;
    } else {
      // plage qui passe minuit (ex. 22:00 -> 06:00) : début le jour J, fin le jour J+1
      if (w.days?.includes(day) && minutes >= from) return true;
      if (w.days?.includes((day + 6) % 7) && minutes < to) return true;
    }
  }
  return false;
}

/** Le site est-il surveillé à cet instant ? */
function isArmed(site, date = new Date()) {
  const mode = site.security?.mode || 'auto';
  if (mode === 'armed') return true;
  if (mode === 'disarmed') return false;
  return !isOpenNow(site, date);
}

/** Un agent est-il en ronde sur le site (sa présence est alors attendue) ? */
async function agentOnPatrol(siteId) {
  return !!(await Patrol.exists({ site: siteId, status: PATROL_STATUS.IN_PROGRESS }));
}

/**
 * Traite un événement déjà authentifié. Retourne { event, alert }.
 * Règles :
 *  - heartbeat : met à jour l'état du capteur, rien d'autre ;
 *  - panic (bouton SOS braquage) : alerte critique immédiate, jamais filtrée par l'armement ;
 *  - tamper : alerte de sabotage ;
 *  - presence/motion/person : alerte d'intrusion si le site est surveillé et qu'aucun agent n'est en ronde.
 *    Wi-Fi seul = « à vérifier » ; Wi-Fi + caméra dans la fenêtre de confirmation = « intrusion confirmée ».
 */
async function processEvent(sensor, input, now = new Date()) {
  const site = await Site.findById(sensor.site);
  const org = await Organization.findById(sensor.organization).select('modules');
  const at = input.at ? new Date(input.at) : now;

  const wasOffline = sensor.status !== 'online';
  await Sensor.updateOne({ _id: sensor._id }, { lastSeenAt: now, status: 'online' });
  if (wasOffline && input.type !== 'heartbeat') toCentrale(sensor.organization, 'sensor:online', { id: String(sensor._id) });
  if (input.type === 'heartbeat') return { event: null, alert: null };

  const zone = input.zone || sensor.zone;
  const base = {
    organization: sensor.organization,
    site: sensor.site,
    sensor: sensor._id,
    kind: sensor.kind,
    type: input.type,
    zone,
    confidence: input.confidence,
    at,
    data: input.data,
  };

  // Les alertes de sécurité font partie du socle : elles exigent seulement le module « sentinel ».
  if (!hasModule(org, site, 'sentinel')) {
    const event = await SensorEvent.create({ ...base, expected: true });
    return { event, alert: null };
  }

  const where = [site?.name, zone].filter(Boolean).join(' · ');

  if (input.type === 'panic') {
    const alert = await raiseAlert({
      organization: sensor.organization,
      type: 'panic',
      level: 'critical',
      title: 'SOS braquage',
      message: `Bouton d'urgence déclenché — ${where}`,
      site: sensor.site,
      sensor: sensor._id,
      zone,
      confirmed: true,
    });
    const event = await SensorEvent.create({ ...base, alert: alert._id });
    return { event, alert };
  }

  if (input.type === 'tamper') {
    const alert = await raiseAlert({
      organization: sensor.organization,
      type: 'sensor_tamper',
      level: 'critical',
      title: 'Capteur manipulé ou coupé',
      message: `${sensor.name} signale un sabotage — ${where}`,
      site: sensor.site,
      sensor: sensor._id,
      zone,
    });
    const event = await SensorEvent.create({ ...base, alert: alert._id });
    return { event, alert };
  }

  if (!PERSON_EVENTS.includes(input.type)) {
    return { event: await SensorEvent.create({ ...base, expected: true }), alert: null };
  }

  const armed = isArmed(site, at);
  const patrolling = armed ? await agentOnPatrol(sensor.site) : false;
  if (!armed || patrolling) {
    return { event: await SensorEvent.create({ ...base, expected: true }), alert: null };
  }

  const win = (site.security?.confirmWindowSeconds || 90) * 1000;
  const cooldown = (site.security?.cooldownSeconds || 120) * 1000;
  const isCamera = sensor.kind === 'camera' || input.type === 'person';

  // Confirmation croisée : un autre type de capteur a déjà vu quelqu'un dans la fenêtre
  const since = new Date(at.getTime() - win);
  const other = await SensorEvent.findOne({
    site: sensor.site,
    type: { $in: PERSON_EVENTS },
    kind: isCamera ? { $ne: 'camera' } : 'camera',
    at: { $gte: since },
    expected: false,
  }).sort({ at: -1 });

  // Alerte d'intrusion déjà ouverte récemment sur ce site ?
  const open = await Alert.findOne({
    organization: sensor.organization,
    site: sensor.site,
    type: 'intrusion',
    acknowledged: false,
    createdAt: { $gte: new Date(now.getTime() - Math.max(cooldown, win)) },
  }).sort({ createdAt: -1 });

  const confirmedNow = !!other || (isCamera && input.type === 'person');
  let alert;
  if (open) {
    open.occurrences += 1;
    if (confirmedNow && !open.confirmed) {
      open.confirmed = true;
      open.level = 'critical';
      open.title = 'Intrusion confirmée (Wi-Fi et caméra)';
    }
    await open.save();
    alert = open;
    toCentrale(sensor.organization, 'alert:updated', open.toJSON());
    // Promue en intrusion confirmée : les niveaux d'escalade peuvent désormais être dus
    if (confirmedNow) notifier.dispatchAlert(open._id).catch((e) => console.error('[notifier]', e.message));
  } else {
    alert = await raiseAlert({
      organization: sensor.organization,
      type: 'intrusion',
      level: confirmedNow ? 'critical' : 'warning',
      title: confirmedNow ? 'Intrusion confirmée (Wi-Fi et caméra)' : 'Présence détectée — à vérifier',
      message: `Présence hors horaires — ${where}`,
      site: sensor.site,
      sensor: sensor._id,
      zone,
      confirmed: confirmedNow,
    });
  }
  const event = await SensorEvent.create({ ...base, alert: alert._id });
  return { event, alert };
}

/** Capteurs sans signal depuis `minutes` minutes : passe en hors ligne et prévient la centrale (une fois). */
async function checkOfflineSensors(minutes = 3) {
  const threshold = new Date(Date.now() - minutes * 60000);
  const stale = await Sensor.find({ active: true, status: 'online', lastSeenAt: { $lt: threshold } });
  for (const s of stale) {
    await Sensor.updateOne({ _id: s._id, status: 'online' }, { status: 'offline' });
    await raiseAlert({
      organization: s.organization,
      type: 'sensor_offline',
      level: 'warning',
      title: 'Capteur hors ligne',
      message: `${s.name}${s.zone ? ` (${s.zone})` : ''} ne répond plus depuis ${minutes} minutes — coupure de courant ou de réseau possible`,
      site: s.site,
      sensor: s._id,
      zone: s.zone,
    });
  }
  return stale.length;
}

module.exports = { processEvent, checkOfflineSensors, isArmed, isOpenNow };
