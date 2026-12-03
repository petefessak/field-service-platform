'use client';

import Link from 'next/link';
import { DragEvent, FormEvent, useEffect, useMemo, useState } from 'react';
import { PriorityBadge, ScBadge } from '@/components/Badges';
import { VisitCard } from '@/components/VisitCard';
import { canDispatch, useAuth } from '@/lib/auth';
import { ago, fmtMinutes, fmtTime, fromLocalInput, mapLink, minutesBetween, OUTCOME_LABEL, toLocalInput, truckState } from '@/lib/format';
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

/** Hour rows on each tech's lane. Visits outside these hours sit in the first or last row. */
const FIRST_HOUR = 6;
const LAST_HOUR = 19;
const HOURS = Array.from({ length: LAST_HOUR - FIRST_HOUR + 1 }, (_, i) => FIRST_HOUR + i);
const hourLabel = (h: number) => `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? 'AM' : 'PM'}`;
const slotOf = (iso: string) => Math.min(LAST_HOUR, Math.max(FIRST_HOUR, new Date(iso).getHours()));

/** What is being dragged. Kept in state because browsers hide drag data until the drop. */
type Drag = { type: 'ticket'; ticket: Ticket } | { type: 'visit'; visit: DispatchVisit };
/** Where it was dropped: a tech at an hour, or the "Not scheduled" lane. */
type Target = { workerId: string; hour: number } | { unscheduled: true };

/** A visit can be moved until someone checks in on it. */
const movable = (v: DispatchVisit) => !v.closedAt && v.segments.length === 0;

export default function DispatchPage() {
  const { api, me } = useAuth();
  const dispatcher = canDispatch(me);
  const [day, setDay] = useState(() => dayInput(new Date()));
  const [selected, setSelected] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; undo?: () => Promise<void> } | null>(null);
  const [extraLanes, setExtraLanes] = useState<string[]>([]);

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
  useEffect(() => {
    if (!toast) return;
    const h = setTimeout(() => setToast(null), 8000);
    return () => clearTimeout(h);
  }, [toast]);

  const lanes = useMemo(() => {
    const list = visits.data ?? [];
    const byWorker = new Map<string, DispatchVisit[]>();
    for (const v of list) {
      if (!v.scheduledStart) continue;
      byWorker.set(v.workerId, [...(byWorker.get(v.workerId) ?? []), v]);
    }
    // Every active employee gets a lane, so an idle tech is visible too. Contractors get one when
    // they have work that day or the dispatcher adds them.
    const people = [...(workers.data ?? [])];
    for (const v of list) if (!people.some((w) => w.id === v.workerId)) people.push(v.worker);
    people.sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'EMPLOYEE' ? -1 : 1));
    const shown = people
      .map((w) => ({ worker: w, visits: byWorker.get(w.id) ?? [] }))
      .filter((l) => l.worker.type === 'EMPLOYEE' || l.visits.length > 0 || extraLanes.includes(l.worker.id));
    return {
      unscheduled: list.filter((v) => !v.scheduledStart),
      people: shown,
      hiddenContractors: people.filter((w) => w.type === 'CONTRACTOR' && !shown.some((l) => l.worker.id === w.id)),
    };
  }, [visits.data, workers.data, extraLanes]);

  const workerName = (id: string) => workers.data?.find((w) => w.id === id)?.name ?? 'that tech';
  const slotTime = (hour: number) => new Date(`${day}T${String(hour).padStart(2, '0')}:00`);

  const run = async (work: () => Promise<void>) => {
    setSaving(true);
    setError(null);
    try {
      await work();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
      setTick((t) => t + 1);
    }
  };

  const moveVisit = (v: DispatchVisit, workerId: string | undefined, start: Date | null) =>
    api(`/visits/${v.id}`, { method: 'PATCH', body: { ...(workerId ? { workerId } : {}), scheduledStart: start ? start.toISOString() : null } });

  /** Applies a drop. New calls become a visit; visits are moved, with an undo. */
  const drop = (d: Drag, target: Target) =>
    run(async () => {
      if (d.type === 'ticket') {
        if ('unscheduled' in target) return;
        const at = slotTime(target.hour);
        await api(`/tickets/${d.ticket.id}/visits`, { method: 'POST', body: { workerId: target.workerId, scheduledStart: at.toISOString() } });
        setToast({ text: `#${d.ticket.number} sent to ${workerName(target.workerId)} at ${fmtTime(at.toISOString())}.` });
        return;
      }
      const v = d.visit;
      const before = { workerId: v.workerId, start: v.scheduledStart ? new Date(v.scheduledStart) : null };
      if ('unscheduled' in target) {
        if (!v.scheduledStart) return;
        await moveVisit(v, undefined, null);
        setToast({ text: `#${v.ticket.number} is no longer scheduled.`, undo: () => moveVisit(v, before.workerId, before.start).then(() => undefined) });
        return;
      }
      // Dropping in the same hour keeps the minutes it already had.
      const sameSlot = v.workerId === target.workerId && v.scheduledStart && slotOf(v.scheduledStart) === target.hour;
      if (sameSlot) return;
      const at = slotTime(target.hour);
      await moveVisit(v, target.workerId === v.workerId ? undefined : target.workerId, at);
      setToast({
        text: `#${v.ticket.number} moved to ${workerName(target.workerId)} at ${fmtTime(at.toISOString())}.`,
        undo: () => moveVisit(v, before.workerId, before.start).then(() => undefined),
      });
    });

  const current = visits.data?.find((v) => v.id === selected) ?? null;
  const shift = (n: number) => {
    const d = new Date(`${day}T00:00`);
    d.setDate(d.getDate() + n);
    setDay(dayInput(d));
    setSelected(null);
  };

  const dnd = { drag, setDrag, drop, enabled: dispatcher && !saving };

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
        {dayLabel.format(new Date(`${day}T00:00`))}.{' '}
        {dispatcher
          ? 'Drag a new call onto a tech and hour to send them, or drag a visit to move it. Visits can be moved until someone checks in.'
          : 'Anyone checked in right now is shown whatever day the visit was scheduled for.'}
      </p>
      {(visits.error || workers.error) && <div className="alert error">{visits.error ?? workers.error}</div>}
      {error && <div className="alert error">{error}</div>}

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
          {dispatcher && movable(current) && (
            <MoveForm
              key={current.id + (current.scheduledStart ?? '')}
              visit={current}
              workers={workers.data ?? []}
              onMove={(workerId, start) => run(async () => { await moveVisit(current, workerId === current.workerId ? undefined : workerId, start); })}
            />
          )}
          <VisitCard key={current.id} visit={current} onChanged={() => setTick((t) => t + 1)} />
        </div>
      )}

      {dispatcher && lanes.hiddenContractors.length > 0 && (
        <div className="row small" style={{ marginBottom: 8 }}>
          <label style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            Add a contractor lane
            <select value="" onChange={(e) => e.target.value && setExtraLanes((x) => [...x, e.target.value])}>
              <option value="">Choose…</option>
              {lanes.hiddenContractors.map((w) => (
                <option key={w.id} value={w.id}>{w.name}</option>
              ))}
            </select>
          </label>
          {saving && <span className="muted">Saving…</span>}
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
              <Link
                key={t.id}
                href={`/tickets/${t.id}`}
                className={`card${drag?.type === 'ticket' && drag.ticket.id === t.id ? ' dragging' : ''}`}
                style={{ display: 'block', color: 'inherit' }}
                draggable={dnd.enabled}
                onDragStart={(e) => startDrag(e, { type: 'ticket', ticket: t }, setDrag)}
                onDragEnd={() => setDrag(null)}
              >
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
          <UnscheduledLane visits={lanes.unscheduled} selected={selected} onSelect={setSelected} dnd={dnd} />
          {lanes.people.map((l) => (
            <TechLane
              key={l.worker.id}
              worker={l.worker}
              truck={truckOf(l.worker.id)}
              visits={l.visits}
              selected={selected}
              onSelect={setSelected}
              dnd={dnd}
            />
          ))}
        </div>
      )}

      {toast && (
        <div className="toast" role="status">
          <span>{toast.text}</span>
          {toast.undo && (
            <button
              onClick={() => {
                const undo = toast.undo!;
                setToast(null);
                void run(undo);
              }}
            >
              Undo
            </button>
          )}
        </div>
      )}
    </>
  );
}

interface Dnd {
  drag: Drag | null;
  setDrag: (d: Drag | null) => void;
  drop: (d: Drag, t: Target) => Promise<void>;
  enabled: boolean;
}

function startDrag(e: DragEvent, d: Drag, setDrag: (d: Drag | null) => void) {
  e.dataTransfer.effectAllowed = 'move';
  // Some browsers only start a drag when data is set.
  e.dataTransfer.setData('text/plain', d.type === 'ticket' ? `ticket:${d.ticket.id}` : `visit:${d.visit.id}`);
  setDrag(d);
}

/** Drop-zone handlers with a highlight while something is held over it. */
function useDropZone(dnd: Dnd, target: Target, accepts: (d: Drag) => boolean) {
  const [over, setOver] = useState(false);
  const ok = !!dnd.drag && dnd.enabled && accepts(dnd.drag);
  return {
    over: over && ok,
    props: {
      onDragOver: (e: DragEvent) => {
        if (!ok) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        if (!over) setOver(true);
      },
      onDragLeave: (e: DragEvent) => {
        // Moving over a card inside the zone is not leaving it.
        if (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) return;
        setOver(false);
      },
      onDrop: (e: DragEvent) => {
        e.preventDefault();
        setOver(false);
        if (ok && dnd.drag) {
          const d = dnd.drag;
          dnd.setDrag(null);
          void dnd.drop(d, target);
        }
      },
    },
  };
}

function UnscheduledLane(props: { visits: DispatchVisit[]; selected: string | null; onSelect: (id: string) => void; dnd: Dnd }) {
  const zone = useDropZone(props.dnd, { unscheduled: true }, (d) => d.type === 'visit' && !!d.visit.scheduledStart);
  return (
    <div className={`lane${zone.over ? ' over' : ''}`} {...zone.props}>
      <h3><span>Not scheduled</span><span className="muted">{props.visits.length}</span></h3>
      {props.visits.length === 0 && <div className="muted small">Nothing waiting.</div>}
      {props.visits.map((v) => (
        <VisitTile key={v.id} v={v} selected={props.selected === v.id} onSelect={props.onSelect} dnd={props.dnd} showWorker />
      ))}
    </div>
  );
}

function TechLane(props: {
  worker: Worker;
  truck?: Vehicle;
  visits: DispatchVisit[];
  selected: string | null;
  onSelect: (id: string) => void;
  dnd: Dnd;
}) {
  const { worker } = props;
  return (
    <div className="lane">
      <h3>
        <span>
          {worker.name} {worker.type === 'CONTRACTOR' && <span className="muted small">WorkMarket</span>}
        </span>
        <span className="muted">{props.visits.length}</span>
      </h3>
      {props.truck && <TruckLine truck={props.truck} />}
      {HOURS.map((h) => (
        <Slot
          key={h}
          hour={h}
          workerId={worker.id}
          visits={props.visits.filter((v) => v.scheduledStart && slotOf(v.scheduledStart) === h)}
          selected={props.selected}
          onSelect={props.onSelect}
          dnd={props.dnd}
        />
      ))}
    </div>
  );
}

function Slot(props: { hour: number; workerId: string; visits: DispatchVisit[]; selected: string | null; onSelect: (id: string) => void; dnd: Dnd }) {
  const zone = useDropZone(props.dnd, { workerId: props.workerId, hour: props.hour }, (d) => d.type === 'ticket' || movable(d.visit));
  return (
    <div className={`slot${zone.over ? ' over' : ''}`} data-hour={props.hour} {...zone.props}>
      <span className="hour">{hourLabel(props.hour)}</span>
      {props.visits.map((v) => (
        <VisitTile key={v.id} v={v} selected={props.selected === v.id} onSelect={props.onSelect} dnd={props.dnd} />
      ))}
    </div>
  );
}

function VisitTile({ v, selected, onSelect, dnd, showWorker }: { v: DispatchVisit; selected: boolean; onSelect: (id: string) => void; dnd: Dnd; showWorker?: boolean }) {
  const st = visitState(v);
  const flagged = v.segments.some((s) => s.outsideGeofence);
  const canDrag = dnd.enabled && movable(v);
  return (
    <button
      className={`card${dnd.drag?.type === 'visit' && dnd.drag.visit.id === v.id ? ' dragging' : ''}`}
      onClick={() => onSelect(v.id)}
      draggable={canDrag}
      onDragStart={(e) => startDrag(e, { type: 'visit', visit: v }, dnd.setDrag)}
      onDragEnd={() => dnd.setDrag(null)}
      title={canDrag ? 'Drag to another tech or hour' : undefined}
      style={{ display: 'block', width: '100%', textAlign: 'left', outline: selected ? '2px solid var(--accent)' : undefined }}
    >
      <div className="row spread small">
        <span className="muted">{showWorker || !v.scheduledStart ? v.worker.name : fmtTime(v.scheduledStart)}</span>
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
}

/** The same move without dragging, for touch screens and keyboards. */
function MoveForm({ visit, workers, onMove }: { visit: DispatchVisit; workers: Worker[]; onMove: (workerId: string, start: Date | null) => Promise<void> }) {
  const [workerId, setWorkerId] = useState(visit.workerId);
  const [start, setStart] = useState(visit.scheduledStart ? toLocalInput(new Date(visit.scheduledStart)) : '');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void onMove(workerId, start ? new Date(fromLocalInput(start)) : null);
  };
  return (
    <form className="row" style={{ alignItems: 'flex-end', margin: '8px 0' }} onSubmit={submit}>
      <label>
        Tech
        <select value={workerId} onChange={(e) => setWorkerId(e.target.value)}>
          {!workers.some((w) => w.id === visit.workerId) && <option value={visit.workerId}>{visit.worker.name}</option>}
          {workers.map((w) => (
            <option key={w.id} value={w.id}>{w.name}</option>
          ))}
        </select>
      </label>
      <label>
        When (blank for not scheduled)
        <input type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} />
      </label>
      <button type="submit">Move visit</button>
    </form>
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
