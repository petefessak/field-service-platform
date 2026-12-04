import { BadRequestException, Body, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Roles, StaffAuthGuard } from '../common/auth';
import { PrismaService } from '../common/prisma.service';
import { ensureMainSite, hasAddress, syncMainSiteAddress } from './main-site';
import { ZodPipe } from '../common/zod.pipe';
import {
  CreateAccountInput,
  CreateContactInput,
  EmailInput,
  PhoneInput,
  createContactSchema,
  UpdateContactInput,
  updateContactSchema,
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
      include: {
        sites: { orderBy: { name: 'asc' }, include: SITE_INCLUDE },
        contacts: {
          orderBy: [{ active: 'desc' }, { isPrimary: 'desc' }, { name: 'asc' }],
          include: CONTACT_INCLUDE,
        },
        contracts: true,
      },
    });
    if (!account) throw new NotFoundException('Account not found.');
    return account;
  }

  @Post('accounts')
  @Roles('DISPATCHER', 'BILLING')
  create(@Body(new ZodPipe(createAccountSchema)) body: CreateAccountInput) {
    return this.prisma.$transaction(async (tx) => {
      const account = await tx.account.create({
        data: { ...body, customFields: (body.customFields ?? {}) as Prisma.InputJsonValue },
      });
      // With an address, the account gets its Main site straight away.
      if (hasAddress(account)) await ensureMainSite(tx, account);
      return account;
    });
  }

  @Patch('accounts/:id')
  @Roles('DISPATCHER', 'BILLING')
  update(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(updateAccountSchema)) body: UpdateAccountInput) {
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.account.findUnique({ where: { id } });
      if (!before) throw new NotFoundException('Account not found.');
      const account = await tx.account.update({
        where: { id },
        data: { ...body, customFields: body.customFields as Prisma.InputJsonValue | undefined },
      });
      await syncMainSiteAddress(tx, before, account);
      if (hasAddress(account)) await ensureMainSite(tx, account);
      return account;
    });
  }

  @Post('accounts/:id/sites')
  @Roles('DISPATCHER', 'BILLING')
  async createSite(@Param('id', ParseUUIDPipe) accountId: string, @Body(new ZodPipe(createSiteSchema)) body: CreateSiteInput) {
    await assertContactOnAccount(this.prisma, accountId, body.regionalManagerId, 'regional manager');
    await assertContactOnAccount(this.prisma, accountId, body.directorOfOperationsId, 'director of operations');
    return this.prisma.site.create({ data: { ...body, accountId }, include: SITE_INCLUDE });
  }

  @Patch('sites/:id')
  @Roles('DISPATCHER', 'BILLING')
  async updateSite(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(updateSiteSchema)) body: UpdateSiteInput) {
    const site = await this.prisma.site.findUnique({ where: { id } });
    if (!site) throw new NotFoundException('Site not found.');
    await assertContactOnAccount(this.prisma, site.accountId, body.regionalManagerId ?? undefined, 'regional manager');
    await assertContactOnAccount(this.prisma, site.accountId, body.directorOfOperationsId ?? undefined, 'director of operations');
    return this.prisma.site.update({ where: { id }, data: body, include: SITE_INCLUDE });
  }

  /** Add a contact to an account, optionally tied to some of its sites. */
  @Post('accounts/:id/contacts')
  @Roles('DISPATCHER', 'BILLING')
  createContact(@Param('id', ParseUUIDPipe) accountId: string, @Body(new ZodPipe(createContactSchema)) body: CreateContactInput) {
    const { siteIds, phones, emails, ...data } = body;
    return this.prisma.$transaction(async (tx) => {
      await assertSitesBelong(tx, accountId, siteIds);
      if (data.isPrimary) await tx.contact.updateMany({ where: { accountId, isPrimary: true }, data: { isPrimary: false } });
      const p = orderPhones(phones ?? []);
      const e = orderEmails(emails ?? []);
      return tx.contact.create({
        data: {
          ...data,
          accountId,
          phone: primaryPhone(p),
          email: e[0]?.address ?? null,
          phones: { create: p },
          emails: { create: e },
          sites: siteIds?.length ? { connect: siteIds.map((id) => ({ id })) } : undefined,
        },
        include: CONTACT_INCLUDE,
      });
    });
  }

  @Patch('contacts/:id')
  @Roles('DISPATCHER', 'BILLING')
  updateContact(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(updateContactSchema)) body: UpdateContactInput) {
    const { siteIds, phones, emails, ...data } = body;
    return this.prisma.$transaction(async (tx) => {
      const contact = await tx.contact.findUnique({ where: { id } });
      if (!contact) throw new NotFoundException('Contact not found.');
      await assertSitesBelong(tx, contact.accountId, siteIds);
      if (data.isPrimary) await tx.contact.updateMany({ where: { accountId: contact.accountId, isPrimary: true, NOT: { id } }, data: { isPrimary: false } });
      const p = phones && orderPhones(phones);
      const e = emails && orderEmails(emails);
      return tx.contact.update({
        where: { id },
        data: {
          ...data,
          ...(p ? { phone: primaryPhone(p), phones: { deleteMany: {}, create: p } } : {}),
          ...(e ? { email: e[0]?.address ?? null, emails: { deleteMany: {}, create: e } } : {}),
          sites: siteIds ? { set: siteIds.map((sid) => ({ id: sid })) } : undefined,
        },
        include: CONTACT_INCLUDE,
      });
    });
  }
}

const CONTACT_INCLUDE = {
  sites: { select: { id: true, name: true, siteNumber: true }, orderBy: { name: 'asc' } },
  phones: { orderBy: { position: 'asc' } },
  emails: { orderBy: { position: 'asc' } },
} satisfies Prisma.ContactInclude;

/** Primary first, then the order given; exactly one primary when the list is not empty. */
function orderByPrimary<T extends { isPrimary?: boolean }>(list: T[]): (T & { isPrimary: boolean; position: number })[] {
  const i = Math.max(0, list.findIndex((x) => x.isPrimary));
  const ordered = list.length ? [list[i], ...list.filter((_, j) => j !== i)] : [];
  return ordered.map((x, position) => ({ ...x, isPrimary: position === 0, position }));
}
const orderPhones = (list: PhoneInput[]) => orderByPrimary(list).map((p) => ({ ...p, extension: p.extension || null }));
const orderEmails = (list: EmailInput[]) => orderByPrimary(list).map((e) => ({ ...e, address: e.address.toLowerCase() }));
const primaryPhone = (list: { number: string; extension: string | null }[]) =>
  list[0] ? (list[0].extension ? `${list[0].number} x${list[0].extension}` : list[0].number) : null;

const SITE_INCLUDE = {
  regionalManager: { select: { id: true, name: true, title: true, phone: true } },
  directorOfOperations: { select: { id: true, name: true, title: true, phone: true } },
  region: { select: { id: true, name: true } },
} satisfies Prisma.SiteInclude;

/** A site's regional manager and director of operations must be contacts on the same account. */
async function assertContactOnAccount(db: PrismaService, accountId: string, contactId: string | undefined, role: string) {
  if (!contactId) return;
  const c = await db.contact.findUnique({ where: { id: contactId } });
  if (!c || c.accountId !== accountId) throw new BadRequestException({ code: 'CONTACT_NOT_ON_ACCOUNT', message: `The ${role} must be a contact on this account.` });
}

/** A contact can only be tied to sites of its own account. */
async function assertSitesBelong(tx: Prisma.TransactionClient, accountId: string, siteIds: string[] | undefined) {
  if (!siteIds?.length) return;
  const n = await tx.site.count({ where: { id: { in: siteIds }, accountId } });
  if (n !== new Set(siteIds).size) throw new BadRequestException({ code: 'SITE_NOT_ON_ACCOUNT', message: 'One or more sites do not belong to this account.' });
}
