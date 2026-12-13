// Gestion des capteurs et caméras par l'administrateur du client (module « sentinel »)
const router = require('express').Router();
const { z } = require('zod');
const { Sensor, SensorEvent, Site } = require('../models');
const { requireRole, requireOrg } = require('../middleware/auth');
const { requireModule } = require('../middleware/modules');
const { validate } = require('../middleware/validate');
const { asyncHandler, notFound, badRequest, paginate } = require('../utils/http');
const { ADMIN_ROLES, STAFF_ROLES, SENSOR_KINDS } = require('../utils/constants');
const { newSecret, encrypt } = require('../services/sensorCrypto');
const { audit } = require('../services/audit');

router.use(requireOrg, requireModule('sentinel'));

const createSchema = z.object({
  siteId: z.string().length(24),
  name: z.string().min(2).max(120),
  kind: z.enum(SENSOR_KINDS),
  zone: z.string().max(80).optional(),
  checkpointId: z.string().length(24).optional(),
});

router.get(
  '/',
  requireRole(...STAFF_ROLES),
  asyncHandler(async (req, res) => {
    const filter = { organization: req.orgId };
    if (req.query.siteId) filter.site = req.query.siteId;
    const items = await Sensor.find(filter).populate('site', 'name code').sort({ name: 1 });
    res.json({ items });
  })
);

// Création : la clé secrète n'est affichée qu'une seule fois, à copier dans la configuration du capteur
router.post(
  '/',
  requireRole(...ADMIN_ROLES),
  validate(createSchema),
  asyncHandler(async (req, res) => {
    const site = await Site.findOne({ _id: req.body.siteId, organization: req.orgId });
    if (!site) throw badRequest('Site introuvable');
    const secret = newSecret();
    const sensor = await Sensor.create({
      organization: req.orgId,
      site: site._id,
      name: req.body.name,
      kind: req.body.kind,
      zone: req.body.zone,
      checkpoint: req.body.checkpointId,
      secretEnc: encrypt(secret),
    });
    audit(req, 'sensor.created', 'Sensor', sensor._id, { name: sensor.name, kind: sensor.kind });
    res.status(201).json({ sensor, secret });
  })
);

router.post(
  '/:id/rotate-secret',
  requireRole(...ADMIN_ROLES),
  asyncHandler(async (req, res) => {
    const secret = newSecret();
    const sensor = await Sensor.findOneAndUpdate(
      { _id: req.params.id, organization: req.orgId },
      { secretEnc: encrypt(secret), lastSeq: 0 },
      { new: true }
    );
    if (!sensor) throw notFound('Capteur introuvable');
    audit(req, 'sensor.secret_rotated', 'Sensor', sensor._id);
    res.json({ sensor, secret });
  })
);

router.patch(
  '/:id',
  requireRole(...ADMIN_ROLES),
  validate(createSchema.pick({ name: true, zone: true }).extend({ active: z.boolean().optional() }).partial()),
  asyncHandler(async (req, res) => {
    const sensor = await Sensor.findOneAndUpdate({ _id: req.params.id, organization: req.orgId }, req.body, { new: true });
    if (!sensor) throw notFound('Capteur introuvable');
    audit(req, 'sensor.updated', 'Sensor', sensor._id, req.body);
    res.json({ sensor });
  })
);

router.get(
  '/events',
  requireRole(...STAFF_ROLES),
  asyncHandler(async (req, res) => {
    const { limit, skip } = paginate(req);
    const filter = { organization: req.orgId };
    if (req.query.siteId) filter.site = req.query.siteId;
    if (req.query.sensorId) filter.sensor = req.query.sensorId;
    const [items, total] = await Promise.all([
      SensorEvent.find(filter).populate('sensor', 'name kind zone').sort({ at: -1 }).skip(skip).limit(limit),
      SensorEvent.countDocuments(filter),
    ]);
    res.json({ items, total });
  })
);

module.exports = router;
