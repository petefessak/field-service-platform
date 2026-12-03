import { distanceMeters } from '@platform/shared';

/** Straight-line distance times a road factor, at an average city speed. A rough guide, not a route. */
export function estimateDriveMinutes(meters: number, avgMph = Number(process.env.ROUTING_AVG_MPH ?? 30) || 30, roadFactor = 1.35): number {
  const metersPerMinute = (avgMph * 1609.344) / 60;
  return Math.max(1, Math.round((meters * roadFactor) / metersPerMinute));
}

export type TechStatus = 'AVAILABLE' | 'DRIVING_TO_JOB' | 'ON_SITE';

export interface Candidate {
  worker: { id: string; name: string };
  vehicle: { id: string; name: string; lat: number; lng: number; speed: number | null; reportedAt: Date };
  openSegment: { kind: 'TRAVEL' | 'ONSITE'; startedAt: Date; ticket: { id: string; number: number; title: string } } | null;
  upcoming: number;
  assignedHere: boolean;
}

export interface Ranked {
  worker: Candidate['worker'];
  vehicle: Omit<Candidate['vehicle'], 'reportedAt'> & { reportedAt: string };
  distanceMeters: number;
  miles: number;
  etaMinutes: number;
  stale: boolean;
  status: TechStatus;
  currentJob: { ticketId: string; number: number; title: string; since: string } | null;
  upcoming: number;
  assignedHere: boolean;
}

/**
 * Orders techs for a new call: fresh truck positions first, then available techs, then by distance.
 * A truck that has not reported in `staleMinutes` is listed last, since its position may be old.
 */
export function rankTechs(site: { lat: number; lng: number }, candidates: Candidate[], now: Date, staleMinutes = 30): Ranked[] {
  const rank = { AVAILABLE: 0, DRIVING_TO_JOB: 1, ON_SITE: 2 } as const;
  return candidates
    .map((c): Ranked => {
      const d = Math.round(distanceMeters({ lat: c.vehicle.lat, lng: c.vehicle.lng }, site));
      const status: TechStatus = !c.openSegment ? 'AVAILABLE' : c.openSegment.kind === 'ONSITE' ? 'ON_SITE' : 'DRIVING_TO_JOB';
      return {
        worker: c.worker,
        vehicle: { ...c.vehicle, reportedAt: c.vehicle.reportedAt.toISOString() },
        distanceMeters: d,
        miles: Math.round((d / 1609.344) * 10) / 10,
        etaMinutes: estimateDriveMinutes(d),
        stale: now.getTime() - c.vehicle.reportedAt.getTime() > staleMinutes * 60_000,
        status,
        currentJob: c.openSegment
          ? { ticketId: c.openSegment.ticket.id, number: c.openSegment.ticket.number, title: c.openSegment.ticket.title, since: c.openSegment.startedAt.toISOString() }
          : null,
        upcoming: c.upcoming,
        assignedHere: c.assignedHere,
      };
    })
    .sort((a, b) => Number(a.stale) - Number(b.stale) || rank[a.status] - rank[b.status] || a.distanceMeters - b.distanceMeters);
}
