import type { ModuleKey, Organization, Site } from './types';

export const MODULE_INFO: Record<ModuleKey, { label: string; hint: string }> = {
  patrol: { label: 'Patrol', hint: 'Rondes QR + GPS, incidents, interventions' },
  sentinel: { label: 'Sentinelle', hint: 'Capteurs Wi-Fi, caméras, bouton SOS braquage (socle des alertes)' },
  security: { label: 'Sécurité des locaux', hint: 'Surveillance des sites, intrusion, levée de doute' },
  shop: { label: 'Shop', hint: 'Commerces : caisse, réserve, braquage' },
  domotics: { label: 'Domotique', hint: 'Présence et automatisations des bâtiments' },
  hospitality: { label: 'Hôtels & restaurants', hint: 'Chambres, salles, personnel, alertes sécurité' },
  care: { label: 'Soins & personnes', hint: 'Veille de personnes, détection de chute' },
};

export const ALL_MODULES = Object.keys(MODULE_INFO) as ModuleKey[];

/** Modules du client (absent = Patrol seul, comme avant l'arrivée des modules). */
export function orgModules(org?: Pick<Organization, 'modules'> | null): ModuleKey[] {
  return org?.modules?.length ? org.modules : ['patrol'];
}

/** Modules réellement actifs sur un site : ceux du client, restreints par le site s'il en précise. */
export function siteModules(org?: Pick<Organization, 'modules'> | null, site?: Pick<Site, 'modules'> | null): ModuleKey[] {
  const licensed = orgModules(org);
  return site?.modules?.length ? licensed.filter((m) => site.modules!.includes(m)) : licensed;
}
