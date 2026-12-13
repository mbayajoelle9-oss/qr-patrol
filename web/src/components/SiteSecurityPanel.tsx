'use client';

import { useEffect, useState } from 'react';
import clsx from 'clsx';
import { Plus, Trash2 } from 'lucide-react';
import { api } from '@/lib/api';
import { DAYS } from '@/lib/format';
import { MODULE_INFO, orgModules } from '@/lib/modules';
import { useAuth } from '@/lib/auth';
import type { ModuleKey, OpenHours, Site, SiteSecurity } from '@/lib/types';
import { Button, Card, Checkbox, Field, Input, useToast } from '@/components/ui';

const MODES: { value: SiteSecurity['mode']; label: string; hint: string }[] = [
  { value: 'auto', label: 'Automatique', hint: 'Surveillé en dehors des horaires d’ouverture' },
  { value: 'armed', label: 'Armé', hint: 'Toute présence détectée déclenche une alerte' },
  { value: 'disarmed', label: 'Désarmé', hint: 'Pas d’alerte d’intrusion (le SOS braquage reste actif)' },
];

const DEFAULT: SiteSecurity = { mode: 'auto', openHours: [], cooldownSeconds: 120, confirmWindowSeconds: 90 };

export function SiteSecurityPanel({ site, onSaved }: { site: Site; onSaved: () => void }) {
  const toast = useToast();
  const { org, isAdmin, hasModule } = useAuth();
  const [sec, setSec] = useState<SiteSecurity>({ ...DEFAULT, ...(site.security || {}), openHours: site.security?.openHours || [] });
  const [mods, setMods] = useState<ModuleKey[]>(site.modules?.length ? site.modules : orgModules(org));
  const [busy, setBusy] = useState(false);

  // Si le site change (rechargement), on repart de ses valeurs
  useEffect(() => {
    setSec({ ...DEFAULT, ...(site.security || {}), openHours: site.security?.openHours || [] });
    setMods(site.modules?.length ? site.modules : orgModules(org));
  }, [site, org]);

  const licensed = orgModules(org);
  const setHours = (i: number, patch: Partial<OpenHours>) =>
    setSec((s) => ({ ...s, openHours: s.openHours.map((h, k) => (k === i ? { ...h, ...patch } : h)) }));
  const toggleDay = (i: number, d: number) => {
    const h = sec.openHours[i];
    const days = h.days.includes(d) ? h.days.filter((x) => x !== d) : [...h.days, d].sort();
    setHours(i, { days });
  };

  const hoursValid = sec.openHours.every((h) => h.days.length > 0 && /^\d{2}:\d{2}$/.test(h.from) && /^\d{2}:\d{2}$/.test(h.to));

  async function save() {
    setBusy(true);
    try {
      // Tous les modules du client cochés = pas de restriction sur le site
      const all = licensed.every((m) => mods.includes(m));
      await api(`/sites/${site.id}`, {
        method: 'PATCH',
        body: {
          ...(hasModule('sentinel') ? { security: sec } : {}),
          modules: all ? [] : mods,
        },
      });
      toast('Sécurité du site enregistrée');
      onSaved();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-4 xl:grid-cols-2">
      {hasModule('sentinel') && (
        <Card title="Surveillance par capteurs">
          <div className="space-y-5 p-4">
            <div className="space-y-2">
              {MODES.map((m) => (
                <label
                  key={m.value}
                  className={clsx(
                    'flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-2.5',
                    sec.mode === m.value ? 'border-brand/60 bg-brand/10' : 'border-line hover:bg-white/5'
                  )}
                >
                  <input
                    type="radio"
                    name="mode"
                    checked={sec.mode === m.value}
                    disabled={!isAdmin}
                    onChange={() => setSec({ ...sec, mode: m.value })}
                    className="mt-1 accent-[#e92026]"
                  />
                  <span>
                    <span className="block text-sm font-medium text-white">{m.label}</span>
                    <span className="block text-xs text-steel">{m.hint}</span>
                  </span>
                </label>
              ))}
            </div>

            <div>
              <p className="mb-1 text-xs font-medium text-steel-2">Horaires d’ouverture (présence normale)</p>
              <p className="mb-2 text-[11px] text-steel">
                Utilisés en mode automatique. Une plage qui passe minuit (ex. 22:00 → 06:00) est acceptée. Pendant une ronde d’agent sur le site, aucune alerte de présence n’est levée.
              </p>
              <div className="space-y-3">
                {sec.openHours.map((h, i) => (
                  <div key={i} className="rounded-lg border border-line p-3">
                    <div className="mb-2 flex flex-wrap gap-1">
                      {DAYS.map((d, n) => (
                        <button
                          key={d}
                          type="button"
                          disabled={!isAdmin}
                          onClick={() => toggleDay(i, n)}
                          className={clsx(
                            'h-8 w-11 rounded-md border text-xs',
                            h.days.includes(n) ? 'border-brand bg-brand/20 text-white' : 'border-line text-steel hover:text-white'
                          )}
                        >
                          {d}
                        </button>
                      ))}
                    </div>
                    <div className="flex items-center gap-2">
                      <Input type="time" value={h.from} disabled={!isAdmin} onChange={(e) => setHours(i, { from: e.target.value })} className="!w-32" />
                      <span className="text-steel">→</span>
                      <Input type="time" value={h.to} disabled={!isAdmin} onChange={(e) => setHours(i, { to: e.target.value })} className="!w-32" />
                      {isAdmin && (
                        <Button variant="ghost" size="sm" onClick={() => setSec((s) => ({ ...s, openHours: s.openHours.filter((_, k) => k !== i) }))} aria-label="Supprimer la plage">
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
                {isAdmin && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setSec((s) => ({ ...s, openHours: [...s.openHours, { days: [1, 2, 3, 4, 5], from: '08:00', to: '18:00' }] }))}
                  >
                    <Plus className="h-3.5 w-3.5" /> Ajouter une plage
                  </Button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <Field label="Regrouper les répétitions (s)" hint="Entre 10 et 3600">
                <Input
                  type="number"
                  min={10}
                  max={3600}
                  value={sec.cooldownSeconds}
                  disabled={!isAdmin}
                  onChange={(e) => setSec({ ...sec, cooldownSeconds: Number(e.target.value) })}
                />
              </Field>
              <Field label="Fenêtre de confirmation (s)" hint="Wi-Fi + caméra, 10 à 600">
                <Input
                  type="number"
                  min={10}
                  max={600}
                  value={sec.confirmWindowSeconds}
                  disabled={!isAdmin}
                  onChange={(e) => setSec({ ...sec, confirmWindowSeconds: Number(e.target.value) })}
                />
              </Field>
            </div>
          </div>
        </Card>
      )}

      <Card title="Modules actifs sur ce site">
        <div className="space-y-3 p-4">
          <p className="text-xs text-steel">
            Votre abonnement couvre {licensed.length} module{licensed.length > 1 ? 's' : ''}. Vous pouvez en désactiver certains sur ce site sans toucher aux autres. Les modules non souscrits se demandent à la plateforme.
          </p>
          {licensed.map((m) => (
            <div key={m}>
              <Checkbox
                label={MODULE_INFO[m].label}
                checked={mods.includes(m)}
                disabled={!isAdmin}
                onChange={(e) => setMods((l) => (e.target.checked ? [...l, m] : l.filter((x) => x !== m)))}
              />
              <p className="ml-6 text-[11px] text-steel">{MODULE_INFO[m].hint}</p>
            </div>
          ))}
        </div>
      </Card>

      {isAdmin && (
        <div className="xl:col-span-2">
          <Button loading={busy} disabled={!hoursValid || mods.length === 0} onClick={save}>
            Enregistrer
          </Button>
        </div>
      )}
    </div>
  );
}
