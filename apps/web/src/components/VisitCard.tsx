'use client';

import { useState } from 'react';
import { canDispatch, useAuth } from '@/lib/auth';
import { fmtDateTime, fmtMinutes, fmtTime, fromLocalInput, minutesBetween, OUTCOME_LABEL, toLocalInput } from '@/lib/format';
import type { Segment, Visit, VisitOutcome } from '@/lib/types';

const KIND_LABEL = { TRAVEL: 'Travel', ONSITE: 'On site' } as const;

interface SegmentResponse {
  warnings: string[];
}

/**
 * One visit (site trip) with its travel and on-site times, and the buttons to check in and out.
 * Office staff use it to check WorkMarket contractors in and out while they are on the phone:
 * the time field defaults to now and can be set to when it actually happened.
 */
export function VisitCard({ visit, onChanged }: { visit: Visit; onChanged: () => void }) {
  const { api, me } = useAuth();
  const own = !!me?.workerId && me.workerId === visit.workerId;
  const mayAct = own || canDispatch(me);
  const channel = own ? 'MOBILE_APP' : 'OFFICE';

  const open = visit.segments.find((s) => !s.endedAt) ?? null;
  const closed = !!visit.closedAt;
  const [at, setAt] = useState(() => toLocalInput(new Date()));
  const [outcome, setOutcome] = useState<VisitOutcome>('COMPLETED');
  const [resolution, setResolution] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);

  const call = async (steps: { path: 'check-in' | 'check-out'; body: Record<string, unknown> }[]) => {
    setBusy(true);
    setError(null);
    const collected: string[] = [];
    try {
      for (const s of steps) {
        const r = await api<SegmentResponse>(`/visits/${visit.id}/${s.path}`, {
          method: 'POST',
          // A fresh request ID per click: a double click or a retry is not recorded twice.
          body: { ...s.body, at: fromLocalInput(at), channel, clientRequestId: crypto.randomUUID() },
        });
        collected.push(...r.warnings);
      }
      setWarnings(collected);
      setResolution('');
      onChanged();
    } catch (e) {
      setError((e as Error).message);
      setWarnings(collected);
      onChanged();
    } finally {
      setBusy(false);
      setAt(toLocalInput(new Date()));
    }
  };

  return (
    <div className="card">
      <div className="row spread">
        <div>
          <span className="title">{visit.worker.name}</span>{' '}
          <span className="muted small">{visit.worker.type === 'CONTRACTOR' ? 'WorkMarket contractor' : 'Employee'}</span>
        </div>
        <div className="small muted">
          {visit.scheduledStart ? `Scheduled ${fmtDateTime(visit.scheduledStart)}` : 'Not scheduled'}
          {closed && visit.outcome && <> · <strong>{OUTCOME_LABEL[visit.outcome]}</strong></>}
        </div>
      </div>

      {visit.segments.length > 0 && (
        <ul className="timeline">
          {visit.segments.map((s: Segment) => (
            <li key={s.id}>
              <span className="badge">{KIND_LABEL[s.kind]}</span>
              <span>
                {fmtDateTime(s.startedAt)} to {s.endedAt ? fmtTime(s.endedAt) : <strong>now</strong>}
              </span>
              <span className="muted">{fmtMinutes(minutesBetween(s.startedAt, s.endedAt))}</span>
              {s.enteredVia === 'OFFICE' && <span className="badge">entered by office</span>}
              {s.startLocationSource === 'VEHICLE' && !s.outsideGeofence && (
                <span className="badge">truck GPS at site{s.startDistanceMeters != null ? ` (${s.startDistanceMeters} m)` : ''}</span>
              )}
              {s.outsideGeofence && (
                <span className="badge flag">
                  {s.startDistanceMeters != null ? `${s.startDistanceMeters} m from site${s.startLocationSource === 'VEHICLE' ? ' by truck GPS' : ''}` : 'no location'}: review
                </span>
              )}
            </li>
          ))}
        </ul>
      )}

      {error && <div className="alert error" style={{ marginTop: 8 }}>{error}</div>}
      {warnings.map((w) => (
        <div key={w} className="alert warn" style={{ marginTop: 8 }}>{w}</div>
      ))}

      {mayAct && !closed && (
        <div className="row" style={{ marginTop: 10, alignItems: 'flex-end' }}>
          <label>
            {channel === 'OFFICE' ? 'Actual time' : 'Time'}
            <input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} />
          </label>

          {!open && (
            <>
              <button disabled={busy} onClick={() => void call([{ path: 'check-in', body: { kind: 'TRAVEL' } }])}>
                Start travel
              </button>
              <button className="primary" disabled={busy} onClick={() => void call([{ path: 'check-in', body: { kind: 'ONSITE' } }])}>
                Arrived on site
              </button>
            </>
          )}

          {open?.kind === 'TRAVEL' && (
            <>
              <button
                className="primary"
                disabled={busy}
                onClick={() =>
                  void call([
                    { path: 'check-out', body: { kind: 'TRAVEL' } },
                    { path: 'check-in', body: { kind: 'ONSITE' } },
                  ])
                }
              >
                Arrived on site
              </button>
              <button disabled={busy} onClick={() => void call([{ path: 'check-out', body: { kind: 'TRAVEL' } }])}>
                End travel only
              </button>
            </>
          )}

          {open?.kind === 'ONSITE' && (
            <>
              <label>
                How did it end?
                <select value={outcome} onChange={(e) => setOutcome(e.target.value as VisitOutcome)}>
                  {Object.entries(OUTCOME_LABEL).map(([k, v]) => (
                    <option key={k} value={k}>{v}</option>
                  ))}
                </select>
              </label>
              <label style={{ flex: 1, minWidth: 220 }}>
                Work done
                <input value={resolution} onChange={(e) => setResolution(e.target.value)} placeholder="Short summary" />
              </label>
              <button
                className="primary"
                disabled={busy}
                onClick={() => void call([{ path: 'check-out', body: { kind: 'ONSITE', outcome, resolution: resolution || undefined } }])}
              >
                Check out
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
