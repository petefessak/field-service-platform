'use client';

import Link from 'next/link';
import { useState } from 'react';
import { ApiError, useAuth } from '@/lib/auth';
import { ago, fmtMinutes, minutesBetween } from '@/lib/format';
import { useLoad } from '@/lib/useLoad';

interface Ranked {
  worker: { id: string; name: string };
  vehicle: { id: string; name: string; lat: number; lng: number; speed: number | null; reportedAt: string };
  miles: number;
  etaMinutes: number;
  stale: boolean;
  status: 'AVAILABLE' | 'DRIVING_TO_JOB' | 'ON_SITE';
  currentJob: { ticketId: string; number: number; title: string; since: string } | null;
  upcoming: number;
  assignedHere: boolean;
}
interface Result {
  site: { name: string; lat: number; lng: number };
  techs: Ranked[];
}

const directions = (from: { lat: number; lng: number }, to: { lat: number; lng: number }) =>
  `https://www.google.com/maps/dir/?api=1&origin=${from.lat},${from.lng}&destination=${to.lat},${to.lng}&travelmode=driving`;

/**
 * Which techs are closest to this call, by their truck's last OneStep GPS position.
 * Drive times are estimates from straight-line distance; "Directions" opens the real route.
 */
export function NearestTechs({ ticketId, onAssigned }: { ticketId: string; onAssigned: () => void }) {
  const { api } = useAuth();
  const [tick, setTick] = useState(0);
  const r = useLoad(
    () =>
      api<Result>(`/tickets/${ticketId}/nearest-techs`).catch((e: ApiError) => {
        if (e.status === 409) return { error: e.message } as const;
        throw e;
      }),
    [api, ticketId, tick],
  );
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const sendNow = async (t: Ranked) => {
    setBusy(t.worker.id);
    setError(null);
    try {
      await api(`/tickets/${ticketId}/visits`, { method: 'POST', body: { workerId: t.worker.id, scheduledStart: new Date().toISOString() } });
      onAssigned();
      setTick((x) => x + 1);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const data = r.data;
  return (
    <div className="panel">
      <div className="row spread">
        <h2>Nearest techs</h2>
        <button className="link-btn" onClick={() => setTick((x) => x + 1)}>Refresh</button>
      </div>
      {r.error && <div className="alert error">{r.error}</div>}
      {error && <div className="alert error">{error}</div>}
      {data && 'error' in data && <p className="muted">{data.error} Add it on the <Link href="/accounts">account's</Link> site to see nearby techs.</p>}
      {data && 'techs' in data && data.techs.length === 0 && (
        <p className="muted">No truck positions yet. Assign trucks to techs on the <Link href="/trucks">Trucks</Link> page.</p>
      )}
      {data && 'techs' in data && data.techs.length > 0 && (
        <table>
          <thead>
            <tr><th>Tech</th><th>Distance</th><th>Now</th><th>Next 8 h</th><th>Truck report</th><th></th></tr>
          </thead>
          <tbody>
            {data.techs.map((t, i) => (
              <tr key={t.worker.id} className={t.stale ? 'muted' : ''}>
                <td>
                  <strong>{t.worker.name}</strong>
                  {i === 0 && !t.stale && t.status === 'AVAILABLE' && <> <span className="badge COMPLETED">Best fit</span></>}
                  <div className="muted small">{t.vehicle.name}</div>
                </td>
                <td>
                  {t.miles} mi
                  <div className="muted small">about {fmtMinutes(t.etaMinutes)} (estimate)</div>
                </td>
                <td>
                  {t.status === 'AVAILABLE' && <span className="badge COMPLETED">Available</span>}
                  {t.currentJob && (
                    <>
                      <span className="badge IN_PROGRESS">{t.status === 'ON_SITE' ? 'On site' : 'Driving to job'} {fmtMinutes(minutesBetween(t.currentJob.since, null))}</span>
                      <div className="small"><Link href={`/tickets/${t.currentJob.ticketId}`}>#{t.currentJob.number} {t.currentJob.title}</Link></div>
                    </>
                  )}
                </td>
                <td>{t.upcoming ? `${t.upcoming} job${t.upcoming > 1 ? 's' : ''}` : <span className="muted">Free</span>}</td>
                <td className={t.stale ? '' : 'muted'}>{t.stale ? <span className="badge flag">Last seen {ago(t.vehicle.reportedAt)}</span> : ago(t.vehicle.reportedAt)}</td>
                <td>
                  <div className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
                    <a href={directions(t.vehicle, data.site)} target="_blank" rel="noreferrer">Directions</a>
                    {t.assignedHere ? (
                      <span className="muted small">Assigned</span>
                    ) : (
                      <button disabled={busy !== null} onClick={() => void sendNow(t)}>{busy === t.worker.id ? 'Sending…' : 'Send now'}</button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
