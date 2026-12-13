'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Building2, LogIn, Plus, Puzzle } from 'lucide-react';
import { api } from '@/lib/api';
import { useApi } from '@/lib/useApi';
import { useAuth } from '@/lib/auth';
import { ALL_MODULES, MODULE_INFO, orgModules } from '@/lib/modules';
import type { ModuleKey, Organization } from '@/lib/types';
import { Badge, Button, Card, Checkbox, Empty, ErrorBox, Field, Input, Loading, Modal, PageHeader, Table, Td, Th, useToast } from '@/components/ui';

const empty = { name: '', code: '', contactEmail: '', contactPhone: '', address: '', adminFirstName: '', adminLastName: '', adminEmail: '', adminPassword: '' };

export default function PlatformPage() {
  const toast = useToast();
  const router = useRouter();
  const { isSuperAdmin, selectOrg, selectedOrgId } = useAuth();
  const { data, loading, error, reload } = useApi<{ items: Organization[] }>(isSuperAdmin ? '/organizations' : null);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(empty);
  const [busy, setBusy] = useState(false);
  const [newMods, setNewMods] = useState<ModuleKey[]>(['patrol']);
  const [modOrg, setModOrg] = useState<Organization | null>(null);
  const [modSel, setModSel] = useState<ModuleKey[]>([]);

  async function create() {
    setBusy(true);
    try {
      await api('/organizations', {
        body: {
          name: form.name,
          code: form.code,
          contactEmail: form.contactEmail,
          contactPhone: form.contactPhone || undefined,
          address: form.address || undefined,
          modules: newMods,
          admin: form.adminEmail
            ? { firstName: form.adminFirstName || 'Admin', lastName: form.adminLastName || form.name, email: form.adminEmail, password: form.adminPassword }
            : undefined,
        },
      });
      toast('Société créée');
      setOpen(false);
      setForm(empty);
      setNewMods(['patrol']);
      reload(true);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function toggle(o: Organization) {
    await api(`/organizations/${o.id}`, { method: 'PATCH', body: { active: !o.active } });
    reload(true);
  }

  // Sentinelle est le socle des alertes : on la propose d'office avec tout module de sécurité
  function withBase(list: ModuleKey[]): ModuleKey[] {
    const needsBase = list.some((m) => m !== 'patrol' && m !== 'sentinel');
    return needsBase && !list.includes('sentinel') ? [...list, 'sentinel'] : list;
  }
  const toggleMod = (list: ModuleKey[], m: ModuleKey, on: boolean) => withBase(on ? [...list, m] : list.filter((x) => x !== m));

  async function saveModules() {
    if (!modOrg) return;
    setBusy(true);
    try {
      await api(`/organizations/${modOrg.id}`, { method: 'PATCH', body: { modules: modSel } });
      toast('Modules mis à jour');
      setModOrg(null);
      reload(true);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  }

  if (!isSuperAdmin) return <ErrorBox error={new Error('Réservé au super administrateur')} />;

  return (
    <>
      <PageHeader
        title="Sociétés clientes"
        subtitle="Plateforme multi-sociétés : chaque client dispose de ses sites, agents et centrale isolés"
        actions={
          <Button onClick={() => setOpen(true)}>
            <Plus className="h-4 w-4" /> Nouvelle société
          </Button>
        }
      />
      <Card>
        <ErrorBox error={error} />
        {loading && !data ? (
          <Loading />
        ) : !data?.items.length ? (
          <Empty>Aucune société.</Empty>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Société</Th>
                <Th>Code</Th>
                <Th>Contact</Th>
                <Th>Modules</Th>
                <Th>Utilisateurs</Th>
                <Th>Statut</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {data.items.map((o) => (
                <tr key={o.id}>
                  <Td className="text-white">
                    <Building2 className="mr-2 inline h-4 w-4 text-brand" />
                    {o.name}
                  </Td>
                  <Td className="font-mono text-xs">{o.code}</Td>
                  <Td className="text-xs">{[o.contactEmail, o.contactPhone].filter(Boolean).join(' · ')}</Td>
                  <Td>
                    <div className="flex max-w-xs flex-wrap gap-1">
                      {orgModules(o).map((m) => (
                        <Badge key={m} tone={m === 'patrol' ? 'neutral' : 'info'}>
                          {MODULE_INFO[m].label}
                        </Badge>
                      ))}
                    </div>
                  </Td>
                  <Td>{o.usersCount}</Td>
                  <Td>
                    <button onClick={() => toggle(o)}>
                      <Badge tone={o.active ? 'success' : 'neutral'}>{o.active ? 'Active' : 'Suspendue'}</Badge>
                    </button>
                  </Td>
                  <Td className="text-right">
                    <Button
                      size="sm"
                      variant="ghost"
                      className="mr-2"
                      onClick={() => {
                        setModOrg(o);
                        setModSel(orgModules(o));
                      }}
                    >
                      <Puzzle className="h-3.5 w-3.5" /> Modules
                    </Button>
                    <Button
                      size="sm"
                      variant={selectedOrgId === o.id ? 'primary' : 'secondary'}
                      onClick={() => {
                        selectOrg(o.id);
                        setTimeout(() => router.push('/centrale'), 300);
                      }}
                    >
                      <LogIn className="h-3.5 w-3.5" /> {selectedOrgId === o.id ? 'Sélectionnée' : 'Superviser'}
                    </Button>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Nouvelle société cliente"
        footer={
          <Button loading={busy} disabled={!form.name || !form.code} onClick={create}>
            Créer
          </Button>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-[1fr_140px] gap-3">
            <Field label="Nom *">
              <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </Field>
            <Field label="Code *">
              <Input value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="E-mail">
              <Input value={form.contactEmail} onChange={(e) => setForm({ ...form, contactEmail: e.target.value })} />
            </Field>
            <Field label="Téléphone">
              <Input value={form.contactPhone} onChange={(e) => setForm({ ...form, contactPhone: e.target.value })} />
            </Field>
          </div>
          <Field label="Adresse">
            <Input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
          </Field>
          <p className="border-t border-line pt-4 text-xs font-semibold uppercase tracking-wide text-steel">Modules souscrits</p>
          <div className="grid grid-cols-2 gap-2">
            {ALL_MODULES.map((m) => (
              <Checkbox key={m} label={MODULE_INFO[m].label} checked={newMods.includes(m)} onChange={(e) => setNewMods(toggleMod(newMods, m, e.target.checked))} />
            ))}
          </div>
          <p className="border-t border-line pt-4 text-xs font-semibold uppercase tracking-wide text-steel">Administrateur de la société (facultatif)</p>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Prénom">
              <Input value={form.adminFirstName} onChange={(e) => setForm({ ...form, adminFirstName: e.target.value })} />
            </Field>
            <Field label="Nom">
              <Input value={form.adminLastName} onChange={(e) => setForm({ ...form, adminLastName: e.target.value })} />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="E-mail">
              <Input value={form.adminEmail} onChange={(e) => setForm({ ...form, adminEmail: e.target.value })} />
            </Field>
            <Field label="Mot de passe (8+)">
              <Input value={form.adminPassword} onChange={(e) => setForm({ ...form, adminPassword: e.target.value })} />
            </Field>
          </div>
        </div>
      </Modal>

      <Modal
        open={!!modOrg}
        onClose={() => setModOrg(null)}
        title={`Modules de ${modOrg?.name || ''}`}
        footer={
          <Button loading={busy} disabled={modSel.length === 0} onClick={saveModules}>
            Enregistrer
          </Button>
        }
      >
        <div className="space-y-3">
          <p className="text-xs text-steel">Le client ne voit et n’utilise que les modules cochés. Les sites d’un client peuvent en désactiver certains, jamais en ajouter.</p>
          {ALL_MODULES.map((m) => (
            <div key={m}>
              <Checkbox label={MODULE_INFO[m].label} checked={modSel.includes(m)} onChange={(e) => setModSel((l) => toggleMod(l, m, e.target.checked))} />
              <p className="ml-6 text-[11px] text-steel">{MODULE_INFO[m].hint}</p>
            </div>
          ))}
        </div>
      </Modal>
    </>
  );
}
