import { Body, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Roles, StaffAuthGuard } from '../common/auth';
import { PrismaService } from '../common/prisma.service';
import { ZodPipe } from '../common/zod.pipe';
import {
  CreateAccountInput,
  createAccountSchema,
  CreateSiteInput,
  createSiteSchema,
  ListAccountsInput,
  listAccountsSchema,
  UpdateAccountInput,
  updateAccountSchema,
  UpdateSiteInput,
  updateSiteSchema,
} from './accounts.schemas';

@Controller()
@UseGuards(StaffAuthGuard)
export class AccountsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('accounts')
  async list(@Query(new ZodPipe(listAccountsSchema)) q: ListAccountsInput) {
    const where: Prisma.AccountWhereInput = {
      kind: q.kind,
      ...(q.q ? { name: { contains: q.q, mode: 'insensitive' } } : {}),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.account.findMany({ where, orderBy: { name: 'asc' }, take: q.take, skip: q.skip }),
      this.prisma.account.count({ where }),
    ]);
    return { items, total };
  }

  @Get('accounts/:id')
  async get(@Param('id', ParseUUIDPipe) id: string) {
    const account = await this.prisma.account.findUnique({
      where: { id },
      include: { sites: { orderBy: { name: 'asc' } }, contacts: true, contracts: true },
    });
    if (!account) throw new NotFoundException('Account not found.');
    return account;
  }

  @Post('accounts')
  @Roles('DISPATCHER', 'BILLING')
  create(@Body(new ZodPipe(createAccountSchema)) body: CreateAccountInput) {
    return this.prisma.account.create({
      data: { ...body, customFields: (body.customFields ?? {}) as Prisma.InputJsonValue },
    });
  }

  @Patch('accounts/:id')
  @Roles('DISPATCHER', 'BILLING')
  update(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(updateAccountSchema)) body: UpdateAccountInput) {
    return this.prisma.account.update({
      where: { id },
      data: { ...body, customFields: body.customFields as Prisma.InputJsonValue | undefined },
    });
  }

  @Post('accounts/:id/sites')
  @Roles('DISPATCHER', 'BILLING')
  createSite(@Param('id', ParseUUIDPipe) accountId: string, @Body(new ZodPipe(createSiteSchema)) body: CreateSiteInput) {
    return this.prisma.site.create({ data: { ...body, accountId } });
  }

  @Patch('sites/:id')
  @Roles('DISPATCHER', 'BILLING')
  updateSite(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(updateSiteSchema)) body: UpdateSiteInput) {
    return this.prisma.site.update({ where: { id }, data: body });
  }
}
