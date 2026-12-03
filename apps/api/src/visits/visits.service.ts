import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, StaffUser, TimeSegment } from '@prisma/client';
import {
  assertCanEndSegment,
  assertCanStartSegment,
  billableHours,
  buildCheckIn,
  buildCheckOut,
  canSendExplicitTime,
  checkGeofence,
  ScMappingError,
  SegmentKind,
  ticketStatusAfterVisit,
} from '@platform/shared';
import { PrismaService } from '../common/prisma.service';
import { OneStepGpsService } from '../onestepgps/onestepgps.service';
import { EndSegmentInput, StartSegmentInput } from './visits.schemas';

type Tx = Prisma.TransactionClient;

export interface SegmentResult {
  segment: TimeSegment;
  warnings: string[];
  replayed?: boolean;
}

const OFFICE_ROLES = new Set(['ADMIN', 'DISPATCHER']);

/** Item codes for the draft charges created at check-out. Configurable per install. */
const itemCodeFor = (kind: SegmentKind) =>
  kind === 'TRAVEL' ? process.env.TRAVEL_ITEM_CODE ?? 'TRAVEL' : process.env.ONSITE_ITEM_CODE ?? 'LABOR';

@Injectable()
export class VisitsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly gps: OneStepGpsService,
  ) {}

  async startSegment(visitId: string, input: StartSegmentInput, staff: StaffUser, now = new Date()): Promise<SegmentResult> {
    if (input.clientRequestId) {
      const prior = await this.prisma.timeSegment.findUnique({ where: { clientRequestId: input.clientRequestId } });
      if (prior) return { segment: prior, warnings: [], replayed: true };
    }

    return this.prisma.$transaction(async (tx) => {
      const visit = await this.lockVisit(tx, visitId);
      this.assertMayEnter(staff, input.channel, visit.workerId);
      if (visit.ticket.status === 'COMPLETED' || visit.ticket.status === 'CANCELLED') {
        throw new ConflictException('This ticket is closed; reopen it before checking in.');
      }
      const at = input.at ?? now;
      assertCanStartSegment(visit.segments, visit.closedAt !== null, at, now);

      const warnings: string[] = [];
      const position = toPosition(input.latitude, input.longitude);
      let startDistanceMeters: number | null = null;
      let outsideGeofence = false;
      let checkedAt: { lat: number; lng: number } | null = position;
      let locationSource: 'PHONE' | 'VEHICLE' | null = position ? 'PHONE' : null;
      let truckNote = '';
      if (input.kind === 'ONSITE') {
        const site = visit.ticket.site;
        // No phone location (office entry, or location turned off): use the tech's truck GPS at that time.
        if (!position && site?.geofenceEnabled) {
          const fix = await this.gps.vehicleFixAt(visit.workerId, at);
          if (fix) {
            checkedAt = { lat: fix.lat, lng: fix.lng };
            locationSource = 'VEHICLE';
            truckNote = ` (truck ${fix.vehicleName} GPS)`;
          }
        }
        const fence = checkGeofence(
          {
            enabled: site?.geofenceEnabled ?? false,
            center: site?.latitude != null && site?.longitude != null ? { lat: site.latitude, lng: site.longitude } : null,
            radiusMeters: site?.geofenceRadiusMeters ?? 200,
          },
          checkedAt,
        );
        if (fence.checked) {
          startDistanceMeters = fence.distanceMeters;
          outsideGeofence = !fence.inside;
          if (outsideGeofence) warnings.push(`Checked in ${fence.distanceMeters} m from the site${truckNote}; flagged for office review.`);
        } else if (fence.reason === 'no-device-location' && site?.geofenceEnabled) {
          warnings.push('Geofencing is on for this site but there was no phone or truck location for that time; flagged for office review.');
          outsideGeofence = true;
        }
      }

      const segment = await tx.timeSegment.create({
        data: {
          visitId,
          kind: input.kind,
          startedAt: at,
          startLatitude: checkedAt?.lat,
          startLongitude: checkedAt?.lng,
          startLocationSource: locationSource,
          startDistanceMeters,
          outsideGeofence,
          enteredVia: input.channel,
          enteredById: input.channel === 'OFFICE' ? staff.id : null,
          clientRequestId: input.clientRequestId,
        },
      });

      if (visit.ticket.status !== 'IN_PROGRESS') {
        await tx.ticket.update({ where: { id: visit.ticketId }, data: { status: 'IN_PROGRESS' } });
      }

      warnings.push(...(await this.queueServiceChannel(tx, visit, segment, 'start', input.channel, at, position)));
      await audit(tx, staff.id, 'segment.start', segment.id, { visitId, kind: input.kind, channel: input.channel });
      return { segment, warnings };
    });
  }

  async endSegment(visitId: string, input: EndSegmentInput, staff: StaffUser, now = new Date()): Promise<SegmentResult> {
    if (input.clientRequestId) {
      const prior = await this.prisma.timeSegment.findUnique({ where: { endClientRequestId: input.clientRequestId } });
      if (prior) return { segment: prior, warnings: [], replayed: true };
    }

    return this.prisma.$transaction(async (tx) => {
      const visit = await this.lockVisit(tx, visitId);
      this.assertMayEnter(staff, input.channel, visit.workerId);
      const at = input.at ?? now;
      const open = assertCanEndSegment(visit.segments, input.kind, at, input.outcome, now) as TimeSegment;
      const position = toPosition(input.latitude, input.longitude);

      const segment = await tx.timeSegment.update({
        where: { id: open.id },
        data: {
          endedAt: at,
          endLatitude: position?.lat,
          endLongitude: position?.lng,
          endClientRequestId: input.clientRequestId,
        },
      });

      const warnings: string[] = [];
      warnings.push(...(await this.createDraftCharge(tx, visit, segment)));

      if (input.kind === 'ONSITE' && input.outcome) {
        await tx.visit.update({
          where: { id: visitId },
          data: { outcome: input.outcome, closedAt: at, signatureName: input.signatureName },
        });
        const status = ticketStatusAfterVisit(input.outcome);
        await tx.ticket.update({
          where: { id: visit.ticketId },
          data: {
            status,
            completedAt: status === 'COMPLETED' ? at : null,
            ...(input.resolution ? { resolution: input.resolution } : {}),
          },
        });
      }

      warnings.push(
        ...(await this.queueServiceChannel(tx, visit, segment, 'end', input.channel, at, position, {
          outcome: input.outcome,
          resolution: input.resolution,
        })),
      );
      await audit(tx, staff.id, 'segment.end', segment.id, { visitId, kind: input.kind, outcome: input.outcome });
      return { segment, warnings };
    });
  }

  private async lockVisit(tx: Tx, visitId: string) {
    // Row lock so two check-ins sent at the same moment cannot both pass the "one open segment" rule.
    const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Visit" WHERE id = ${visitId} FOR UPDATE`;
    if (!locked.length) throw new NotFoundException('Visit not found.');
    return tx.visit.findUniqueOrThrow({
      where: { id: visitId },
      include: {
        segments: true,
        worker: true,
        ticket: { include: { site: true, account: true, contract: true } },
      },
    });
  }

  /** Techs enter their own time; office staff (dispatchers, admins) may enter anyone's. */
  private assertMayEnter(staff: StaffUser, channel: 'MOBILE_APP' | 'OFFICE', workerId: string) {
    if (channel === 'OFFICE') {
      if (!OFFICE_ROLES.has(staff.role)) throw new ForbiddenException('Only office staff can enter time for others.');
      return;
    }
    if (staff.role !== 'ADMIN' && staff.workerId !== workerId) {
      throw new ForbiddenException('You can only check in to your own visits.');
    }
  }

  private async createDraftCharge(tx: Tx, visit: Awaited<ReturnType<VisitsService['lockVisit']>>, segment: TimeSegment) {
    const code = itemCodeFor(segment.kind);
    const item = await tx.item.findUnique({ where: { code } });
    if (!item || item.suspended) {
      return [`No active "${code}" item in the price list, so no draft charge was created. Add it in Items.`];
    }
    const hours = billableHours(segment.startedAt, segment.endedAt!);
    await tx.charge.create({
      data: {
        accountId: visit.ticket.accountId,
        ticketId: visit.ticketId,
        contractId: visit.ticket.contractId,
        itemId: item.id,
        workerId: visit.workerId,
        timeSegmentId: segment.id,
        date: companyDate(segment.startedAt),
        description: `${segment.kind === 'TRAVEL' ? 'Travel' : 'On-site labor'}: ${visit.worker.name}`,
        quantity: hours,
        unitPrice: item.unitPrice,
        billable: visit.ticket.contract?.billable ?? true,
      },
    });
    return [];
  }

  /**
   * Queues the ServiceChannel check-in/out for the integration hub to send. The call itself is made
   * by the hub worker (phase 3), so a ServiceChannel outage never blocks a tech in the field.
   */
  private async queueServiceChannel(
    tx: Tx,
    visit: Awaited<ReturnType<VisitsService['lockVisit']>>,
    segment: TimeSegment,
    phase: 'start' | 'end',
    channel: 'MOBILE_APP' | 'OFFICE',
    at: Date,
    position: { lat: number; lng: number } | null,
    extra: { outcome?: EndSegmentInput['outcome']; resolution?: string } = {},
  ): Promise<string[]> {
    const workOrderId = visit.ticket.serviceChannelWorkOrderId;
    const permission = visit.ticket.account.serviceChannelPermission;
    if (!workOrderId) return [];

    const base = {
      system: 'SERVICECHANNEL' as const,
      direction: 'OUTBOUND' as const,
      eventType: phase === 'start' ? 'universalCheckIn' : 'universalCheckOut',
      dedupeKey: `sc:${segment.id}:${phase}`,
      ticketId: visit.ticketId,
    };
    const fail = async (reason: string) => {
      await tx.integrationEvent.create({
        data: { ...base, payload: { workOrderId }, status: 'FAILED', lastError: reason },
      });
      return [`Not sent to ServiceChannel: ${reason}`];
    };

    if (!permission) return fail('the client has no ServiceChannel check-in permission set on its account.');
    if (channel === 'OFFICE' && !canSendExplicitTime(permission)) {
      return fail('this client only accepts GPS check-ins, so office-entered times must be entered in ServiceChannel by hand.');
    }
    try {
      const common = {
        kind: segment.kind,
        at,
        permission,
        scUserId: visit.worker.serviceChannelUserId ?? undefined,
        position,
      };
      const body = phase === 'start' ? buildCheckIn(common) : buildCheckOut({ ...common, ...extra });
      await tx.integrationEvent.create({
        data: { ...base, payload: { workOrderId, body } as unknown as Prisma.InputJsonValue },
      });
      return [];
    } catch (e) {
      if (e instanceof ScMappingError) return fail(e.message);
      throw e;
    }
  }
}

/** Calendar date in the company's time zone, so an evening visit is not billed on the next UTC day. */
export function companyDate(d: Date, timeZone = process.env.COMPANY_TIMEZONE ?? 'America/New_York'): Date {
  const ymd = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  return new Date(`${ymd}T00:00:00Z`);
}

function toPosition(lat?: number, lng?: number) {
  return lat !== undefined && lng !== undefined ? { lat, lng } : null;
}

async function audit(tx: Tx, actorId: string, action: string, entityId: string, data: Record<string, unknown>) {
  await tx.auditLog.create({ data: { actorId, action, entity: 'TimeSegment', entityId, data: data as Prisma.InputJsonValue } });
}
