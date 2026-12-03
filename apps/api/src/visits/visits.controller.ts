import {
  Body,
  ConflictException,
  Controller,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import { StaffUser } from '@prisma/client';
import { CurrentStaff, Roles, StaffAuthGuard } from '../common/auth';
import { PrismaService } from '../common/prisma.service';
import { ZodPipe } from '../common/zod.pipe';
import {
  CreateVisitInput,
  MoveVisitInput,
  moveVisitSchema,
  createVisitSchema,
  EndSegmentInput,
  endSegmentSchema,
  StartSegmentInput,
  startSegmentSchema,
} from './visits.schemas';
import { VisitsService } from './visits.service';

const dispatchQuery = z
  .object({
    from: z.coerce.date(),
    to: z.coerce.date(),
    workerId: z.string().uuid().optional(),
  })
  .refine((q) => q.to > q.from && q.to.getTime() - q.from.getTime() <= 31 * 864e5, {
    message: 'Range must be positive and at most 31 days.',
  });
type DispatchQuery = z.infer<typeof dispatchQuery>;

@Controller()
@UseGuards(StaffAuthGuard)
export class VisitsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly visits: VisitsService,
  ) {}

  /** Dispatch: schedule a visit (site trip) on a ticket for a tech or contractor. */
  @Post('tickets/:ticketId/visits')
  @Roles('DISPATCHER')
  async create(@Param('ticketId', ParseUUIDPipe) ticketId: string, @Body(new ZodPipe(createVisitSchema)) body: CreateVisitInput) {
    const ticket = await this.prisma.ticket.findUnique({ where: { id: ticketId } });
    if (!ticket) throw new NotFoundException('Ticket not found.');
    if (ticket.status === 'COMPLETED' || ticket.status === 'CANCELLED') {
      throw new ConflictException('This ticket is closed; reopen it before scheduling a visit.');
    }
    const visit = await this.prisma.visit.create({ data: { ...body, ticketId } });
    if (ticket.status === 'NEW') {
      await this.prisma.ticket.update({ where: { id: ticketId }, data: { status: 'SCHEDULED' } });
    }
    return visit;
  }

  /**
   * Dispatch board: visits scheduled in a time range, plus any visit with a segment still open
   * (someone on the road or on site right now), whatever day it was scheduled for.
   */
  @Get('visits')
  list(@Query(new ZodPipe(dispatchQuery)) q: DispatchQuery) {
    return this.prisma.visit.findMany({
      where: {
        workerId: q.workerId,
        OR: [
          { scheduledStart: { gte: q.from, lt: q.to } },
          { segments: { some: { endedAt: null } } },
          { scheduledStart: null, closedAt: null },
        ],
      },
      orderBy: [{ scheduledStart: 'asc' }, { createdAt: 'asc' }],
      include: {
        worker: true,
        segments: { orderBy: { startedAt: 'asc' } },
        ticket: {
          select: {
            id: true,
            number: true,
            title: true,
            status: true,
            priority: true,
            serviceChannelWorkOrderId: true,
            account: { select: { id: true, name: true } },
            site: { select: { id: true, name: true, city: true } },
          },
        },
      },
    });
  }

  /**
   * Dispatch board drag and drop: move a visit to another tech or time, or unschedule it.
   * Only before anyone has checked in: once time is recorded, the visit belongs to that worker.
   */
  @Patch('visits/:id')
  @Roles('DISPATCHER')
  async move(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(moveVisitSchema)) body: MoveVisitInput, @CurrentStaff() staff: StaffUser) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Visit" WHERE id = ${id} FOR UPDATE`;
      const visit = await tx.visit.findUnique({ where: { id }, include: { _count: { select: { segments: true } } } });
      if (!visit) throw new NotFoundException('Visit not found.');
      if (visit.closedAt) throw new ConflictException({ code: 'VISIT_CLOSED', message: 'This visit is finished and can no longer be moved.' });
      if (visit._count.segments > 0) {
        throw new ConflictException({ code: 'VISIT_STARTED', message: 'Someone already checked in on this visit, so it can no longer be moved. Schedule a new visit instead.' });
      }
      // Keep the planned length when only the start moves.
      let scheduledEnd = body.scheduledEnd;
      if (scheduledEnd === undefined && body.scheduledStart !== undefined && visit.scheduledStart && visit.scheduledEnd) {
        scheduledEnd = body.scheduledStart ? new Date(body.scheduledStart.getTime() + (visit.scheduledEnd.getTime() - visit.scheduledStart.getTime())) : null;
      }
      const updated = await tx.visit.update({
        where: { id },
        data: { workerId: body.workerId, scheduledStart: body.scheduledStart, scheduledEnd },
        include: { worker: true },
      });
      await tx.auditLog.create({
        data: {
          actorId: staff.id,
          action: 'visit.move',
          entity: 'Visit',
          entityId: id,
          data: {
            from: { workerId: visit.workerId, scheduledStart: visit.scheduledStart?.toISOString() ?? null },
            to: { workerId: updated.workerId, scheduledStart: updated.scheduledStart?.toISOString() ?? null },
          },
        },
      });
      return updated;
    });
  }

  @Get('visits/:id')
  async get(@Param('id', ParseUUIDPipe) id: string) {
    const visit = await this.prisma.visit.findUnique({
      where: { id },
      include: { segments: { orderBy: { startedAt: 'asc' } }, worker: true, ticket: { include: { site: true } } },
    });
    if (!visit) throw new NotFoundException('Visit not found.');
    return visit;
  }

  @Post('visits/:id/check-in')
  checkIn(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(startSegmentSchema)) body: StartSegmentInput,
    @CurrentStaff() staff: StaffUser,
  ) {
    return this.visits.startSegment(id, body, staff);
  }

  @Post('visits/:id/check-out')
  checkOut(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(endSegmentSchema)) body: EndSegmentInput,
    @CurrentStaff() staff: StaffUser,
  ) {
    return this.visits.endSegment(id, body, staff);
  }
}
