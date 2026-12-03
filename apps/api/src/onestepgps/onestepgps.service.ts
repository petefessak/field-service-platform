import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../common/prisma.service';
import { Candidate, rankTechs, Ranked } from './nearest';
import { fetchDevices, OneStepConfig, oneStepConfigFromEnv, OneStepDevice } from './onestepgps.client';

export interface SyncResult {
  vehicles: number;
  newPoints: number;
  at: Date;
}

export interface OneStepStatus {
  configured: boolean;
  polling: boolean;
  pollSeconds: number;
  lastSyncAt: Date | null;
  lastResult: SyncResult | null;
  lastError: string | null;
}

/** A truck position close enough in time to a check-in to stand in for the phone's location. */
export interface VehicleFix {
  lat: number;
  lng: number;
  reportedAt: Date;
  vehicleName: string;
}

@Injectable()
export class OneStepGpsService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('OneStepGPS');
  private timer: NodeJS.Timeout | null = null;
  private running: Promise<SyncResult> | null = null;
  private lastResult: SyncResult | null = null;
  private lastError: string | null = null;
  /** Replaced in tests. */
  fetchImpl: typeof fetch = (...a) => fetch(...a);

  constructor(private readonly prisma: PrismaService) {}

  get config(): OneStepConfig | null {
    return oneStepConfigFromEnv();
  }
  get pollSeconds(): number {
    return Math.max(30, Number(process.env.ONESTEPGPS_POLL_SECONDS ?? 120) || 120);
  }

  onModuleInit() {
    // One API instance polls. Set ONESTEPGPS_POLL=false on any extra instances.
    if (!this.config || process.env.ONESTEPGPS_POLL === 'false' || process.env.NODE_ENV === 'test') return;
    this.timer = setInterval(() => void this.sync().catch(() => undefined), this.pollSeconds * 1000);
    this.timer.unref();
    void this.sync().catch(() => undefined);
    this.log.log(`Polling every ${this.pollSeconds}s`);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  status(): OneStepStatus {
    return {
      configured: !!this.config,
      polling: !!this.timer,
      pollSeconds: this.pollSeconds,
      lastSyncAt: this.lastResult?.at ?? null,
      lastResult: this.lastResult,
      lastError: this.lastError,
    };
  }

  /** Pulls every truck's latest position. Overlapping calls share one run. */
  sync(): Promise<SyncResult> {
    if (!this.running) {
      this.running = this.runSync().finally(() => {
        this.running = null;
      });
    }
    return this.running;
  }

  private async runSync(): Promise<SyncResult> {
    const cfg = this.config;
    if (!cfg) throw new Error('OneStep GPS is not set up: ONESTEPGPS_API_KEY is empty.');
    try {
      const devices = await fetchDevices(cfg, this.fetchImpl);
      const result = await this.store(devices, new Date());
      this.lastResult = result;
      this.lastError = null;
      return result;
    } catch (e) {
      this.lastError = (e as Error).message;
      this.log.warn(`Sync failed: ${this.lastError}`);
      throw e;
    }
  }

  async store(devices: OneStepDevice[], now: Date): Promise<SyncResult> {
    let newPoints = 0;
    for (const d of devices) {
      const p = d.point;
      const vehicle = await this.prisma.vehicle.upsert({
        where: { externalId: d.externalId },
        create: {
          externalId: d.externalId,
          name: d.name,
          active: d.active,
          lastLatitude: p?.lat,
          lastLongitude: p?.lng,
          lastSpeed: p?.speed,
          lastHeading: p?.heading,
          lastReportedAt: p?.reportedAt,
          lastSyncedAt: now,
        },
        update: {
          name: d.name,
          active: d.active,
          lastSyncedAt: now,
          ...(p ? { lastLatitude: p.lat, lastLongitude: p.lng, lastSpeed: p.speed, lastHeading: p.heading, lastReportedAt: p.reportedAt } : {}),
        },
      });
      if (p) {
        const r = await this.prisma.vehiclePoint.createMany({
          data: [{ vehicleId: vehicle.id, reportedAt: p.reportedAt, latitude: p.lat, longitude: p.lng, speed: p.speed }],
          skipDuplicates: true,
        });
        newPoints += r.count;
      }
    }
    const keepDays = Math.max(7, Number(process.env.ONESTEPGPS_KEEP_DAYS ?? 90) || 90);
    await this.prisma.vehiclePoint.deleteMany({ where: { reportedAt: { lt: new Date(now.getTime() - keepDays * 86_400_000) } } });
    return { vehicles: devices.length, newPoints, at: now };
  }

  /**
   * The worker's truck position nearest to `at`, if one was reported within the window
   * (default 5 minutes either side). Used when office staff check a tech in by phone.
   */
  async vehicleFixAt(workerId: string, at: Date, windowMinutes = Number(process.env.ONESTEPGPS_MATCH_MINUTES ?? 5) || 5): Promise<VehicleFix | null> {
    const vehicle = await this.prisma.vehicle.findUnique({ where: { workerId } });
    if (!vehicle) return null;
    const w = windowMinutes * 60_000;
    const [before, after] = await Promise.all([
      this.prisma.vehiclePoint.findFirst({
        where: { vehicleId: vehicle.id, reportedAt: { lte: at, gte: new Date(at.getTime() - w) } },
        orderBy: { reportedAt: 'desc' },
      }),
      this.prisma.vehiclePoint.findFirst({
        where: { vehicleId: vehicle.id, reportedAt: { gt: at, lte: new Date(at.getTime() + w) } },
        orderBy: { reportedAt: 'asc' },
      }),
    ]);
    const best = [before, after]
      .filter((p): p is NonNullable<typeof p> => !!p)
      .sort((a, b) => Math.abs(a.reportedAt.getTime() - at.getTime()) - Math.abs(b.reportedAt.getTime() - at.getTime()))[0];
    return best ? { lat: best.latitude, lng: best.longitude, reportedAt: best.reportedAt, vehicleName: vehicle.name } : null;
  }

  /**
   * Techs whose truck has a known position, ranked for sending to this ticket's site.
   * Returns null when the ticket's site has no map point.
   */
  async nearestTechs(ticketId: string, now = new Date()): Promise<{ site: { name: string; lat: number; lng: number }; techs: Ranked[] } | null> {
    const ticket = await this.prisma.ticket.findUniqueOrThrow({
      where: { id: ticketId },
      include: { site: true, visits: { where: { closedAt: null }, select: { workerId: true } } },
    });
    const site = ticket.site;
    if (site?.latitude == null || site.longitude == null) return null;

    const vehicles = await this.prisma.vehicle.findMany({
      where: { active: true, workerId: { not: null }, lastLatitude: { not: null }, lastLongitude: { not: null }, lastReportedAt: { not: null }, worker: { active: true } },
      include: { worker: true },
    });
    const workerIds = vehicles.map((v) => v.workerId!);
    const horizon = new Date(now.getTime() + 8 * 3_600_000);
    const [open, upcoming] = await Promise.all([
      this.prisma.timeSegment.findMany({
        where: { endedAt: null, visit: { workerId: { in: workerIds } } },
        include: { visit: { select: { workerId: true, ticket: { select: { id: true, number: true, title: true } } } } },
      }),
      this.prisma.visit.groupBy({
        by: ['workerId'],
        where: { workerId: { in: workerIds }, closedAt: null, scheduledStart: { gte: now, lt: horizon }, segments: { none: {} } },
        _count: { _all: true },
      }),
    ]);

    const assigned = new Set(ticket.visits.map((v) => v.workerId));
    const candidates: Candidate[] = vehicles.map((v) => {
      const seg = open.find((s) => s.visit.workerId === v.workerId);
      return {
        worker: { id: v.worker!.id, name: v.worker!.name },
        vehicle: { id: v.id, name: v.name, lat: v.lastLatitude!, lng: v.lastLongitude!, speed: v.lastSpeed, reportedAt: v.lastReportedAt! },
        openSegment: seg ? { kind: seg.kind, startedAt: seg.startedAt, ticket: seg.visit.ticket } : null,
        upcoming: upcoming.find((u) => u.workerId === v.workerId)?._count._all ?? 0,
        assignedHere: assigned.has(v.workerId!),
      };
    });
    return { site: { name: site.name, lat: site.latitude, lng: site.longitude }, techs: rankTechs({ lat: site.latitude, lng: site.longitude }, candidates, now) };
  }
}
