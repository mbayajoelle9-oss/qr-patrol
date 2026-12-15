// Contacts à prévenir par SMS / WhatsApp : équipe interne, gardiennage, police (module « sentinel »)
const router = require('express').Router();
const { z } = require('zod');
const { Contact, Site } = require('../models');
const { requireRole, requireOrg } = require('../middleware/auth');
const { requireModule } = require('../middleware/modules');
const { validate } = require('../middleware/validate');
const { asyncHandler, notFound, badRequest } = require('../utils/http');
const { ADMIN_ROLES, STAFF_ROLES, RESPONSE_LEVELS, CONTACT_CHANNELS } = require('../utils/constants');
const { audit } = require('../services/audit');
const { sendTest } = require('../services/notifier');

router.use(requireOrg, requireModule('sentinel'));

// Format international obligatoire : +243812345678
const phone = z.string().trim().regex(/^\+[1-9]\d{7,14}$/, 'Numéro au format international, ex. +243812345678');

const baseSchema = z.object({
  name: z.string().trim().min(2).max(120),
  organizationName: z.string().trim().max(120).optional(),
  level: z.enum(RESPONSE_LEVELS),
  phone,
  channels: z.array(z.enum(CONTACT_CHANNELS)).min(1).default(['sms']),
  siteId: z.string().length(24).optional().nullable(),
  active: z.boolean().optional(),
  notes: z.string().max(500).optional(),
});
const createSchema = baseSchema;
const updateSchema = baseSchema.partial();

async function resolveSite(req, siteId) {
  if (!siteId) return null;
  const site = await Site.findOne({ _id: siteId, organization: req.orgId }).select('_id');
  if (!site) throw badRequest('Site introuvable');
  return site._id;
}

router.get(
  '/',
  requireRole(...STAFF_ROLES),
  asyncHandler(async (req, res) => {
    const filter = { organization: req.orgId };
    if (req.query.level) filter.level = req.query.level;
    const items = await Contact.find(filter).populate('site', 'name code').sort({ level: 1, name: 1 });
    res.json({ items });
  })
);

router.post(
  '/',
  requireRole(...ADMIN_ROLES),
  validate(createSchema),
  asyncHandler(async (req, res) => {
    const { siteId, ...data } = req.body;
    const site = await resolveSite(req, siteId);
    const contact = await Contact.create({ ...data, organization: req.orgId, site });
    audit(req, 'contact.create', 'Contact', contact.id, { level: contact.level });
    res.status(201).json(await contact.populate('site', 'name code'));
  })
);

router.patch(
  '/:id',
  requireRole(...ADMIN_ROLES),
  validate(updateSchema),
  asyncHandler(async (req, res) => {
    const contact = await Contact.findOne({ _id: req.params.id, organization: req.orgId });
    if (!contact) throw notFound('Contact introuvable');
    const { siteId, ...data } = req.body;
    Object.assign(contact, data);
    if (siteId !== undefined) contact.site = await resolveSite(req, siteId);
    await contact.save();
    audit(req, 'contact.update', 'Contact', contact.id);
    res.json(await contact.populate('site', 'name code'));
  })
);

router.delete(
  '/:id',
  requireRole(...ADMIN_ROLES),
  asyncHandler(async (req, res) => {
    const r = await Contact.deleteOne({ _id: req.params.id, organization: req.orgId });
    if (!r.deletedCount) throw notFound('Contact introuvable');
    audit(req, 'contact.delete', 'Contact', req.params.id);
    res.json({ ok: true });
  })
);

// Message de test (limité : un test par contact toutes les 30 secondes)
const lastTest = new Map();
router.post(
  '/:id/test',
  requireRole(...ADMIN_ROLES),
  asyncHandler(async (req, res) => {
    const contact = await Contact.findOne({ _id: req.params.id, organization: req.orgId });
    if (!contact) throw notFound('Contact introuvable');
    const last = lastTest.get(contact.id) || 0;
    if (Date.now() - last < 30000) throw badRequest('Patientez quelques secondes avant un nouveau test');
    lastTest.set(contact.id, Date.now());
    const results = await sendTest(contact);
    res.json({ results, ok: results.every((r) => r.ok) });
  })
);

module.exports = router;
