'use client';

import { FormEvent, useState } from 'react';
import { canEdit, useAuth } from '@/lib/auth';
import type { Region } from '@/lib/types';
import { useLoad } from '@/lib/useLoad';

/** The region pick list used on sites. Regions are turned off, never deleted, so old sites keep theirs. */
export default function RegionsPage() {
  const { api, me } = useAuth();
  const list = useLoad(() => api<Region[]>('/regions?includeInactive=true'), [api]);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const edit = canEdit(me);

  const save = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
      await list.reload();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const add = (e: FormEvent) => {
    e.preventDefault();
    if (name.trim()) void save(() => api('/regions', { method: 'POST', body: { name: name.trim(), sortOrder: (list.data?.length ?? 0) + 1 } }).then(() => setName('')));
  };

  return (
    <>
      <h1>Regions</h1>
      <p className="muted" style={{ marginTop: 0 }}>The choices for a site's region. Turning one off hides it from the list but keeps it on sites that already have it.</p>
      {error && <div className="alert error">{error}</div>}
      <div className="panel">
        <table>
          <thead><tr><th>Region</th><th>Sites</th><th>Shown in list</th></tr></thead>
          <tbody>
            {list.data?.map((r) => (
              <tr key={r.id} className={r.active ? '' : 'muted'}>
                <td>
                  {edit ? (
                    <input
                      aria-label={`Name of ${r.name}`}
                      defaultValue={r.name}
                      onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== r.name && void save(() => api(`/regions/${r.id}`, { method: 'PATCH', body: { name: e.target.value.trim() } }))}
                    />
                  ) : (
                    r.name
                  )}
                </td>
                <td>{r._count?.sites ?? 0}</td>
                <td>
                  <input
                    type="checkbox"
                    aria-label={`Show ${r.name}`}
                    checked={r.active}
                    disabled={!edit}
                    onChange={(e) => void save(() => api(`/regions/${r.id}`, { method: 'PATCH', body: { active: e.target.checked } }))}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {edit && (
          <form className="row" style={{ marginTop: 12 }} onSubmit={add}>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="New region, e.g. Pacific Northwest" aria-label="New region" />
            <button type="submit">Add region</button>
          </form>
        )}
      </div>
    </>
  );
}
