// Réception des événements des capteurs et caméras. Authentification par signature HMAC propre à chaque capteur
// (pas de JWT). En-têtes : X-Sensor-Id, X-Sensor-Ts (secondes Unix), X-Sensor-Sig = HMAC-SHA256(secret, `${ts}.${corps}`).
const router = require('express').Router();
const rateLimit = require('express-rate-limit');
const mongoose = require('mongoose');
const { z } = require('zod');
const { Sensor, Organization } = require('../models');
const { asyncHandler, unauthorized, badRequest, conflict } = require('../utils/http');
const { SENSOR_EVENT_TYPES } = require('../utils/constants');
const { decrypt, sign, safeEqualHex } = require('../services/sensorCrypto');
const { processEvent } = require('../services/sentinel');

const MAX_SKEW_SECONDS = 120;

router.use(
  rateLimit({
    windowMs: 60 * 1000,
    limit: 240,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => req.headers['x-sensor-id'] || req.ip,
    message: { error: 'Trop de requêtes' },
  })
);

const bodySchema = z.object({
  seq: z.number().int().min(1),
  events: z
    .array(
      z.object({
        type: z.enum(SENSOR_EVENT_TYPES),
        zone: z.string().max(80).optional(),
        confidence: z.number().min(0).max(1).optional(),
        at: z.coerce.date().optional(),
        data: z.record(z.any()).optional(),
      })
    )
    .min(1)
    .max(50),
});

router.post(
  '/events',
  asyncHandler(async (req, res) => {
    const id = req.headers['x-sensor-id'];
    const ts = Number(req.headers['x-sensor-ts']);
    const sig = req.headers['x-sensor-sig'];
    // Même message d'erreur partout : on ne révèle pas si le capteur existe
    const deny = () => unauthorized('Signature invalide');
    if (!id || !mongoose.isValidObjectId(id) || !Number.isFinite(ts) || !sig || typeof req.rawBody !== 'string') throw deny();
    if (Math.abs(Date.now() / 1000 - ts) > MAX_SKEW_SECONDS) throw unauthorized('Horodatage hors tolérance');

    const sensor = await Sensor.findById(id).select('+secretEnc');
    if (!sensor || !sensor.active || !sensor.secretEnc) throw deny();
    const expected = sign(decrypt(sensor.secretEnc), String(ts), req.rawBody);
    if (!safeEqualHex(expected, String(sig))) throw deny();

    const org = await Organization.findById(sensor.organization).select('active');
    if (!org?.active) throw deny();

    const parsed = bodySchema.safeParse(req.body);
    if (!parsed.success) throw badRequest('Données invalides', parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));

    // Anti-rejeu : le numéro de séquence doit être strictement croissant (mise à jour atomique)
    const bumped = await Sensor.findOneAndUpdate({ _id: sensor._id, lastSeq: { $lt: parsed.data.seq } }, { lastSeq: parsed.data.seq }, { new: true });
    if (!bumped) throw conflict('Séquence déjà utilisée (rejeu refusé)');

    const results = [];
    for (const ev of parsed.data.events) {
      const r = await processEvent(bumped, ev);
      results.push({ type: ev.type, alert: r.alert ? String(r.alert._id) : null });
    }
    res.status(202).json({ ok: true, results });
  })
);

module.exports = router;
