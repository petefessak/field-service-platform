'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { FormEvent, useState } from 'react';
import { canEdit, useAuth } from '@/lib/auth';
import { compact } from '@/lib/form';
import type { Account } from '@/lib/types';
import { useLoad } from '@/lib/useLoad';

const KIND_LABEL = { CUSTOMER: 'Customer', VENDOR: 'Vendor', LEAD: 'Lead' } as const;

export default function AccountsPage() {
  const { api, me } = useAuth();
  const [q, setQ] = useState('');
  const [kind, setKind] = useState<Account['kind'] | ''>('CUSTOMER');
  const [adding, setAdding] = useState(false);

  const params = new URLSearchParams({ take: '100' });
  if (q.trim()) params.set('q', q.trim());
  if (kind) params.set('kind', kind);
  const qs = params.toString();
  const { data, error, loading } = useLoad(() => api<{ items: Account[]; total: number }>(`/accounts?${qs}`), [api, qs]);

  return (
    <>
      <div className="row spread">
        <h1>Accounts</h1>
        {canEdit(me) && !adding && (
          <button className="primary" onClick={() => setAdding(true)}>New account</button>
        )}
      </div>
      {adding && <NewAccount onCancel={() => setAdding(false)} />}
      <div className="panel row">
        <label>
          Search
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Client name" />
        </label>
        <label>
          Type
          <select value={kind} onChange={(e) => setKind(e.target.value as Account['kind'] | '')}>
            <option value="">Any</option>
            {Object.entries(KIND_LABEL).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </select>
        </label>
        <span className="muted small" style={{ marginLeft: 'auto' }}>
          {data ? (data.total > data.items.length ? `First ${data.items.length} of ${data.total}` : `${data.total} accounts`) : ''}
        </span>
      </div>
      {error && <div className="alert error">{error}</div>}
      <div className="panel">
        {loading && !data ? (
          <span className="muted">Loading…</span>
        ) : data && data.items.length ? (
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>Name</th>
                <th>City</th>
                <th>Phone</th>
                <th>ServiceChannel</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((a) => (
                <tr key={a.id}>
                  <td>{a.number}</td>
                  <td><Link href={`/accounts/${a.id}`}>{a.name}</Link></td>
                  <td>{[a.city, a.state].filter(Boolean).join(', ')}</td>
                  <td>{a.phone}</td>
                  <td>{a.serviceChannelSubscriberId ? <span className="badge sc">Subscriber {a.serviceChannelSubscriberId}</span> : ''}</td>
                  <td className={a.status === 'ACTIVE' ? '' : 'muted'}>{a.status === 'ACTIVE' ? 'Active' : 'Inactive'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <span className="muted">No accounts match.</span>
        )}
      </div>
    </>
  );
}

function NewAccount({ onCancel }: { onCancel: () => void }) {
  const { api } = useAuth();
  const router = useRouter();
  const [f, setF] = useState({ name: '', kind: 'CUSTOMER', email: '', phone: '', address1: '', city: '', state: '', zip: '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const a = await api<Account>('/accounts', { method: 'POST', body: compact(f) });
      router.push(`/accounts/${a.id}`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <form className="panel" onSubmit={submit}>
      <h2>New account</h2>
      {error && <div className="alert error">{error}</div>}
      <div className="grid2">
        <label>Name<input required value={f.name} onChange={set('name')} /></label>
        <label>
          Type
          <select value={f.kind} onChange={set('kind')}>
            {Object.entries(KIND_LABEL).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </select>
        </label>
        <label>Email<input type="email" value={f.email} onChange={set('email')} /></label>
        <label>Phone<input value={f.phone} onChange={set('phone')} /></label>
        <label>Address<input value={f.address1} onChange={set('address1')} /></label>
        <label>City<input value={f.city} onChange={set('city')} /></label>
        <label>State<input value={f.state} onChange={set('state')} /></label>
        <label>ZIP<input value={f.zip} onChange={set('zip')} /></label>
      </div>
      <div className="row" style={{ marginTop: 12 }}>
        <button className="primary" disabled={busy}>Create account</button>
        <button type="button" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}
