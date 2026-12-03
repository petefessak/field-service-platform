'use client';

import { useEffect, useState } from 'react';
import { canDispatch, useAuth } from '@/lib/auth';
import { ago, mapLink, truckState } from '@/lib/format';
import type { GpsStatus, Vehicle, Worker } from '@/lib/types';
import { useLoad } from '@/lib/useLoad';

export default function TrucksPage() {
  const { api, me } = useAuth();
  const [tick, setTick] = useState(0);
  const vehicles = useLoad(() => api<Vehicle[]>('/vehicles'), [api, tick]);
  const status = useLoad(() => api<GpsStatus>('/integrations/onestepgps'), [api, tick]);
  const workers = useLoad(() => api<Worker[]>('/workers?type=EMPLOYEE'), [api]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  useEffect(() => {
    const h = setInterval(() => setTick((t) => t + 1), 60_000);
    return () => clearInterval(h);
  }, []);

  const syncNow = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await api<{ vehicles: number; newPoints: number }>('/integrations/onestepgps/sync', { method: 'POST' });
      setMsg({ kind: 'ok', text: `Updated ${r.vehicles} trucks.` });
      setTick((t) => t + 1);
    } catch (e) {
      setMsg({ kind: 'error', text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const assign = async (v: Vehicle, workerId: string) => {
    try {
      await api(`/vehicles/${v.id}`, { method: 'PATCH', body: { workerId: workerId || null } });
      setTick((t) => t + 1);
    } catch (e) {
      setMsg({ kind: 'error', text: (e as Error).message });
    }
  };

  const s = status.data;
  return (
    <>
      <div className="row spread">
        <h1>Trucks</h1>
        {canDispatch(me) && s?.configured && (
          <button onClick={() => void syncNow()} disabled={busy}>{busy ? 'Updating…' : 'Update now'}</button>
        )}
      </div>
      <p className="muted" style={{ marginTop: 0 }}>
        Truck locations come from OneStep GPS. Assign each truck to the tech who drives it. When the office checks a tech in on site without a phone location, the truck's position at that time is checked against the site's geofence.
      </p>
      {s && !s.configured && (
        <div className="alert warn">OneStep GPS is not connected yet. An administrator adds the OneStep API key to the server settings (ONESTEPGPS_API_KEY).</div>
      )}
      {s?.lastError && <div className="alert error">Last update failed: {s.lastError}</div>}
      {msg && <div className={`alert ${msg.kind}`}>{msg.text}</div>}
      {s?.configured && (
        <div className="muted small" style={{ marginBottom: 12 }}>
          {s.polling ? `Updates every ${Math.round(s.pollSeconds / 60)} min.` : 'Automatic updates are off on this server.'} Last update {ago(s.lastSyncAt)}.
        </div>
      )}
      {vehicles.error && <div className="alert error">{vehicles.error}</div>}
      <div className="panel">
        {vehicles.data && vehicles.data.length ? (
          <table>
            <thead><tr><th>Truck</th><th>Driver</th><th>Now</th><th>Last report</th><th>Location</th></tr></thead>
            <tbody>
              {vehicles.data.map((v) => {
                const st = truckState(v);
                return (
                  <tr key={v.id} className={v.active ? '' : 'muted'}>
                    <td>{v.name}{!v.active && ' (inactive)'}</td>
                    <td>
                      {canDispatch(me) ? (
                        <select value={v.workerId ?? ''} onChange={(e) => void assign(v, e.target.value)}>
                          <option value="">Not assigned</option>
                          {(workers.data ?? []).map((w) => (
                            <option key={w.id} value={w.id}>{w.name}</option>
                          ))}
                        </select>
                      ) : (
                        v.worker?.name ?? <span className="muted">Not assigned</span>
                      )}
                    </td>
                    <td><span className={`badge ${st.cls}`}>{st.label}</span></td>
                    <td className="muted">{ago(v.lastReportedAt)}</td>
                    <td>
                      {v.lastLatitude != null && v.lastLongitude != null ? (
                        <a href={mapLink(v.lastLatitude, v.lastLongitude)} target="_blank" rel="noreferrer">Open map</a>
                      ) : ''}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <span className="muted">{vehicles.loading ? 'Loading…' : s?.configured ? 'No trucks yet. Press Update now.' : 'No trucks yet.'}</span>
        )}
      </div>
    </>
  );
}
