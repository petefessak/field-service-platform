import {
  Body,
  ConflictException,
  Controller,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { StaffUser } from '@prisma/client';
import { CurrentStaff, Roles, StaffAuthGuard } from '../common/auth';
import { PrismaService } from '../common/prisma.service';
import { ZodPipe } from '../common/zod.pipe';
import {
  CreateVisitInput,
  createVisitSchema,
  EndSegmentInput,
  endSegmentSchema,
  StartSegmentInput,
  startSegmentSchema,
} from './visits.schemas';
import { VisitsService } from './visits.service';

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
