const { Organization } = require('../models');
const { forbidden } = require('../utils/http');
const { orgModules } = require('../services/modules');
const { ROLES } = require('../utils/constants');

/** Exige que la société ait acheté au moins un des modules donnés (le super admin passe toujours). */
const requireModule =
  (...names) =>
  async (req, _res, next) => {
    try {
      if (req.user?.role === ROLES.SUPER_ADMIN && !req.orgId) return next();
      const org = await Organization.findById(req.orgId).select('modules');
      const have = orgModules(org);
      if (!names.some((n) => have.includes(n))) {
        return next(forbidden(`Module non activé pour votre société (${names.join(' ou ')})`));
      }
      next();
    } catch (e) {
      next(e);
    }
  };

module.exports = { requireModule };
