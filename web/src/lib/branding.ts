import type { Organization } from './types';

/** Identité de la plateforme (pages communes : connexion, espace d'administration de la plateforme) */
export const PLATFORM = { name: 'Aquila Nexus', logo: '/logo-aquila.png' };

/** Logos livrés avec l'application, pour les clients dont l'adresse de logo n'est pas encore renseignée. */
const BUILTIN: Record<string, { src: string; onDark: boolean }> = {
  FAMECO: { src: '/logo-fameco.png', onDark: true },
};

/**
 * Logo à afficher pour une société.
 * - `logoUrl` renseigné dans les paramètres de la société : affiché sur une pastille claire (lisible quel que soit le logo).
 * - sinon logo livré avec l'application (FAMECO) ;
 * - sinon null : l'écran affiche le nom de la société en texte.
 */
export function orgLogo(org?: Pick<Organization, 'logoUrl' | 'code'> | null): { src: string; onDark: boolean } | null {
  if (!org) return null;
  if (org.logoUrl) return { src: org.logoUrl, onDark: false };
  return BUILTIN[(org.code || '').toUpperCase()] || null;
}
