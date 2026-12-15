'use client';

import { useState } from 'react';
import { Pencil, Phone, Plus, Send, Trash2 } from 'lucide-react';
import { api } from '@/lib/api';
import { useApi } from '@/lib/useApi';
import { useAuth } from '@/lib/auth';
import { fmtDateTime } from '@/lib/format';
import type { Contact, NotificationLogItem, ResponseLevel, Site } from '@/lib/types';
import { Badge, Button, Card, Checkbox, Empty, ErrorBox, Field, Input, Loading, Modal, PageHeader, Select, Table, Td, Th, useToast } from '@/components/ui';

const LEVELS: { value: ResponseLevel; label: string; hint: string }[] = [
  { value: 'internal', label: 'Équipe interne', hint: 'Centrale, responsable sécurité : prévenus tout de suite' },
  { value: 'guarding', label: 'Gardiennage', hint: 'Société de gardiennage ou agents d’astreinte : prévenus si l’alerte reste sans réponse, ou tout de suite pour un SOS' },
  { value: 'police', label: 'Police', hint: 'Uniquement avec une convention écrite enregistrée sur le site' },
];
const LEVEL_LABEL = Object.fromEntries(LEVELS.map((l) => [l.value, l.label])) as Record<string, string>;
const STATUS = { sent: { label: 'Envoyé', tone: 'success' }, failed: { label: 'Échec', tone: 'danger' }, skipped: { label: 'Sans contact', tone: 'warning' } } as const;

type Form = { id?: string; name: string; organizationName: string; level: ResponseLevel; phone: string; sms: boolean; whatsapp: boolean; siteId: string; active: boolean; notes: string };
const EMPTY: Form = { name: '', organizationName: '', level: 'internal', phone: '+243', sms: true, whatsapp: false, siteId: '', active: true, notes: '' };
const PHONE_RE = /^\+[1-9]\d{7,14}$/;

export default function InterventionPage() {
  const toast = useToast();
  const { isAdmin } = useAuth();
  const contacts = useApi<{ items: Contact[] }>('/contacts');
  const sites = useApi<{ items: Site[] }>('/sites', { active: true });
  const logs = useApi<{ items: NotificationLogItem[] }>('/notifications', { limit: 30 });
  const [form, setForm] = useState<Form | null>(null);
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState<string | null>(null);

  const items = contacts.data?.items || [];
  const valid = form && form.name.trim().length >= 2 && PHONE_RE.test(form.phone.trim()) && (form.sms || form.whatsapp);

  function edit(c: Contact) {
    setForm({
      id: c.id,
      name: c.name,
      organizationName: c.organizationName || '',
      level: c.level,
      phone: c.phone,
      sms: c.channels.includes('sms'),
      whatsapp: c.channels.includes('whatsapp'),
      siteId: typeof c.site === 'object' && c.site ? c.site.id : '',
      active: c.active,
      notes: c.notes || '',
    });
  }

  async function save() {
    if (!form) return;
    setBusy(true);
    try {
      const body = {
        name: form.name.trim(),
        organizationName: form.organizationName.trim() || undefined,
        level: form.level,
        phone: form.phone.trim(),
        channels: [...(form.sms ? ['sms'] : []), ...(form.whatsapp ? ['whatsapp'] : [])],
        siteId: form.siteId || null,
        active: form.active,
        notes: form.notes.trim() || undefined,
      };
      if (form.id) await api(`/contacts/${form.id}`, { method: 'PATCH', body });
      else await api('/contacts', { body });
      setForm(null);
      toast('Contact enregistré');
      contacts.reload(true);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function remove(c: Contact) {
    if (!confirm(`Supprimer « ${c.name} » ? Il ne recevra plus aucune alerte.`)) return;
    try {
      await api(`/contacts/${c.id}`, { method: 'DELETE' });
      contacts.reload(true);
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  }

  async function test(c: Contact) {
    setTesting(c.id);
    try {
      const r = await api<{ ok: boolean; results: { channel: string; ok: boolean; error?: string }[] }>(`/contacts/${c.id}/test`, { body: {} });
      if (r.ok) toast('Message de test envoyé');
      else toast(`Échec : ${r.results.find((x) => !x.ok)?.error || 'envoi impossible'}`, 'error');
      logs.reload(true);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setTesting(null);
    }
  }

  return (
    <>
      <PageHeader
        title="Intervention & contacts"
        subtitle="Qui est prévenu par SMS ou WhatsApp quand une alerte de sécurité ou un SOS braquage se déclenche"
        actions={
          isAdmin && (
            <Button onClick={() => setForm({ ...EMPTY })}>
              <Plus className="h-4 w-4" /> Nouveau contact
            </Button>
          )
        }
      />

      <div className="space-y-4">
        {LEVELS.map((lv) => {
          const rows = items.filter((c) => c.level === lv.value);
          return (
            <Card key={lv.value} title={`${lv.label} (${rows.length})`}>
              <p className="px-4 pt-3 text-xs text-steel">{lv.hint}</p>
              <ErrorBox error={contacts.error} />
              {contacts.loading && !contacts.data ? (
                <Loading />
              ) : !rows.length ? (
                <Empty>Aucun contact à ce niveau : personne ne sera prévenu.</Empty>
              ) : (
                <Table>
                  <thead>
                    <tr>
                      <Th>Nom</Th>
                      <Th>Téléphone</Th>
                      <Th>Canaux</Th>
                      <Th>Site</Th>
                      <Th>État</Th>
                      <Th />
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((c) => (
                      <tr key={c.id}>
                        <Td>
                          <span className="font-medium text-white">{c.name}</span>
                          {c.organizationName && <span className="block text-xs text-steel">{c.organizationName}</span>}
                        </Td>
                        <Td className="font-mono text-xs">{c.phone}</Td>
                        <Td>{c.channels.map((ch) => (ch === 'sms' ? 'SMS' : 'WhatsApp')).join(' + ')}</Td>
                        <Td>{typeof c.site === 'object' && c.site ? c.site.name : 'Tous les sites'}</Td>
                        <Td>{c.active ? <Badge tone="success">Actif</Badge> : <Badge>Suspendu</Badge>}</Td>
                        <Td className="text-right">
                          {isAdmin && (
                            <span className="inline-flex gap-1">
                              <Button variant="ghost" size="sm" loading={testing === c.id} onClick={() => test(c)} aria-label="Envoyer un message de test">
                                <Send className="h-4 w-4" />
                              </Button>
                              <Button variant="ghost" size="sm" onClick={() => edit(c)} aria-label="Modifier">
                                <Pencil className="h-4 w-4" />
                              </Button>
                              <Button variant="ghost" size="sm" onClick={() => remove(c)} aria-label="Supprimer">
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </span>
                          )}
                        </Td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              )}
            </Card>
          );
        })}

        <Card title="Derniers messages envoyés">
          <ErrorBox error={logs.error} />
          {logs.loading && !logs.data ? (
            <Loading />
          ) : !logs.data?.items.length ? (
            <Empty>Aucun message envoyé pour l’instant.</Empty>
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>Date</Th>
                  <Th>Niveau</Th>
                  <Th>Destinataire</Th>
                  <Th>Canal</Th>
                  <Th>Résultat</Th>
                </tr>
              </thead>
              <tbody>
                {logs.data.items.map((l) => (
                  <tr key={l.id}>
                    <Td>{fmtDateTime(l.createdAt)}</Td>
                    <Td>{l.level === 'test' ? 'Test' : LEVEL_LABEL[l.level]}</Td>
                    <Td>
                      {l.contact?.name || '—'}
                      {l.to && <span className="block font-mono text-xs text-steel">{l.to}</span>}
                    </Td>
                    <Td>{l.channel === 'whatsapp' ? 'WhatsApp' : l.channel === 'sms' ? 'SMS' : '—'}</Td>
                    <Td>
                      <Badge tone={STATUS[l.status].tone}>{STATUS[l.status].label}</Badge>
                      {l.error && <span className="block text-xs text-steel">{l.error}</span>}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
      </div>

      <Modal open={!!form} onClose={() => setForm(null)} title={form?.id ? 'Modifier le contact' : 'Nouveau contact'}>
        {form && (
          <div className="space-y-3">
            <Field label="Niveau d’intervention">
              <Select value={form.level} onChange={(e) => setForm({ ...form, level: e.target.value as ResponseLevel })}>
                {LEVELS.map((l) => (
                  <option key={l.value} value={l.value}>
                    {l.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Nom">
              <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </Field>
            <Field label="Société ou service (facultatif)">
              <Input value={form.organizationName} onChange={(e) => setForm({ ...form, organizationName: e.target.value })} placeholder="ex. société de gardiennage, commissariat" />
            </Field>
            <Field label="Téléphone" hint="Format international, ex. +243812345678" error={form.phone.length > 4 && !PHONE_RE.test(form.phone.trim()) ? 'Numéro invalide' : undefined}>
              <Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value.replace(/[\s.-]/g, '') })} inputMode="tel" />
            </Field>
            <div className="flex gap-6">
              <Checkbox label="SMS" checked={form.sms} onChange={(e) => setForm({ ...form, sms: e.target.checked })} />
              <Checkbox label="WhatsApp" checked={form.whatsapp} onChange={(e) => setForm({ ...form, whatsapp: e.target.checked })} />
            </div>
            <Field label="Site concerné">
              <Select value={form.siteId} onChange={(e) => setForm({ ...form, siteId: e.target.value })}>
                <option value="">Tous les sites</option>
                {sites.data?.items.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Checkbox label="Contact actif" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} />
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" onClick={() => setForm(null)}>
                Annuler
              </Button>
              <Button loading={busy} disabled={!valid} onClick={save}>
                <Phone className="h-4 w-4" /> Enregistrer
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}
