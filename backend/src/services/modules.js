const { MODULES, DEFAULT_MODULES } = require('../utils/constants');

/** Modules du client (absent = Patrol seul, comme avant l'arrivée des modules). */
function orgModules(org) {
  const list = org?.modules?.length ? org.modules : DEFAULT_MODULES;
  return list.filter((m) => MODULES.includes(m));
}

/** Modules réellement actifs sur un site : ceux du client, restreints par le site s'il en précise. */
function effectiveModules(org, site) {
  const licensed = orgModules(org);
  if (!site?.modules || !site.modules.length) return licensed;
  return licensed.filter((m) => site.modules.includes(m));
}

const hasModule = (org, site, name) => effectiveModules(org, site).includes(name);

module.exports = { orgModules, effectiveModules, hasModule };
