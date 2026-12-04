import {
  BadRequestException,
  Body,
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
import { Prisma, StaffUser } from '@prisma/client';
import { CurrentStaff, Roles, StaffAuthGuard } from '../common/auth';
import { PrismaService } from '../common/prisma.service';
import { ensureMainSite } from '../accounts/main-site';
import { ZodPipe } from '../common/zod.pipe';
import {
  CreateNoteInput,
  createNoteSchema,
  CreateTicketInput,
  createTicketSchema,
  ListTicketsInput,
  listTicketsSchema,
  UpdateTicketInput,
  updateTicketSchema,
} from './tickets.schemas';

const CLOSED: Prisma.EnumTicketStatusFilter = { in: ['COMPLETED', 'CANCELLED'] };

@Controller('tickets')
@UseGuards(StaffAuthGuard)
export class TicketsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async list(@Query(new ZodPipe(listTicketsSchema)) q: ListTicketsInput) {
    const where: Prisma.TicketWhereInput = {
      accountId: q.accountId,
      siteId: q.siteId,
      serviceChannelWorkOrderId: q.serviceChannelWorkOrderId,
      ...(q.status ? { status: q.status } : {}),
      ...(q.open === 'true' ? { NOT: { status: CLOSED } } : {}),
      ...(q.open === 'false' ? { status: CLOSED } : {}),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.ticket.findMany({
        where,
        orderBy: [{ priority: 'asc' }, { createdAt: 'desc' }],
        take: q.take,
        skip: q.skip,
        include: { account: { select: { id: true, name: true } }, site: { select: { id: true, name: true } } },
      }),
      this.prisma.ticket.count({ where }),
    ]);
    return { items, total };
  }

  @Get(':id')
  async get(@Param('id', ParseUUIDPipe) id: string) {
    const ticket = await this.prisma.ticket.findUnique({
      where: { id },
      include: {
        account: true,
        site: true,
        contact: { select: { id: true, name: true, title: true, email: true, phone: true, phones: { orderBy: { position: 'asc' } }, emails: { orderBy: { position: 'asc' } } } },
        contract: true,
        visits: { orderBy: { createdAt: 'asc' }, include: { worker: true, segments: { orderBy: { startedAt: 'asc' } } } },
        charges: { include: { item: true }, orderBy: { date: 'asc' } },
        notes: { orderBy: { createdAt: 'desc' } },
      },
    });
    if (!ticket) throw new NotFoundException('Ticket not found.');
    return ticket;
  }

  @Post()
  @Roles('DISPATCHER', 'BILLING')
  async create(@Body(new ZodPipe(createTicketSchema)) body: CreateTicketInput) {
    await this.assertBelongsToAccount(body.accountId, body.siteId, body.contractId, body.contactId);
    const contractId = body.contractId ?? (await this.defaultContractId(body.accountId));
    return this.prisma.$transaction(async (tx) => {
      let siteId = body.siteId;
      if (!siteId) {
        // No site given: use the account's Main site (made now if it has no sites) or its only site.
        const account = await tx.account.findUnique({ where: { id: body.accountId } });
        if (!account) throw new BadRequestException('Account not found.');
        siteId = (await ensureMainSite(tx, account)) ?? undefined;
      }
      return tx.ticket.create({
        data: {
          ...body,
          siteId,
          contractId,
          customFields: (body.customFields ?? {}) as Prisma.InputJsonValue,
        },
      });
    });
  }

  @Patch(':id')
  @Roles('DISPATCHER', 'BILLING')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(updateTicketSchema)) body: UpdateTicketInput) {
    const existing = await this.prisma.ticket.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Ticket not found.');
    await this.assertBelongsToAccount(existing.accountId, body.siteId, body.contractId, body.contactId ?? undefined);
    const completedAt =
      body.status === 'COMPLETED' && existing.status !== 'COMPLETED'
        ? new Date()
        : body.status && body.status !== 'COMPLETED'
          ? null
          : undefined;
    return this.prisma.ticket.update({
      where: { id },
      data: { ...body, completedAt, customFields: body.customFields as Prisma.InputJsonValue | undefined },
    });
  }

  @Post(':id/notes')
  createNote(
    @Param('id', ParseUUIDPipe) ticketId: string,
    @Body(new ZodPipe(createNoteSchema)) body: CreateNoteInput,
    @CurrentStaff() staff: StaffUser,
  ) {
    return this.prisma.note.create({ data: { ...body, ticketId, authorId: staff.id } });
  }

  /** A site or contract on a ticket must belong to the ticket's account. */
  private async assertBelongsToAccount(accountId: string, siteId?: string, contractId?: string, contactId?: string) {
    if (contactId) {
      // Any contact on the account can be a ticket's site contact, whichever sites they cover.
      const c = await this.prisma.contact.findUnique({ where: { id: contactId } });
      if (!c || c.accountId !== accountId) throw new BadRequestException('Contact does not belong to this account.');
    }
    if (siteId) {
      const site = await this.prisma.site.findUnique({ where: { id: siteId } });
      if (!site || site.accountId !== accountId) throw new BadRequestException('Site does not belong to this account.');
    }
    if (contractId) {
      const c = await this.prisma.contract.findUnique({ where: { id: contractId } });
      if (!c || c.accountId !== accountId) throw new BadRequestException('Contract does not belong to this account.');
    }
  }

  /** Like RangerMSP: fall back to the account's Global contract when none is given. */
  private async defaultContractId(accountId: string): Promise<string | undefined> {
    const c = await this.prisma.contract.findFirst({
      where: { accountId, type: 'GLOBAL' },
      orderBy: { startDate: 'desc' },
    });
    return c?.id;
  }
}
