'use client';

import { useEffect, useState } from 'react';
import { Camera, Copy, KeyRound, Plus, Radio, Siren, Wifi } from 'lucide-react';
import { api, API_URL } from '@/lib/api';
import { useApi } from '@/lib/useApi';
import { useAuth } from '@/lib/auth';
import { useSocketEvent } from '@/lib/socket';
import { fmtDateTime, timeAgo } from '@/lib/format';
import type { Sensor, SensorEvent, SensorKind, Site } from '@/lib/types';
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Loading, Modal, PageHeader, Select, Table, Td, Th, useToast } from '@/components/ui';

const KIND: Record<SensorKind, { label: string; icon: React.ElementType }> = {
  wifi_node: { label: 'Nœud Wi-Fi (présence)', icon: Wifi },
  camera: { label: 'Caméra', icon: Camera },
  panic_button: { label: 'Bouton SOS braquage', icon: Siren },
};

const EVENT: Record<SensorEvent['type'], { label: string; tone: 'neutral' | 'info' | 'warning' | 'danger' | 'success' }> = {
  presence: { label: 'Présence', tone: 'warning' },
  motion: { label: 'Mouvement', tone: 'warning' },
  clear: { label: 'Zone libre', tone: 'success' },
  person: { label: 'Personne (caméra)', tone: 'danger' },
  panic: { label: 'SOS braquage', tone: 'danger' },
  tamper: { label: 'Sabotage', tone: 'danger' },
  heartbeat: { label: 'Signal de vie', tone: 'neutral' },
};

type Created = { sensor: Sensor; secret: string };

export default function CapteursPage() {
  const toast = useToast();
  const { isAdmin } = useAuth();
  const [siteId, setSiteId] = useState('');
  const sites = useApi<{ items: Site[] }>('/sites', { active: true });
  const sensors = useApi<{ items: Sensor[] }>('/sensors', { siteId: siteId || undefined });
  const events = useApi<{ items: SensorEvent[]; total: number }>('/sensors/events', { siteId: siteId || undefined, limit: 30 });

  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ siteId: '', name: '', kind: 'wifi_node' as SensorKind, zone: '' });
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<Created | null>(null);

  // Les capteurs envoient des signaux de vie en continu : on rafraîchit sans bruit
  useEffect(() => {
    const t = setInterval(() => {
      sensors.reload(true);
      events.reload(true);
    }, 20000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [siteId]);
  useSocketEvent('alert:new', () => {
    sensors.reload(true);
    events.reload(true);
  });

  async function create() {
    setBusy(true);
    try {
      const r = await api<Created>('/sensors', {
        body: { siteId: form.siteId, name: form.name, kind: form.kind, zone: form.zone || undefined },
      });
      setOpen(false);
      setCreated(r);
      setForm({ ...form, name: '', zone: '' });
      sensors.reload(true);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function rotate(s: Sensor) {
    if (!confirm(`Générer une nouvelle clé pour « ${s.name} » ? L’ancienne clé cessera de fonctionner immédiatement : il faudra reconfigurer le capteur.`)) return;
    try {
      const r = await api<Created>(`/sensors/${s.id}/rotate-secret`, { body: {} });
      setCreated(r);
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  }

  async function toggle(s: Sensor) {
    try {
      await api(`/sensors/${s.id}`, { method: 'PATCH', body: { active: !s.active } });
      sensors.reload(true);
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast('Copié');
    } catch {
      toast('Copie impossible : sélectionnez le texte à la main', 'error');
    }
  }

  const items = sensors.data?.items || [];
  const online = items.filter((s) => s.active && s.status === 'online').length;

  return (
    <>
      <PageHeader
        title="Capteurs & caméras"
        subtitle="Nœuds Wi-Fi de présence, caméras et boutons SOS braquage rattachés à vos sites"
        actions={
          <>
            <Select value={siteId} onChange={(e) => setSiteId(e.target.value)} className="!w-56">
              <option value="">Tous les sites</option>
              {sites.data?.items.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
            {isAdmin && (
              <Button
                onClick={() => {
                  setForm((f) => ({ ...f, siteId: f.siteId || siteId || sites.data?.items[0]?.id || '' }));
                  setOpen(true);
                }}
              >
                <Plus className="h-4 w-4" /> Nouveau capteur
              </Button>
            )}
          </>
        }
      />

      <Card title={`Capteurs (${online}/${items.length} en ligne)`}>
        <ErrorBox error={sensors.error} />
        {sensors.loading && !sensors.data ? (
          <Loading />
        ) : !items.length ? (
          <Empty>
            <Radio className="mx-auto mb-2 h-6 w-6" /> Aucun capteur. Créez-en un, puis configurez-le avec son identifiant et sa clé secrète.
          </Empty>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Capteur</Th>
                <Th>Type</Th>
                <Th>Site · zone</Th>
                <Th>État</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {items.map((s) => {
                const K = KIND[s.kind] || KIND.wifi_node;
                const Icon = K.icon;
                return (
                  <tr key={s.id}>
                    <Td className="text-white">
                      <Icon className="mr-2 inline h-4 w-4 text-brand" />
                      {s.name}
                      <div className="font-mono text-[10px] text-steel">{s.id}</div>
                    </Td>
                    <Td className="text-xs">{K.label}</Td>
                    <Td className="text-xs">{[s.site?.name, s.zone].filter(Boolean).join(' · ') || '—'}</Td>
                    <Td>
                      {!s.active ? (
                        <Badge tone="neutral">Désactivé</Badge>
                      ) : s.status === 'online' ? (
                        <Badge tone="success">En ligne</Badge>
                      ) : (
                        <Badge tone="danger">Hors ligne</Badge>
                      )}
                      <div className="mt-0.5 text-[11px] text-steel">{s.lastSeenAt ? `Vu ${timeAgo(s.lastSeenAt)}` : 'Jamais vu'}</div>
                    </Td>
                    <Td className="text-right">
                      {isAdmin && (
                        <div className="flex justify-end gap-2">
                          <Button size="sm" variant="secondary" onClick={() => rotate(s)}>
                            <KeyRound className="h-3.5 w-3.5" /> Nouvelle clé
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => toggle(s)}>
                            {s.active ? 'Désactiver' : 'Réactiver'}
                          </Button>
                        </div>
                      )}
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>

      <Card title="Derniers événements" className="mt-4">
        <ErrorBox error={events.error} />
        {events.loading && !events.data ? (
          <Loading />
        ) : !events.data?.items.length ? (
          <Empty>Aucun événement reçu pour le moment.</Empty>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Heure</Th>
                <Th>Événement</Th>
                <Th>Capteur</Th>
                <Th>Zone</Th>
              </tr>
            </thead>
            <tbody>
              {events.data.items.map((e) => {
                const T = EVENT[e.type] || { label: e.type, tone: 'neutral' as const };
                return (
                  <tr key={e.id}>
                    <Td className="whitespace-nowrap text-xs">{fmtDateTime(e.at)}</Td>
                    <Td>
                      <Badge tone={T.tone}>{T.label}</Badge>
                      {e.expected && <span className="ml-2 text-[11px] text-steel">attendu (ronde ou ouverture)</span>}
                    </Td>
                    <Td className="text-xs">{e.sensor?.name || '—'}</Td>
                    <Td className="text-xs">{e.zone || e.sensor?.zone || '—'}</Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Nouveau capteur"
        footer={
          <Button loading={busy} disabled={!form.siteId || form.name.trim().length < 2} onClick={create}>
            Créer
          </Button>
        }
      >
        <div className="space-y-4">
          <Field label="Site *">
            <Select value={form.siteId} onChange={(e) => setForm({ ...form, siteId: e.target.value })}>
              <option value="" disabled>
                Choisir un site
              </option>
              {sites.data?.items.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Nom *">
            <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Wi-Fi réserve" />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Type *">
              <Select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as SensorKind })}>
                {(Object.keys(KIND) as SensorKind[]).map((k) => (
                  <option key={k} value={k}>
                    {KIND[k].label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Zone" hint="Réserve, Caisse, Entrée…">
              <Input value={form.zone} onChange={(e) => setForm({ ...form, zone: e.target.value })} />
            </Field>
          </div>
        </div>
      </Modal>

      <Modal
        open={!!created}
        onClose={() => setCreated(null)}
        title="Clé secrète du capteur"
        footer={<Button onClick={() => setCreated(null)}>J’ai copié la clé</Button>}
      >
        {created && (
          <div className="space-y-4 text-sm">
            <p className="rounded-lg border border-amber-800 bg-amber-950/60 px-3 py-2 text-amber-200">
              Cette clé n’est affichée qu’une seule fois. Copiez-la maintenant dans la configuration du capteur, sans la partager ni l’envoyer par message.
            </p>
            {[
              ['Identifiant du capteur', created.sensor.id],
              ['Clé secrète', created.secret],
              ['Adresse de réception', `${API_URL}/api/ingest/events`],
            ].map(([label, value]) => (
              <Field key={label} label={label}>
                <div className="flex gap-2">
                  <Input readOnly value={value} className="font-mono text-xs" onFocus={(e) => e.currentTarget.select()} />
                  <Button variant="secondary" onClick={() => copy(value)} aria-label={`Copier ${label}`}>
                    <Copy className="h-4 w-4" />
                  </Button>
                </div>
              </Field>
            ))}
          </div>
        )}
      </Modal>
    </>
  );
}
