'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { PriorityBadge, ScBadge } from '@/components/Badges';
import { VisitCard } from '@/components/VisitCard';
import { useAuth } from '@/lib/auth';
import { ago, fmtMinutes, fmtTime, mapLink, minutesBetween, OUTCOME_LABEL, truckState } from '@/lib/format';
import type { DispatchVisit, Ticket, Vehicle, Worker } from '@/lib/types';
import { useLoad } from '@/lib/useLoad';

const pad = (n: number) => String(n).padStart(2, '0');
const dayInput = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dayLabel = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric' });

/** Where the visit stands right now, for the colored line on each card. */
function visitState(v: DispatchVisit): { label: string; cls: string } {
  if (v.closedAt) return { label: v.outcome ? OUTCOME_LABEL[v.outcome] : 'Done', cls: 'COMPLETED' };
  const open = v.segments.find((s) => !s.endedAt);
  if (open?.kind === 'TRAVEL') return { label: `On the road ${fmtMinutes(minutesBetween(open.startedAt, null))}`, cls: 'IN_PROGRESS' };
  if (open?.kind === 'ONSITE') return { label: `On site ${fmtMinutes(minutesBetween(open.startedAt, null))}`, cls: 'IN_PROGRESS' };
  if (v.segments.length) return { label: 'Between check-ins', cls: 'WAITING_PARTS' };
  return { label: 'Not started', cls: 'SCHEDULED' };
}

export default function DispatchPage() {
  const { api } = useAuth();
  const [day, setDay] = useState(() => dayInput(new Date()));
  const [selected, setSelected] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  // Day boundaries in the browser's time zone (the office's).
  const [from, to] = useMemo(() => {
    const start = new Date(`${day}T00:00`);
    const end = new Date(start);
    end.setDate(end.getDate() + 1);
    return [start.toISOString(), end.toISOString()];
  }, [day]);

  const visits = useLoad(() => api<DispatchVisit[]>(`/visits?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`), [api, from, to, tick]);
  const workers = useLoad(() => api<Worker[]>('/workers'), [api]);
  // Truck positions from OneStep GPS, when connected. The board works without them.
  const trucks = useLoad(() => api<Vehicle[]>('/vehicles').catch(() => [] as Vehicle[]), [api, tick]);
  // New calls nobody has been sent to yet.
  const newCalls = useLoad(() => api<{ items: Ticket[] }>('/tickets?status=NEW&take=50').then((r) => r.items), [api, tick]);
  const truckOf = (workerId: string) => trucks.data?.find((t) => t.workerId === workerId);

  // Refresh every minute so the board follows techs checking in from the field.
  useEffect(() => {
    const h = setInterval(() => setTick((t) => t + 1), 60_000);
    return () => clearInterval(h);
  }, []);

  const lanes = useMemo(() => {
    const list = visits.data ?? [];
    const byWorker = new Map<string, DispatchVisit[]>();
    for (const v of list) {
      if (!v.scheduledStart) continue;
      byWorker.set(v.workerId, [...(byWorker.get(v.workerId) ?? []), v]);
    }
    // Every active worker gets a lane, employees first, so an idle tech is visible too.
    const people = [...(workers.data ?? [])];
    for (const v of list) if (!people.some((w) => w.id === v.workerId)) people.push(v.worker);
    people.sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'EMPLOYEE' ? -1 : 1));
    return {
      unscheduled: list.filter((v) => !v.scheduledStart),
      people: people
        .map((w) => ({ worker: w, visits: byWorker.get(w.id) ?? [] }))
        .filter((l) => l.worker.type === 'EMPLOYEE' || l.visits.length > 0),
    };
  }, [visits.data, workers.data]);

  const current = visits.data?.find((v) => v.id === selected) ?? null;
  const shift = (n: number) => {
    const d = new Date(`${day}T00:00`);
    d.setDate(d.getDate() + n);
    setDay(dayInput(d));
    setSelected(null);
  };

  return (
    <>
      <div className="row spread">
        <h1>Dispatch</h1>
        <div className="row">
          <button onClick={() => shift(-1)} aria-label="Previous day">‹</button>
          <input type="date" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} />
          <button onClick={() => shift(1)} aria-label="Next day">›</button>
          <button onClick={() => { setDay(dayInput(new Date())); setSelected(null); }}>Today</button>
        </div>
      </div>
      <p className="muted" style={{ marginTop: 0 }}>
        {dayLabel.format(new Date(`${day}T00:00`))}. Anyone checked in right now is shown whatever day the visit was scheduled for. Contractors only get a lane when they have work that day.
      </p>
      {(visits.error || workers.error) && <div className="alert error">{visits.error ?? workers.error}</div>}

      {current && (
        <div className="panel">
          <div className="row spread">
            <div>
              <Link href={`/tickets/${current.ticket.id}`}>
                <strong>#{current.ticket.number} {current.ticket.title}</strong>
              </Link>{' '}
              <ScBadge wo={current.ticket.serviceChannelWorkOrderId} />
              <div className="muted small">
                {current.ticket.account.name}
                {current.ticket.site && ` · ${current.ticket.site.name}`}
              </div>
            </div>
            <button className="link-btn" onClick={() => setSelected(null)}>Close</button>
          </div>
          <VisitCard key={current.id} visit={current} onChanged={() => setTick((t) => t + 1)} />
        </div>
      )}

      {visits.loading && !visits.data ? (
        <span className="muted">Loading…</span>
      ) : (
        <div className="board">
          <div className="lane">
            <h3><span>New calls</span><span className="muted">{newCalls.data?.length ?? 0}</span></h3>
            {!newCalls.data?.length && <div className="muted small">Nothing waiting.</div>}
            {newCalls.data?.map((t) => (
              <Link key={t.id} href={`/tickets/${t.id}`} className="card" style={{ display: 'block', color: 'inherit' }}>
                <div className="row spread small">
                  <span className="muted">Opened {fmtTime(t.createdAt)}</span>
                  <PriorityBadge priority={t.priority} />
                </div>
                <div className="title">#{t.number} {t.title}</div>
                <div className="small muted">{t.account.name}{t.site && ` · ${t.site.name}`}</div>
                <div className="small" style={{ marginTop: 6 }}>
                  <ScBadge wo={t.serviceChannelWorkOrderId} /> <span style={{ color: 'var(--accent)' }}>Find nearest tech ›</span>
                </div>
              </Link>
            ))}
          </div>
          <Lane title="Not scheduled" visits={lanes.unscheduled} selected={selected} onSelect={setSelected} empty="Nothing waiting." />
          {lanes.people.map((l) => (
            <Lane
              key={l.worker.id}
              title={l.worker.name}
              subtitle={l.worker.type === 'CONTRACTOR' ? 'WorkMarket' : undefined}
              truck={truckOf(l.worker.id)}
              visits={l.visits}
              selected={selected}
              onSelect={setSelected}
              empty="No visits."
            />
          ))}
        </div>
      )}
    </>
  );
}

function Lane(props: {
  title: string;
  subtitle?: string;
  truck?: Vehicle;
  visits: DispatchVisit[];
  selected: string | null;
  onSelect: (id: string) => void;
  empty: string;
}) {
  return (
    <div className="lane">
      <h3>
        <span>
          {props.title} {props.subtitle && <span className="muted small">{props.subtitle}</span>}
        </span>
        <span className="muted">{props.visits.length}</span>
      </h3>
      {props.truck && <TruckLine truck={props.truck} />}
      {props.visits.length === 0 && <div className="muted small">{props.empty}</div>}
      {props.visits.map((v) => {
        const st = visitState(v);
        const flagged = v.segments.some((s) => s.outsideGeofence);
        return (
          <button
            key={v.id}
            className="card"
            onClick={() => props.onSelect(v.id)}
            style={{ display: 'block', width: '100%', textAlign: 'left', outline: props.selected === v.id ? '2px solid var(--accent)' : undefined }}
          >
            <div className="row spread small">
              <span className="muted">{v.scheduledStart ? fmtTime(v.scheduledStart) : v.worker.name}</span>
              <PriorityBadge priority={v.ticket.priority} />
            </div>
            <div className="title">#{v.ticket.number} {v.ticket.title}</div>
            <div className="small muted">
              {v.ticket.account.name}
              {v.ticket.site && ` · ${v.ticket.site.name}`}
            </div>
            <div className="row small" style={{ marginTop: 6, gap: 6 }}>
              <span className={`badge ${st.cls}`}>{st.label}</span>
              <ScBadge wo={v.ticket.serviceChannelWorkOrderId} />
              {flagged && <span className="badge flag">Geofence</span>}
            </div>
          </button>
        );
      })}
    </div>
  );
}

function TruckLine({ truck }: { truck: Vehicle }) {
  const st = truckState(truck);
  return (
    <div className="row small" style={{ gap: 6, marginBottom: 8 }} title={`Truck ${truck.name}, last report ${ago(truck.lastReportedAt)}`}>
      <span className="muted">{truck.name}</span>
      <span className={`badge ${st.cls}`}>{st.label}</span>
      {truck.lastLatitude != null && truck.lastLongitude != null && (
        <a href={mapLink(truck.lastLatitude, truck.lastLongitude)} target="_blank" rel="noreferrer">map</a>
      )}
    </div>
  );
}
