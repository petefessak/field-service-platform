'use client';

import { FormEvent, useState } from 'react';
import { canDispatch, useAuth } from '@/lib/auth';
import { compact } from '@/lib/form';
import type { Worker } from '@/lib/types';
import { useLoad } from '@/lib/useLoad';

export default function WorkersPage() {
  const { api, me } = useAuth();
  const [type, setType] = useState<Worker['type'] | ''>('');
  const [inactive, setInactive] = useState(false);
  const [editing, setEditing] = useState<Worker | 'new' | null>(null);

  const params = new URLSearchParams();
  if (type) params.set('type', type);
  if (inactive) params.set('includeInactive', 'true');
  const qs = params.toString();
  const list = useLoad(() => api<Worker[]>(`/workers?${qs}`), [api, qs]);

  return (
    <>
      <div className="row spread">
        <h1>Techs and contractors</h1>
        {canDispatch(me) && !editing && <button className="primary" onClick={() => setEditing('new')}>Add person</button>}
      </div>
      <p className="muted" style={{ marginTop: 0 }}>
        Everyone who can be sent to a job. Employees sign in to the tech app. WorkMarket contractors do not need a login: the office checks them in and out from the ticket or the dispatch board.
      </p>
      {editing && (
        <WorkerForm
          worker={editing === 'new' ? null : editing}
          onDone={() => { setEditing(null); void list.reload(); }}
        />
      )}
      <div className="panel row">
        <label>
          Type
          <select value={type} onChange={(e) => setType(e.target.value as Worker['type'] | '')}>
            <option value="">Everyone</option>
            <option value="EMPLOYEE">Employees</option>
            <option value="CONTRACTOR">WorkMarket contractors</option>
          </select>
        </label>
        <label style={{ flexDirection: 'row', alignItems: 'center' }}>
          <input type="checkbox" checked={inactive} onChange={(e) => setInactive(e.target.checked)} />
          Show inactive
        </label>
        <span className="muted small" style={{ marginLeft: 'auto' }}>{list.data ? `${list.data.length} people` : ''}</span>
      </div>
      {list.error && <div className="alert error">{list.error}</div>}
      <div className="panel">
        {list.data && list.data.length ? (
          <table>
            <thead><tr><th>Name</th><th>Type</th><th>Email</th><th>Phone</th><th>WorkMarket ID</th><th></th></tr></thead>
            <tbody>
              {list.data.map((w) => (
                <tr key={w.id} className={w.active ? '' : 'muted'}>
                  <td>{w.name}{!w.active && ' (inactive)'}</td>
                  <td>{w.type === 'EMPLOYEE' ? 'Employee' : 'Contractor'}</td>
                  <td>{w.email}</td>
                  <td>{w.phone}</td>
                  <td>{w.workMarketUserId}</td>
                  <td>{canDispatch(me) && <button className="link-btn" onClick={() => setEditing(w)}>Edit</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <span className="muted">{list.loading ? 'Loading…' : 'Nobody yet.'}</span>
        )}
      </div>
    </>
  );
}

function WorkerForm({ worker, onDone }: { worker: Worker | null; onDone: () => void }) {
  const { api } = useAuth();
  const [f, setF] = useState({
    name: worker?.name ?? '',
    type: worker?.type ?? 'CONTRACTOR',
    email: worker?.email ?? '',
    phone: worker?.phone ?? '',
    workMarketUserId: worker?.workMarketUserId ?? '',
    active: worker?.active ?? true,
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const body = compact({ ...f, active: worker ? f.active : undefined });
      await api(worker ? `/workers/${worker.id}` : '/workers', { method: worker ? 'PATCH' : 'POST', body });
      onDone();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <form className="panel" onSubmit={submit}>
      <h2>{worker ? `Edit ${worker.name}` : 'Add person'}</h2>
      {error && <div className="alert error">{error}</div>}
      <div className="grid3">
        <label>Name<input required value={f.name} onChange={set('name')} /></label>
        <label>
          Type
          <select value={f.type} onChange={set('type')}>
            <option value="EMPLOYEE">Employee</option>
            <option value="CONTRACTOR">WorkMarket contractor</option>
          </select>
        </label>
        {f.type === 'CONTRACTOR' ? (
          <label>WorkMarket user ID<input value={f.workMarketUserId} onChange={set('workMarketUserId')} /></label>
        ) : (
          <span />
        )}
        <label>Email<input type="email" value={f.email} onChange={set('email')} /></label>
        <label>Phone<input value={f.phone} onChange={set('phone')} /></label>
      </div>
      {worker && (
        <label style={{ flexDirection: 'row', alignItems: 'center', marginTop: 12 }}>
          <input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />
          Active
        </label>
      )}
      <div className="row" style={{ marginTop: 12 }}>
        <button className="primary" disabled={busy}>{worker ? 'Save' : 'Add'}</button>
        <button type="button" onClick={onDone}>Cancel</button>
      </div>
    </form>
  );
}
