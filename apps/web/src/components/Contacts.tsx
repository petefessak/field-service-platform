'use client';

import { FormEvent, useState } from 'react';
import { canEdit, useAuth } from '@/lib/auth';
import { blanksToNull, compact } from '@/lib/form';
import type { Site } from '@/lib/types';

export type MethodLabel = 'MOBILE' | 'OFFICE' | 'HOME' | 'FAX' | 'OTHER';
export const METHOD_LABEL: Record<MethodLabel, string> = { MOBILE: 'Mobile', OFFICE: 'Office', HOME: 'Home', FAX: 'Fax', OTHER: 'Other' };
export interface ContactPhone {
  id?: string;
  label: MethodLabel;
  number: string;
  extension: string | null;
  isPrimary: boolean;
}
export interface ContactEmail {
  id?: string;
  label: MethodLabel;
  address: string;
  isPrimary: boolean;
}
export interface Contact {
  id: string;
  name: string;
  title: string | null;
  /** Primary email and phone, kept by the server. */
  email: string | null;
  phone: string | null;
  phones: ContactPhone[];
  emails: ContactEmail[];
  notes: string | null;
  isPrimary: boolean;
  isPortalUser: boolean;
  active: boolean;
  sites: { id: string; name: string; siteNumber: string | null }[];
}

const siteLabel = (s: { name: string; siteNumber?: string | null }) => (s.siteNumber ? `${s.siteNumber} · ${s.name}` : s.name);

/** An account's people: account-wide contacts (billing, owner) and contacts for particular sites. */
export function Contacts({ accountId, contacts, sites, onChanged }: { accountId: string; contacts: Contact[]; sites: Site[]; onChanged: () => void }) {
  const { me } = useAuth();
  const [editing, setEditing] = useState<Contact | 'new' | null>(null);
  const [showInactive, setShowInactive] = useState(false);
  const list = contacts.filter((c) => c.active || showInactive);
  const inactive = contacts.length - contacts.filter((c) => c.active).length;
  const managed = (contactId: string) => sites.filter((s) => s.regionalManagerId === contactId);
  const directed = (contactId: string) => sites.filter((s) => s.directorOfOperationsId === contactId);

  return (
    <div className="panel">
      <div className="row spread">
        <h2>Contacts</h2>
        <div className="row">
          {inactive > 0 && (
            <label style={{ flexDirection: 'row', alignItems: 'center' }}>
              <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />
              Show {inactive} inactive
            </label>
          )}
          {canEdit(me) && !editing && <button onClick={() => setEditing('new')}>Add contact</button>}
        </div>
      </div>
      {editing && (
        <ContactForm
          accountId={accountId}
          contact={editing === 'new' ? null : editing}
          sites={sites}
          onDone={() => {
            setEditing(null);
            onChanged();
          }}
        />
      )}
      {list.length ? (
        <table>
          <thead>
            <tr><th>Name</th><th>Phone</th><th>Email</th><th>Covers</th><th></th></tr>
          </thead>
          <tbody>
            {list.map((c) => (
              <tr key={c.id} className={c.active ? '' : 'muted'}>
                <td>
                  <strong>{c.name}</strong> {c.isPrimary && <span className="badge SCHEDULED">Primary</span>}
                  {!c.active && ' (inactive)'}
                  {c.title && <div className="muted small">{c.title}</div>}
                </td>
                <td><PhoneList phones={c.phones} /></td>
                <td><EmailList emails={c.emails} /></td>
                <td>
                  {c.sites.length ? c.sites.map(siteLabel).join(', ') : <span className="muted">Whole account</span>}
                  {managed(c.id).length > 0 && <div className="small">Regional manager: {managed(c.id).map(siteLabel).join(', ')}</div>}
                  {directed(c.id).length > 0 && <div className="small">Director of operations: {directed(c.id).map(siteLabel).join(', ')}</div>}
                </td>
                <td>{canEdit(me) && <button className="link-btn" onClick={() => setEditing(c)}>Edit</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        !editing && <span className="muted">No contacts yet.</span>
      )}
    </div>
  );
}

function ContactForm({ accountId, contact, sites, onDone }: { accountId: string; contact: Contact | null; sites: Site[]; onDone: () => void }) {
  const { api } = useAuth();
  const [f, setF] = useState({
    name: contact?.name ?? '',
    title: contact?.title ?? '',
    notes: contact?.notes ?? '',
  });
  const [phones, setPhones] = useState<ContactPhone[]>(
    contact?.phones.length ? contact.phones : [{ label: 'OFFICE', number: '', extension: null, isPrimary: true }],
  );
  const [emails, setEmails] = useState<ContactEmail[]>(contact?.emails.length ? contact.emails : [{ label: 'OFFICE', address: '', isPrimary: true }]);
  const [isPrimary, setPrimary] = useState(contact?.isPrimary ?? false);
  const [active, setActive] = useState(contact?.active ?? true);
  const [siteIds, setSiteIds] = useState<string[]>(contact?.sites.map((s) => s.id) ?? []);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const toggleSite = (id: string) => setSiteIds((x) => (x.includes(id) ? x.filter((y) => y !== id) : [...x, id]));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      // Rows left blank are dropped.
      const lists = {
        phones: phones
          .filter((p) => p.number.trim())
          .map((p) => ({ label: p.label, number: p.number.trim(), extension: p.extension?.trim() || undefined, isPrimary: p.isPrimary })),
        emails: emails.filter((x) => x.address.trim()).map((x) => ({ label: x.label, address: x.address.trim(), isPrimary: x.isPrimary })),
      };
      if (contact) {
        await api(`/contacts/${contact.id}`, { method: 'PATCH', body: { ...blanksToNull(f), ...lists, isPrimary, active, siteIds } });
      } else {
        await api(`/accounts/${accountId}/contacts`, { method: 'POST', body: { ...compact(f), ...lists, isPrimary, siteIds } });
      }
      onDone();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  const activeSites = sites.filter((s) => s.active || siteIds.includes(s.id));
  return (
    <form onSubmit={submit} style={{ borderBottom: '1px solid var(--line)', paddingBottom: 16, marginBottom: 12 }}>
      <h2>{contact ? `Edit ${contact.name}` : 'New contact'}</h2>
      {error && <div className="alert error">{error}</div>}
      <div className="grid3">
        <label>Name<input required value={f.name} onChange={set('name')} /></label>
        <label>Title<input value={f.title} onChange={set('title')} placeholder="e.g. Store manager" /></label>
      </div>
      <div className="grid2" style={{ marginTop: 12, alignItems: 'start' }}>
        <MethodRows
          title="Phone numbers"
          rows={phones}
          setRows={setPhones}
          blank={{ label: 'MOBILE', number: '', extension: null, isPrimary: false }}
          render={(p, update) => (
            <>
              <input aria-label="Phone number" value={p.number} onChange={(e) => update({ number: e.target.value })} placeholder="Number" style={{ width: 150 }} />
              <input aria-label="Extension" value={p.extension ?? ''} onChange={(e) => update({ extension: e.target.value })} placeholder="Ext." style={{ width: 60 }} />
            </>
          )}
        />
        <MethodRows
          title="Email addresses"
          rows={emails}
          setRows={setEmails}
          blank={{ label: 'OFFICE', address: '', isPrimary: false }}
          render={(x, update) => (
            <input aria-label="Email address" type="email" value={x.address} onChange={(e) => update({ address: e.target.value })} placeholder="name@example.com" style={{ width: 220 }} />
          )}
        />
      </div>
      <label style={{ marginTop: 12 }}>Notes<textarea rows={2} value={f.notes} onChange={set('notes')} /></label>
      <div style={{ marginTop: 12 }}>
        <div className="muted small">Sites this person covers (leave all unticked for the whole account)</div>
        {activeSites.length === 0 ? (
          <span className="muted small">This account has no sites yet.</span>
        ) : (
          <div className="row" style={{ marginTop: 4 }}>
            {activeSites.map((s) => (
              <label key={s.id} style={{ flexDirection: 'row', alignItems: 'center', color: 'var(--ink)' }}>
                <input type="checkbox" checked={siteIds.includes(s.id)} onChange={() => toggleSite(s.id)} />
                {siteLabel(s)}
              </label>
            ))}
          </div>
        )}
      </div>
      <div className="row" style={{ marginTop: 12 }}>
        <label style={{ flexDirection: 'row', alignItems: 'center' }}>
          <input type="checkbox" checked={isPrimary} onChange={(e) => setPrimary(e.target.checked)} />
          Primary contact for the account
        </label>
        {contact && (
          <label style={{ flexDirection: 'row', alignItems: 'center' }}>
            <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
            Active
          </label>
        )}
      </div>
      <div className="row" style={{ marginTop: 12 }}>
        <button className="primary" disabled={busy}>{contact ? 'Save contact' : 'Add contact'}</button>
        <button type="button" onClick={onDone}>Cancel</button>
      </div>
    </form>
  );
}

/** Editable list of labeled numbers or addresses, with one marked primary. */
function MethodRows<T extends { label: MethodLabel; isPrimary: boolean }>(props: {
  title: string;
  rows: T[];
  setRows: (rows: T[]) => void;
  blank: T;
  render: (row: T, update: (patch: Partial<T>) => void) => React.ReactNode;
}) {
  const { rows, setRows } = props;
  const update = (i: number) => (patch: Partial<T>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const remove = (i: number) => {
    const next = rows.filter((_, j) => j !== i);
    if (rows[i].isPrimary && next.length) next[0] = { ...next[0], isPrimary: true };
    setRows(next);
  };
  return (
    <div role="group" aria-label={props.title}>
      <div className="muted small" style={{ marginBottom: 4 }}>{props.title}</div>
      {rows.map((r, i) => (
        <div key={i} className="row" style={{ gap: 6, marginBottom: 6, flexWrap: 'nowrap' }}>
          <select aria-label="Type" value={r.label} onChange={(e) => update(i)({ label: e.target.value as MethodLabel } as Partial<T>)}>
            {Object.entries(METHOD_LABEL).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </select>
          {props.render(r, update(i))}
          <label style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }} title="Primary">
            <input type="radio" name={props.title} checked={r.isPrimary} onChange={() => setRows(rows.map((x, j) => ({ ...x, isPrimary: j === i })))} />
            Primary
          </label>
          <button type="button" className="link-btn" onClick={() => remove(i)} aria-label="Remove">Remove</button>
        </div>
      ))}
      <button type="button" className="link-btn" onClick={() => setRows([...rows, { ...props.blank, isPrimary: rows.length === 0 }])}>
        + Add
      </button>
    </div>
  );
}

export function PhoneList({ phones }: { phones: ContactPhone[] }) {
  return (
    <>
      {phones.map((p, i) => (
        <div key={p.id ?? i} className={p.isPrimary ? '' : 'small'}>
          <span className="muted small">{METHOD_LABEL[p.label]}</span> <a href={`tel:${p.number}`}>{p.number}</a>
          {p.extension && ` x${p.extension}`}
        </div>
      ))}
    </>
  );
}

export function EmailList({ emails }: { emails: ContactEmail[] }) {
  return (
    <>
      {emails.map((x, i) => (
        <div key={x.id ?? i} className={x.isPrimary ? '' : 'small'}>
          <span className="muted small">{METHOD_LABEL[x.label]}</span> <a href={`mailto:${x.address}`}>{x.address}</a>
        </div>
      ))}
    </>
  );
}
