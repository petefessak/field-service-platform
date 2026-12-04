'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { FormEvent, Suspense, useEffect, useState } from 'react';
import { AccountPicker } from '@/components/AccountPicker';
import { useAuth } from '@/lib/auth';
import { PRIORITY_LABEL } from '@/lib/format';
import type { Account, Priority, Ticket } from '@/lib/types';

function NewTicketForm() {
  const { api } = useAuth();
  const router = useRouter();
  const search = useSearchParams();
  const [account, setAccount] = useState<Account | null>(null);
  const [siteId, setSiteId] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<Priority>('NORMAL');
  const [source, setSource] = useState('PHONE');
  const [wo, setWo] = useState('');
  const [nte, setNte] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Opened from an account page: preselect it.
  const accountId = search.get('accountId');
  useEffect(() => {
    if (accountId) api<Account>(`/accounts/${accountId}`).then(setAccount).catch(() => undefined);
  }, [accountId, api]);

  // Load the full account (with sites) when picked from search.
  const pick = async (a: Account | null) => {
    setSiteId('');
    setAccount(a ? await api<Account>(`/accounts/${a.id}`) : null);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!account) return setError('Choose a client.');
    setSaving(true);
    setError(null);
    try {
      const t = await api<Ticket>('/tickets', {
        method: 'POST',
        body: {
          accountId: account.id,
          siteId: siteId || undefined,
          title,
          description: description || undefined,
          priority,
          source: wo ? 'SERVICECHANNEL' : source,
          serviceChannelWorkOrderId: wo ? Number(wo) : undefined,
          notToExceed: nte ? Number(nte) : undefined,
        },
      });
      router.push(`/tickets/${t.id}`);
    } catch (err) {
      setError((err as Error).message);
      setSaving(false);
    }
  };

  const sites = account?.sites?.filter((s) => s.active) ?? [];
  return (
    <form onSubmit={submit}>
      <h1>New ticket</h1>
      {error && <div className="alert error">{error}</div>}
      <div className="panel">
        <div className="grid2">
          <label style={{ gridColumn: '1 / -1' }}>
            Client
            <AccountPicker value={account} onChange={(a) => void pick(a)} />
          </label>
          <label>
            Site
            <select value={siteId} onChange={(e) => setSiteId(e.target.value)} disabled={!account}>
              <option value="">{sites.length ? 'Choose a site' : 'No sites on this account'}</option>
              {sites.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.siteNumber ? `${s.siteNumber} · ` : ''}
                  {s.name}
                  {s.city ? `, ${s.city}` : ''}
                </option>
              ))}
            </select>
          </label>
          <label>
            Priority
            <select value={priority} onChange={(e) => setPriority(e.target.value as Priority)}>
              {Object.entries(PRIORITY_LABEL).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </select>
          </label>
          <label style={{ gridColumn: '1 / -1' }}>
            Title
            <input required value={title} onChange={(e) => setTitle(e.target.value)} maxLength={300} />
          </label>
          <label style={{ gridColumn: '1 / -1' }}>
            Description
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} />
          </label>
          <label>
            Source
            <select value={source} onChange={(e) => setSource(e.target.value)} disabled={!!wo}>
              <option value="PHONE">Phone</option>
              <option value="EMAIL">Email</option>
              <option value="MANUAL">Other</option>
            </select>
          </label>
          <div />
          <label>
            ServiceChannel work order # (if any)
            <input value={wo} onChange={(e) => setWo(e.target.value.replace(/\D/g, ''))} inputMode="numeric" />
          </label>
          <label>
            Not-to-exceed amount ($)
            <input value={nte} onChange={(e) => setNte(e.target.value)} type="number" min="0" step="0.01" />
          </label>
        </div>
      </div>
      <button className="primary" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Create ticket'}</button>
    </form>
  );
}

export default function NewTicketPage() {
  return (
    <Suspense>
      <NewTicketForm />
    </Suspense>
  );
}
