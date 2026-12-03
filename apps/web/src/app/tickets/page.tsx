'use client';

import Link from 'next/link';
import { useState } from 'react';
import { PriorityBadge, ScBadge, StatusBadge } from '@/components/Badges';
import { canEdit, useAuth } from '@/lib/auth';
import { fmtDate, STATUS_LABEL } from '@/lib/format';
import type { Ticket, TicketStatus } from '@/lib/types';
import { useLoad } from '@/lib/useLoad';

export default function TicketsPage() {
  const { api, me } = useAuth();
  const [view, setView] = useState<'open' | 'closed' | 'all'>('open');
  const [status, setStatus] = useState<TicketStatus | ''>('');
  const [wo, setWo] = useState('');

  const params = new URLSearchParams({ take: '100' });
  if (status) params.set('status', status);
  else if (view !== 'all') params.set('open', view === 'open' ? 'true' : 'false');
  if (/^\d+$/.test(wo.trim())) params.set('serviceChannelWorkOrderId', wo.trim());
  const qs = params.toString();

  const { data, error, loading } = useLoad(() => api<{ items: Ticket[]; total: number }>(`/tickets?${qs}`), [api, qs]);

  return (
    <>
      <div className="row spread">
        <h1>Tickets</h1>
        {canEdit(me) && (
          <Link href="/tickets/new">
            <button className="primary">New ticket</button>
          </Link>
        )}
      </div>
      <div className="panel row">
        <label>
          Show
          <select value={view} onChange={(e) => setView(e.target.value as typeof view)} disabled={!!status}>
            <option value="open">Open</option>
            <option value="closed">Closed</option>
            <option value="all">All</option>
          </select>
        </label>
        <label>
          Status
          <select value={status} onChange={(e) => setStatus(e.target.value as TicketStatus | '')}>
            <option value="">Any</option>
            {Object.entries(STATUS_LABEL).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </select>
        </label>
        <label>
          ServiceChannel WO #
          <input value={wo} onChange={(e) => setWo(e.target.value)} placeholder="e.g. 88001234" inputMode="numeric" />
        </label>
        <span className="muted small" style={{ marginLeft: 'auto' }}>{data ? `${data.total} tickets` : ''}</span>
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
                <th>Title</th>
                <th>Client and site</th>
                <th>Status</th>
                <th>Priority</th>
                <th>Opened</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((t) => (
                <tr key={t.id}>
                  <td><Link href={`/tickets/${t.id}`}>{t.number}</Link></td>
                  <td>
                    <Link href={`/tickets/${t.id}`}>{t.title}</Link> <ScBadge wo={t.serviceChannelWorkOrderId} />
                  </td>
                  <td>
                    {t.account.name}
                    {t.site && <div className="muted small">{t.site.name}</div>}
                  </td>
                  <td><StatusBadge status={t.status} /></td>
                  <td><PriorityBadge priority={t.priority} /></td>
                  <td className="muted">{fmtDate(t.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <span className="muted">No tickets match.</span>
        )}
      </div>
    </>
  );
}
