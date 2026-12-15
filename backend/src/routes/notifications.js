// Journal des SMS / WhatsApp envoyés lors des alertes
const router = require('express').Router();
const { NotificationLog } = require('../models');
const { requireRole, requireOrg } = require('../middleware/auth');
const { requireModule } = require('../middleware/modules');
const { asyncHandler, paginate } = require('../utils/http');
const { STAFF_ROLES } = require('../utils/constants');

router.use(requireOrg, requireModule('sentinel'), requireRole(...STAFF_ROLES));

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const { limit, skip } = paginate(req, { limit: 50 });
    const filter = { organization: req.orgId };
    if (req.query.alertId) filter.alert = req.query.alertId;
    if (req.query.status) filter.status = req.query.status;
    const [items, total] = await Promise.all([
      NotificationLog.find(filter).populate('contact', 'name level').populate('site', 'name').sort({ createdAt: -1 }).skip(skip).limit(limit),
      NotificationLog.countDocuments(filter),
    ]);
    res.json({ items, total });
  })
);

module.exports = router;
