'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { FormEvent, useState } from 'react';
import { PriorityBadge, ScBadge, StatusBadge } from '@/components/Badges';
import { EmailList, PhoneList } from '@/components/Contacts';
import { ContactSelect } from '@/components/ContactSelect';
import { NearestTechs } from '@/components/NearestTechs';
import { VisitCard } from '@/components/VisitCard';
import { canDispatch, canEdit, useAuth } from '@/lib/auth';
import { fmtDate, fmtDateTime, fromLocalInput, money, STATUS_LABEL } from '@/lib/format';
import type { Account, TicketDetail, TicketStatus, Worker } from '@/lib/types';
import { useLoad } from '@/lib/useLoad';

export default function TicketPage() {
  const { id } = useParams<{ id: string }>();
  const { api, me } = useAuth();
  const { data: t, error, reload } = useLoad(() => api<TicketDetail>(`/tickets/${id}`), [api, id]);
  const [msg, setMsg] = useState<string | null>(null);

  if (error) return <div className="alert error">{error}</div>;
  if (!t) return <span className="muted">Loading…</span>;

  const setStatus = async (status: TicketStatus) => {
    try {
      await api(`/tickets/${t.id}`, { method: 'PATCH', body: { status } });
      setMsg(null);
      await reload();
    } catch (e) {
      setMsg((e as Error).message);
    }
  };

  const closed = t.status === 'COMPLETED' || t.status === 'CANCELLED';
  const total = t.charges.reduce((sum, c) => sum + Number(c.quantity) * Number(c.unitPrice), 0);

  return (
    <>
      <div className="row spread">
        <h1>
          #{t.number} {t.title}
        </h1>
        <div className="row">
          <ScBadge wo={t.serviceChannelWorkOrderId} />
          <StatusBadge status={t.status} />
        </div>
      </div>
      {msg && <div className="alert error">{msg}</div>}

      <div className="panel grid3">
        <div>
          <div className="muted small">Client</div>
          <Link href={`/accounts/${t.account.id}`}>{t.account.name}</Link>
        </div>
        <div>
          <div className="muted small">Site</div>
          {t.site ? t.site.name : <span className="muted">None</span>}
        </div>
        <div>
          <div className="muted small">Site contact</div>
          <TicketContact ticket={t} onChanged={() => void reload()} />
        </div>
        <div>
          <div className="muted small">Priority</div>
          <PriorityBadge priority={t.priority} />
        </div>
        <div>
          <div className="muted small">Opened</div>
          {fmtDateTime(t.createdAt)}
        </div>
        <div>
          <div className="muted small">Not to exceed</div>
          {t.notToExceed ? money(t.notToExceed) : <span className="muted">None</span>}
        </div>
        <div>
          <div className="muted small">Status</div>
          {canEdit(me) ? (
            <select value={t.status} onChange={(e) => void setStatus(e.target.value as TicketStatus)}>
              {Object.entries(STATUS_LABEL).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </select>
          ) : (
            STATUS_LABEL[t.status]
          )}
        </div>
        {t.description && (
          <div style={{ gridColumn: '1 / -1', whiteSpace: 'pre-wrap' }}>
            <div className="muted small">Description</div>
            {t.description}
          </div>
        )}
        {t.resolution && (
          <div style={{ gridColumn: '1 / -1', whiteSpace: 'pre-wrap' }}>
            <div className="muted small">Work done</div>
            {t.resolution}
          </div>
        )}
      </div>

      {canDispatch(me) && !closed && t.site && <NearestTechs ticketId={t.id} onAssigned={() => void reload()} />}

      <div className="panel">
        <h2>Visits</h2>
        {t.visits.length === 0 && <p className="muted">No visits yet.</p>}
        {t.visits.map((v) => (
          <VisitCard key={v.id} visit={v} onChanged={() => void reload()} />
        ))}
        {canDispatch(me) && !closed && <ScheduleVisit ticketId={t.id} onDone={() => void reload()} />}
      </div>

      <div className="panel">
        <div className="row spread">
          <h2>Charges</h2>
          <span className="muted">{t.charges.length ? `Total ${money(total)}` : ''}</span>
        </div>
        {t.charges.length ? (
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Item</th>
                <th>Description</th>
                <th className="num">Qty</th>
                <th className="num">Price</th>
                <th className="num">Amount</th>
                <th>Stage</th>
              </tr>
            </thead>
            <tbody>
              {t.charges.map((c) => (
                <tr key={c.id}>
                  <td>{fmtDate(c.date.slice(0, 10) + 'T12:00:00Z')}</td>
                  <td>{c.item.name}</td>
                  <td>{c.description}</td>
                  <td className="num">{Number(c.quantity)}</td>
                  <td className="num">{money(c.unitPrice)}</td>
                  <td className="num">{c.billable ? money(Number(c.quantity) * Number(c.unitPrice)) : 'Not billable'}</td>
                  <td>{c.stage.toLowerCase()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="muted">Charges appear here when techs check out of travel or a site.</p>
        )}
      </div>

      <Notes ticket={t} onDone={() => void reload()} />
    </>
  );
}

function ScheduleVisit({ ticketId, onDone }: { ticketId: string; onDone: () => void }) {
  const { api } = useAuth();
  const { data: workers } = useLoad(() => api<Worker[]>('/workers'), [api]);
  const [workerId, setWorkerId] = useState('');
  const [start, setStart] = useState('');
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api(`/tickets/${ticketId}/visits`, {
        method: 'POST',
        body: { workerId, scheduledStart: start ? fromLocalInput(start) : undefined },
      });
      setWorkerId('');
      setStart('');
      setError(null);
      onDone();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <form onSubmit={submit} className="row" style={{ alignItems: 'flex-end', marginTop: 8 }}>
      <label>
        Send
        <select required value={workerId} onChange={(e) => setWorkerId(e.target.value)}>
          <option value="">Choose a tech or contractor</option>
          {workers?.map((w) => (
            <option key={w.id} value={w.id}>
              {w.name}
              {w.type === 'CONTRACTOR' ? ' (WorkMarket)' : ''}
            </option>
          ))}
        </select>
      </label>
      <label>
        When
        <input type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} />
      </label>
      <button type="submit">Schedule visit</button>
      {error && <span className="alert error">{error}</span>}
    </form>
  );
}

function Notes({ ticket, onDone }: { ticket: TicketDetail; onDone: () => void }) {
  const { api } = useAuth();
  const [body, setBody] = useState('');
  const [visibility, setVisibility] = useState<'INTERNAL' | 'CUSTOMER' | 'SERVICECHANNEL'>('INTERNAL');
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api(`/tickets/${ticket.id}/notes`, { method: 'POST', body: { body, visibility } });
      setBody('');
      setError(null);
      onDone();
    } catch (err) {
      setError((err as Error).message);
    }
  };
  const VIS = { INTERNAL: 'Internal', CUSTOMER: 'Visible to client', SERVICECHANNEL: 'Sent to ServiceChannel' };
  return (
    <div className="panel">
      <h2>Notes</h2>
      <form onSubmit={submit}>
        <textarea value={body} onChange={(e) => setBody(e.target.value)} placeholder="Add a note" style={{ width: '100%' }} required />
        <div className="row" style={{ marginTop: 6 }}>
          <select value={visibility} onChange={(e) => setVisibility(e.target.value as typeof visibility)}>
            <option value="INTERNAL">{VIS.INTERNAL}</option>
            <option value="CUSTOMER">{VIS.CUSTOMER}</option>
            {ticket.serviceChannelWorkOrderId && <option value="SERVICECHANNEL">{VIS.SERVICECHANNEL}</option>}
          </select>
          <button type="submit">Add note</button>
          {error && <span className="alert error">{error}</span>}
        </div>
      </form>
      {ticket.notes.map((n) => (
        <div key={n.id} style={{ borderTop: '1px solid var(--line)', paddingTop: 8, marginTop: 8 }}>
          <div className="muted small">
            {fmtDateTime(n.createdAt)} · {VIS[n.visibility]}
          </div>
          <div style={{ whiteSpace: 'pre-wrap' }}>{n.body}</div>
        </div>
      ))}
    </div>
  );
}

function TicketContact({ ticket, onChanged }: { ticket: TicketDetail; onChanged: () => void }) {
  const { api, me } = useAuth();
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const account = useLoad(() => (editing ? api<Account>(`/accounts/${ticket.accountId}`) : Promise.resolve(null)), [api, ticket.accountId, editing]);
  const c = ticket.contact;

  if (editing) {
    return (
      <div>
        {error && <div className="alert error">{error}</div>}
        <ContactSelect
          contacts={account.data?.contacts ?? []}
          siteId={ticket.siteId}
          regionalManagerId={ticket.site?.regionalManagerId}
          directorOfOperationsId={ticket.site?.directorOfOperationsId}
          value={ticket.contactId ?? ''}
          disabled={!account.data}
          onChange={async (id) => {
            try {
              await api(`/tickets/${ticket.id}`, { method: 'PATCH', body: { contactId: id || null } });
              setEditing(false);
              onChanged();
            } catch (e) {
              setError((e as Error).message);
            }
          }}
        />{' '}
        <button className="link-btn" onClick={() => setEditing(false)}>Cancel</button>
      </div>
    );
  }
  return (
    <div>
      {c ? (
        <>
          <strong>{c.name}</strong>
          {c.title && <span className="muted"> · {c.title}</span>}
          <PhoneList phones={c.phones} />
          <EmailList emails={c.emails} />
        </>
      ) : (
        <span className="muted">None</span>
      )}
      {canEdit(me) && <> <button className="link-btn" onClick={() => setEditing(true)}>Change</button></>}
    </div>
  );
}
