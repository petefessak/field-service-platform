'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { FormEvent, useState } from 'react';
import { ScBadge, StatusBadge } from '@/components/Badges';
import { Contact, Contacts } from '@/components/Contacts';
import { canDispatch, canEdit, useAuth } from '@/lib/auth';
import { fmtDate } from '@/lib/format';
import { blanksToNull, compact, intOrUndef } from '@/lib/form';
import type { Account, Region, Site, Ticket } from '@/lib/types';
import { useLoad } from '@/lib/useLoad';

interface AccountDetail extends Account {
  sites: Site[];
  contacts: Contact[];
}

const PERMISSION_LABEL = {
  XML: 'Times only (XML)',
  GPS: 'Phone location only (GPS)',
  BOTH: 'Times and location (both)',
} as const;

export default function AccountPage() {
  const { id } = useParams<{ id: string }>();
  const { api, me } = useAuth();
  const acct = useLoad(() => api<AccountDetail>(`/accounts/${id}`), [api, id]);
  const tickets = useLoad(() => api<{ items: Ticket[]; total: number }>(`/tickets?accountId=${id}&take=25`), [api, id]);
  const [editing, setEditing] = useState(false);
  const [addingSite, setAddingSite] = useState(false);
  const [editSite, setEditSite] = useState<Site | null>(null);

  if (acct.error) return <div className="alert error">{acct.error}</div>;
  const a = acct.data;
  if (!a) return <span className="muted">Loading…</span>;

  return (
    <>
      <div className="row spread">
        <div>
          <div className="muted small"><Link href="/accounts">Accounts</Link> / #{a.number}</div>
          <h1>{a.name}</h1>
        </div>
        <div className="row">
          {canEdit(me) && (
            <Link href={`/tickets/new?accountId=${a.id}`}>
              <button className="primary">New ticket</button>
            </Link>
          )}
          {canEdit(me) && !editing && <button onClick={() => setEditing(true)}>Edit</button>}
        </div>
      </div>

      {editing ? (
        <EditAccount account={a} onDone={() => { setEditing(false); void acct.reload(); }} />
      ) : (
        <div className="panel grid3">
          <Field label="Status">{a.status === 'ACTIVE' ? 'Active' : 'Inactive'}</Field>
          <Field label="Phone">{a.phone}</Field>
          <Field label="Email">{a.email}</Field>
          <Field label="Address">{[a.address1, a.address2, a.city, a.state, a.zip].filter(Boolean).join(', ')}</Field>
          <Field label="Billing address">
            {a.billingSameAsMain !== false ? (
              <span className="muted">Same as main address</span>
            ) : (
              <>
                {a.billingName && <div>Attn: {a.billingName}</div>}
                <div>{[a.billingAddress1, a.billingAddress2, a.billingCity, a.billingState, a.billingZip, a.billingCountry].filter(Boolean).join(', ')}</div>
                {a.billingEmail && <div className="small">Invoices to {a.billingEmail}</div>}
              </>
            )}
          </Field>
          <Field label="ServiceChannel subscriber">{a.serviceChannelSubscriberId ?? 'Not a ServiceChannel client'}</Field>
          <Field label="ServiceChannel check-in sends">
            {a.serviceChannelPermission ? PERMISSION_LABEL[a.serviceChannelPermission] : a.serviceChannelSubscriberId ? <span className="badge flag">Not set: check-ins will not be sent</span> : ''}
          </Field>
          {a.notes && <div style={{ gridColumn: '1 / -1' }}><Field label="Notes"><span style={{ whiteSpace: 'pre-wrap' }}>{a.notes}</span></Field></div>}
        </div>
      )}

      <div className="panel">
        <div className="row spread">
          <h2>Sites</h2>
          {canDispatch(me) && !addingSite && <button onClick={() => { setAddingSite(true); setEditSite(null); }}>Add site</button>}
        </div>
        {(addingSite || editSite) && (
          <SiteForm
            accountId={a.id}
            contacts={a.contacts}
            site={editSite}
            onDone={() => { setAddingSite(false); setEditSite(null); void acct.reload(); }}
          />
        )}
        {a.sites.length ? (
          <table>
            <thead>
              <tr>
                <th>Site ID</th>
                <th>Name</th>
                <th>Address</th>
                <th>Region</th>
                <th>Managers</th>
                <th>Contacts</th>
                <th>Geofence</th>
                <th>SC location</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {a.sites.map((s) => (
                <tr key={s.id} className={s.active ? '' : 'muted'}>
                  <td>{s.siteNumber}</td>
                  <td>
                    {s.name}
                    {s.isMain && <> <span className="badge" title="Made from the account address; follows it until edited">Main</span></>}
                    {!s.active && ' (inactive)'}
                  </td>
                  <td>{[s.address1, s.city, s.state, s.zip].filter(Boolean).join(', ')}</td>
                  <td className="small">{s.region?.name ?? <span className="muted">None</span>}</td>
                  <td className="small">
                    {s.regionalManager && <div>Regional: {s.regionalManager.name}</div>}
                    {s.directorOfOperations && <div>Director of ops: {s.directorOfOperations.name}</div>}
                    {!s.regionalManager && !s.directorOfOperations && <span className="muted">None</span>}
                  </td>
                  <td className="small">
                    {a.contacts.filter((c) => c.active && c.sites.some((x) => x.id === s.id)).map((c) => c.name).join(', ') || <span className="muted">Account contacts</span>}
                  </td>
                  <td>
                    {s.geofenceEnabled
                      ? s.latitude != null ? `${s.geofenceRadiusMeters} m` : <span className="badge flag">On, but no map point</span>
                      : <span className="muted">Off</span>}
                  </td>
                  <td>{s.serviceChannelLocationId ?? ''}</td>
                  <td>{canDispatch(me) && <button className="link-btn" onClick={() => { setEditSite(s); setAddingSite(false); }}>Edit</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <span className="muted">No sites yet. Tickets can still be opened without a site.</span>
        )}
      </div>

      <Contacts accountId={a.id} contacts={a.contacts} sites={a.sites} onChanged={() => void acct.reload()} />

      <div className="panel">
        <div className="row spread">
          <h2>Recent tickets</h2>
          {tickets.data && <span className="muted small">{tickets.data.total} in total</span>}
        </div>
        {tickets.data && tickets.data.items.length ? (
          <table>
            <thead><tr><th>#</th><th>Title</th><th>Site</th><th>Status</th><th>Opened</th></tr></thead>
            <tbody>
              {tickets.data.items.map((t) => (
                <tr key={t.id}>
                  <td><Link href={`/tickets/${t.id}`}>{t.number}</Link></td>
                  <td><Link href={`/tickets/${t.id}`}>{t.title}</Link> <ScBadge wo={t.serviceChannelWorkOrderId} /></td>
                  <td>{t.site?.name}</td>
                  <td><StatusBadge status={t.status} /></td>
                  <td className="muted">{fmtDate(t.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <span className="muted">{tickets.loading ? 'Loading…' : 'No tickets yet.'}</span>
        )}
      </div>
    </>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="muted small">{label}</div>
      <div>{children || <span className="muted">None</span>}</div>
    </div>
  );
}

function EditAccount({ account, onDone }: { account: Account; onDone: () => void }) {
  const { api } = useAuth();
  const [f, setF] = useState({
    name: account.name,
    status: account.status,
    email: account.email ?? '',
    phone: account.phone ?? '',
    address1: account.address1 ?? '',
    city: account.city ?? '',
    state: account.state ?? '',
    zip: account.zip ?? '',
    notes: account.notes ?? '',
    serviceChannelSubscriberId: account.serviceChannelSubscriberId?.toString() ?? '',
    serviceChannelPermission: account.serviceChannelPermission ?? '',
    billingName: account.billingName ?? '',
    billingEmail: account.billingEmail ?? '',
    billingAddress1: account.billingAddress1 ?? '',
    billingAddress2: account.billingAddress2 ?? '',
    billingCity: account.billingCity ?? '',
    billingState: account.billingState ?? '',
    billingZip: account.billingZip ?? '',
    billingCountry: account.billingCountry ?? '',
  });
  const [billingSame, setBillingSame] = useState(account.billingSameAsMain !== false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api(`/accounts/${account.id}`, {
        method: 'PATCH',
        // Blank fields are sent as null so clearing a box clears the value.
        body: { ...blanksToNull({ ...f, serviceChannelSubscriberId: intOrUndef(f.serviceChannelSubscriberId) }), billingSameAsMain: billingSame },
      });
      onDone();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <form className="panel" onSubmit={submit}>
      {error && <div className="alert error">{error}</div>}
      <div className="grid3">
        <label>Name<input required value={f.name} onChange={set('name')} /></label>
        <label>
          Status
          <select value={f.status} onChange={set('status')}>
            <option value="ACTIVE">Active</option>
            <option value="INACTIVE">Inactive</option>
          </select>
        </label>
        <label>Phone<input value={f.phone} onChange={set('phone')} /></label>
        <label>Email<input type="email" value={f.email} onChange={set('email')} /></label>
        <label>Address<input value={f.address1} onChange={set('address1')} /></label>
        <label>City<input value={f.city} onChange={set('city')} /></label>
        <label>State<input value={f.state} onChange={set('state')} /></label>
        <label>ZIP<input value={f.zip} onChange={set('zip')} /></label>
        <span />
        <label>ServiceChannel subscriber ID<input inputMode="numeric" pattern="\d*" value={f.serviceChannelSubscriberId} onChange={set('serviceChannelSubscriberId')} /></label>
        <label>
          ServiceChannel check-in sends
          <select value={f.serviceChannelPermission} onChange={set('serviceChannelPermission')}>
            <option value="">Not set</option>
            {Object.entries(PERMISSION_LABEL).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </select>
        </label>
      </div>
      <h2 style={{ marginTop: 16 }}>Billing address</h2>
      <label style={{ flexDirection: 'row', alignItems: 'center' }}>
        <input type="checkbox" checked={billingSame} onChange={(e) => setBillingSame(e.target.checked)} />
        Send invoices to the main address
      </label>
      {!billingSame && (
        <div className="grid3" style={{ marginTop: 8 }}>
          <label>Attention<input value={f.billingName} onChange={set('billingName')} placeholder="e.g. Accounts Payable" /></label>
          <label>Invoice email<input type="email" value={f.billingEmail} onChange={set('billingEmail')} /></label>
          <span />
          <label>Address<input required value={f.billingAddress1} onChange={set('billingAddress1')} /></label>
          <label>Address line 2<input value={f.billingAddress2} onChange={set('billingAddress2')} /></label>
          <label>City<input value={f.billingCity} onChange={set('billingCity')} /></label>
          <label>State<input value={f.billingState} onChange={set('billingState')} /></label>
          <label>ZIP<input value={f.billingZip} onChange={set('billingZip')} /></label>
          <label>Country<input value={f.billingCountry} onChange={set('billingCountry')} /></label>
        </div>
      )}
      <label style={{ marginTop: 12 }}>Notes<textarea rows={3} value={f.notes} onChange={set('notes')} /></label>
      <div className="row" style={{ marginTop: 12 }}>
        <button className="primary" disabled={busy}>Save</button>
        <button type="button" onClick={onDone}>Cancel</button>
      </div>
    </form>
  );
}

function SiteForm({ accountId, contacts, site, onDone }: { accountId: string; contacts: Contact[]; site: Site | null; onDone: () => void }) {
  const { api } = useAuth();
  const [f, setF] = useState({
    name: site?.name ?? '',
    siteNumber: site?.siteNumber ?? '',
    address1: site?.address1 ?? '',
    city: site?.city ?? '',
    state: site?.state ?? '',
    zip: site?.zip ?? '',
    latitude: site?.latitude?.toString() ?? '',
    longitude: site?.longitude?.toString() ?? '',
    geofenceEnabled: site?.geofenceEnabled ?? false,
    geofenceRadiusMeters: (site?.geofenceRadiusMeters ?? 200).toString(),
    serviceChannelLocationId: site?.serviceChannelLocationId?.toString() ?? '',
    regionalManagerId: site?.regionalManagerId ?? '',
    directorOfOperationsId: site?.directorOfOperationsId ?? '',
    regionId: site?.regionId ?? '',
    active: site?.active ?? true,
  });
  const regions = useLoad(() => api<Region[]>('/regions'), [api]);
  const [newRegion, setNewRegion] = useState<string | null>(null);
  const addRegion = async () => {
    if (!newRegion?.trim()) return;
    try {
      const r = await api<Region>('/regions', { method: 'POST', body: { name: newRegion.trim() } });
      await regions.reload();
      setF((x) => ({ ...x, regionId: r.id }));
      setNewRegion(null);
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (f.geofenceEnabled && (!f.latitude || !f.longitude)) {
      setError('A geofence needs the site latitude and longitude.');
      return;
    }
    setBusy(true);
    setError(null);
    const num = (v: string) => (v.trim() === '' ? undefined : Number(v));
    const body = compact({
      ...f,
      latitude: num(f.latitude),
      longitude: num(f.longitude),
      geofenceRadiusMeters: num(f.geofenceRadiusMeters),
      serviceChannelLocationId: intOrUndef(f.serviceChannelLocationId),
      active: site ? f.active : undefined,
    });
    // Clearing the box on an existing site removes the ID (compact would drop the null).
    if (!f.siteNumber.trim() && site?.siteNumber) Object.assign(body, { siteNumber: null });
    if (!f.regionalManagerId && site?.regionalManagerId) Object.assign(body, { regionalManagerId: null });
    if (!f.directorOfOperationsId && site?.directorOfOperationsId) Object.assign(body, { directorOfOperationsId: null });
    if (!f.regionId && site?.regionId) Object.assign(body, { regionId: null });
    try {
      await api(site ? `/sites/${site.id}` : `/accounts/${accountId}/sites`, { method: site ? 'PATCH' : 'POST', body });
      onDone();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} style={{ borderBottom: '1px solid var(--line)', paddingBottom: 16, marginBottom: 12 }}>
      <h2>{site ? `Edit ${site.name}` : 'New site'}</h2>
      {error && <div className="alert error">{error}</div>}
      <div className="grid3">
        <label>Site ID<input value={f.siteNumber} onChange={set('siteNumber')} maxLength={50} placeholder="The client's number, e.g. 1042" /></label>
        <label>Name<input required value={f.name} onChange={set('name')} placeholder="e.g. Downtown store" /></label>
        <label>Address<input value={f.address1} onChange={set('address1')} /></label>
        <label>City<input value={f.city} onChange={set('city')} /></label>
        <label>State<input value={f.state} onChange={set('state')} /></label>
        <label>ZIP<input value={f.zip} onChange={set('zip')} /></label>
        <label>
          Region
          {newRegion === null ? (
            <select
              aria-label="Region"
              value={f.regionId}
              onChange={(e) => (e.target.value === '__new' ? setNewRegion('') : setF({ ...f, regionId: e.target.value }))}
            >
              <option value="">None</option>
              {site?.region && !regions.data?.some((r) => r.id === site.region!.id) && <option value={site.region.id}>{site.region.name} (turned off)</option>}
              {regions.data?.map((r) => (
                <option key={r.id} value={r.id}>{r.name}</option>
              ))}
              <option value="__new">+ New region…</option>
            </select>
          ) : (
            <span className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>
              <input autoFocus aria-label="New region name" value={newRegion} onChange={(e) => setNewRegion(e.target.value)} placeholder="e.g. Pacific Northwest" />
              <button type="button" onClick={() => void addRegion()}>Add</button>
              <button type="button" className="link-btn" onClick={() => setNewRegion(null)}>Cancel</button>
            </span>
          )}
        </label>
        <SiteRoleSelect label="Regional manager" contacts={contacts} value={f.regionalManagerId} onChange={(v) => setF({ ...f, regionalManagerId: v })} />
        <SiteRoleSelect label="Director of operations" contacts={contacts} value={f.directorOfOperationsId} onChange={(v) => setF({ ...f, directorOfOperationsId: v })} />
        <label>ServiceChannel location ID<input inputMode="numeric" pattern="\d*" value={f.serviceChannelLocationId} onChange={set('serviceChannelLocationId')} /></label>
        <label>Latitude<input inputMode="decimal" value={f.latitude} onChange={set('latitude')} placeholder="40.7128" /></label>
        <label>Longitude<input inputMode="decimal" value={f.longitude} onChange={set('longitude')} placeholder="-74.0060" /></label>
        <label>Geofence radius (meters)<input type="number" min={25} max={5000} value={f.geofenceRadiusMeters} onChange={set('geofenceRadiusMeters')} /></label>
      </div>
      <div className="row" style={{ marginTop: 12 }}>
        <label style={{ flexDirection: 'row', alignItems: 'center' }}>
          <input type="checkbox" checked={f.geofenceEnabled} onChange={(e) => setF({ ...f, geofenceEnabled: e.target.checked })} />
          Flag check-ins made outside the geofence
        </label>
        {site && (
          <label style={{ flexDirection: 'row', alignItems: 'center' }}>
            <input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />
            Active
          </label>
        )}
      </div>
      <div className="row" style={{ marginTop: 12 }}>
        <button className="primary" disabled={busy}>{site ? 'Save site' : 'Add site'}</button>
        <button type="button" onClick={onDone}>Cancel</button>
      </div>
    </form>
  );
}

/** Picks one of the account's contacts for a role on a site. */
function SiteRoleSelect({ label, contacts, value, onChange }: { label: string; contacts: Contact[]; value: string; onChange: (id: string) => void }) {
  return (
    <label>
      {label}
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{contacts.length ? 'None' : 'Add them under Contacts first'}</option>
        {contacts
          .filter((c) => c.active || c.id === value)
          .map((c) => (
            <option key={c.id} value={c.id}>{[c.name, c.title].filter(Boolean).join(' · ')}</option>
          ))}
      </select>
    </label>
  );
}
