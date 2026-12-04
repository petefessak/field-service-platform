import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { makeApp, makeStaff, resetDb } from './helpers';

let app: INestApplication;
let prisma: PrismaClient;

beforeAll(async () => {
  ({ app, prisma } = await makeApp());
});
afterAll(async () => {
  await prisma.$disconnect();
  await app.close();
});
beforeEach(() => resetDb(prisma));

describe('authentication and roles', () => {
  it('rejects requests without a signed-in staff user', async () => {
    await request(app.getHttpServer()).get('/api/accounts').expect(401);
  });

  it('lets read-only users list but not create accounts', async () => {
    const viewer = await makeStaff(prisma, 'READ_ONLY');
    await request(app.getHttpServer()).get('/api/accounts').set('x-staff-id', viewer.id).expect(200);
    await request(app.getHttpServer()).post('/api/accounts').set('x-staff-id', viewer.id).send({ name: 'X' }).expect(403);
  });
});

describe('accounts, sites and tickets', () => {
  it('searches accounts by name', async () => {
    const d = await makeStaff(prisma, 'DISPATCHER');
    for (const name of ['Acme Retail', 'Bolt Burgers', 'Acme Foods']) {
      await request(app.getHttpServer()).post('/api/accounts').set('x-staff-id', d.id).send({ name }).expect(201);
    }
    const res = await request(app.getHttpServer()).get('/api/accounts?q=acme').set('x-staff-id', d.id).expect(200);
    expect(res.body.total).toBe(2);
  });

  it('refuses a ticket whose site belongs to another account', async () => {
    const d = await makeStaff(prisma, 'DISPATCHER');
    const srv = app.getHttpServer();
    const a = await request(srv).post('/api/accounts').set('x-staff-id', d.id).send({ name: 'A' });
    const b = await request(srv).post('/api/accounts').set('x-staff-id', d.id).send({ name: 'B' });
    const siteB = await request(srv).post(`/api/accounts/${b.body.id}/sites`).set('x-staff-id', d.id).send({ name: 'B1' });
    await request(srv)
      .post('/api/tickets')
      .set('x-staff-id', d.id)
      .send({ accountId: a.body.id, siteId: siteB.body.id, title: 'Wrong site' })
      .expect(400);
  });

  it('defaults a new ticket to the account’s Global contract', async () => {
    const d = await makeStaff(prisma, 'DISPATCHER');
    const srv = app.getHttpServer();
    const a = await request(srv).post('/api/accounts').set('x-staff-id', d.id).send({ name: 'A' });
    const contract = await prisma.contract.create({
      data: { accountId: a.body.id, name: 'Global', type: 'GLOBAL', startDate: new Date('2026-01-01') },
    });
    const t = await request(srv).post('/api/tickets').set('x-staff-id', d.id).send({ accountId: a.body.id, title: 'No heat' }).expect(201);
    expect(t.body.contractId).toBe(contract.id);
  });

  it('refuses a duplicate ServiceChannel work order number', async () => {
    const d = await makeStaff(prisma, 'DISPATCHER');
    const srv = app.getHttpServer();
    const a = await request(srv).post('/api/accounts').set('x-staff-id', d.id).send({ name: 'A' });
    const body = { accountId: a.body.id, title: 'WO', serviceChannelWorkOrderId: 555 };
    await request(srv).post('/api/tickets').set('x-staff-id', d.id).send(body).expect(201);
    const res = await request(srv).post('/api/tickets').set('x-staff-id', d.id).send(body).expect(409);
    expect(res.body.code).toBe('DUPLICATE');
  });

  it('lists open tickets only', async () => {
    const d = await makeStaff(prisma, 'DISPATCHER');
    const srv = app.getHttpServer();
    const a = await request(srv).post('/api/accounts').set('x-staff-id', d.id).send({ name: 'A' });
    const t1 = await request(srv).post('/api/tickets').set('x-staff-id', d.id).send({ accountId: a.body.id, title: 'One' });
    await request(srv).post('/api/tickets').set('x-staff-id', d.id).send({ accountId: a.body.id, title: 'Two' });
    await request(srv).patch(`/api/tickets/${t1.body.id}`).set('x-staff-id', d.id).send({ status: 'COMPLETED' }).expect(200);
    const res = await request(srv).get('/api/tickets?open=true').set('x-staff-id', d.id).expect(200);
    expect(res.body.items.map((t: { title: string }) => t.title)).toEqual(['Two']);
  });
});

describe('moving visits on the dispatch board', () => {
  it('reassigns and reschedules until someone checks in', async () => {
    const prisma2 = prisma;
    const dispatcher = await makeStaff(prisma2, 'DISPATCHER');
    const h = { 'x-staff-id': dispatcher.id };
    const srv = app.getHttpServer();
    const account = await request(srv).post('/api/accounts').set(h).send({ name: 'Acme' }).expect(201);
    const ticket = await request(srv).post('/api/tickets').set(h).send({ accountId: account.body.id, title: 'Leak' }).expect(201);
    const [a, b] = await Promise.all(['Ann', 'Ben'].map((name) => prisma2.worker.create({ data: { name, type: 'EMPLOYEE' } })));
    const start = new Date('2026-12-04T14:00:00Z');
    const visit = await request(srv)
      .post(`/api/tickets/${ticket.body.id}/visits`)
      .set(h)
      .send({ workerId: a.id, scheduledStart: start.toISOString(), scheduledEnd: new Date('2026-12-04T16:00:00Z').toISOString() })
      .expect(201);

    const moved = await request(srv)
      .patch(`/api/visits/${visit.body.id}`)
      .set(h)
      .send({ workerId: b.id, scheduledStart: '2026-12-04T18:00:00Z' })
      .expect(200);
    expect(moved.body).toMatchObject({ workerId: b.id, scheduledStart: '2026-12-04T18:00:00.000Z', scheduledEnd: '2026-12-04T20:00:00.000Z' });
    expect(await prisma2.auditLog.count({ where: { action: 'visit.move', entityId: visit.body.id } })).toBe(1);

    const unscheduled = await request(srv).patch(`/api/visits/${visit.body.id}`).set(h).send({ scheduledStart: null }).expect(200);
    expect(unscheduled.body).toMatchObject({ scheduledStart: null, scheduledEnd: null });

    await request(srv).patch(`/api/visits/${visit.body.id}`).set(h).send({}).expect(400);
    const tech = await makeStaff(prisma2, 'TECH');
    await request(srv).patch(`/api/visits/${visit.body.id}`).set({ 'x-staff-id': tech.id }).send({ workerId: a.id }).expect(403);

    await request(srv)
      .post(`/api/visits/${visit.body.id}/check-in`)
      .set(h)
      .send({ kind: 'TRAVEL', channel: 'OFFICE', at: new Date(Date.now() - 60_000).toISOString() })
      .expect(201);
    const refused = await request(srv).patch(`/api/visits/${visit.body.id}`).set(h).send({ workerId: a.id }).expect(409);
    expect(refused.body.message).toContain('already checked in');
  });
});

describe('account billing address', () => {
  it('stores a separate billing address and lets fields be cleared', async () => {
    const dispatcher = await makeStaff(prisma, 'DISPATCHER');
    const h = { 'x-staff-id': dispatcher.id };
    const srv = app.getHttpServer();
    const a = await request(srv)
      .post('/api/accounts')
      .set(h)
      .send({ name: 'Acme', phone: '555-0100', address1: '1 Main St', city: 'Newark', state: 'NJ', zip: '07102' })
      .expect(201);
    expect(a.body.billingSameAsMain).toBe(true);

    const billed = await request(srv)
      .patch(`/api/accounts/${a.body.id}`)
      .set(h)
      .send({
        billingSameAsMain: false,
        billingName: 'Accounts Payable',
        billingEmail: 'ap@acme.test',
        billingAddress1: 'PO Box 77',
        billingCity: 'Dallas',
        billingState: 'TX',
        billingZip: '75201',
      })
      .expect(200);
    expect(billed.body).toMatchObject({ billingSameAsMain: false, billingName: 'Accounts Payable', billingCity: 'Dallas', address1: '1 Main St' });

    const cleared = await request(srv).patch(`/api/accounts/${a.body.id}`).set(h).send({ phone: null, billingName: null }).expect(200);
    expect(cleared.body).toMatchObject({ phone: null, billingName: null, billingCity: 'Dallas' });

    await request(srv).patch(`/api/accounts/${a.body.id}`).set(h).send({ billingEmail: 'not-an-email' }).expect(400);
  });
});

describe('site ID', () => {
  it('stores the client site ID, unique within the client', async () => {
    const dispatcher = await makeStaff(prisma, 'DISPATCHER');
    const h = { 'x-staff-id': dispatcher.id };
    const srv = app.getHttpServer();
    const [a, b] = await Promise.all(
      ['Acme', 'Bravo'].map((name) => request(srv).post('/api/accounts').set(h).send({ name }).expect(201)),
    );
    const s = await request(srv).post(`/api/accounts/${a.body.id}/sites`).set(h).send({ name: 'Downtown', siteNumber: ' NJ-1042 ' }).expect(201);
    expect(s.body.siteNumber).toBe('NJ-1042');
    const dup = await request(srv).post(`/api/accounts/${a.body.id}/sites`).set(h).send({ name: 'Other', siteNumber: 'NJ-1042' }).expect(409);
    expect(dup.body.code).toBe('DUPLICATE');
    // Another client may use the same number.
    await request(srv).post(`/api/accounts/${b.body.id}/sites`).set(h).send({ name: 'Store', siteNumber: 'NJ-1042' }).expect(201);
    const cleared = await request(srv).patch(`/api/sites/${s.body.id}`).set(h).send({ siteNumber: null }).expect(200);
    expect(cleared.body.siteNumber).toBeNull();
  });
});

describe('contacts', () => {
  it('keeps many contacts per account, tied to sites, with one primary', async () => {
    const dispatcher = await makeStaff(prisma, 'DISPATCHER');
    const h = { 'x-staff-id': dispatcher.id };
    const srv = app.getHttpServer();
    const acct = await request(srv).post('/api/accounts').set(h).send({ name: 'Acme' }).expect(201);
    const other = await request(srv).post('/api/accounts').set(h).send({ name: 'Other' }).expect(201);
    const [s1, s2] = await Promise.all(
      ['Store 1', 'Store 2'].map((name) => request(srv).post(`/api/accounts/${acct.body.id}/sites`).set(h).send({ name }).expect(201)),
    );
    const foreign = await request(srv).post(`/api/accounts/${other.body.id}/sites`).set(h).send({ name: 'Theirs' }).expect(201);
    const base = `/api/accounts/${acct.body.id}/contacts`;

    const ap = await request(srv).post(base).set(h).send({ name: 'Pat Payables', title: 'AP', emails: [{ label: 'OFFICE', address: 'ap@acme.test' }], isPrimary: true }).expect(201);
    expect(ap.body.sites).toEqual([]);
    const dm = await request(srv).post(base).set(h).send({ name: 'Dana District', phones: [{ label: 'MOBILE', number: '555-0101' }], siteIds: [s1.body.id, s2.body.id] }).expect(201);
    expect(dm.body.sites).toHaveLength(2);
    await request(srv).post(base).set(h).send({ name: 'Sam Store', siteIds: [s1.body.id] }).expect(201);
    const bad = await request(srv).post(base).set(h).send({ name: 'Wrong', siteIds: [foreign.body.id] }).expect(400);
    expect(bad.body.code).toBe('SITE_NOT_ON_ACCOUNT');

    // Making Dana primary moves the flag off Pat.
    await request(srv).patch(`/api/contacts/${dm.body.id}`).set(h).send({ isPrimary: true, siteIds: [s2.body.id], phones: [] }).expect(200);
    const detail = await request(srv).get(`/api/accounts/${acct.body.id}`).set(h).expect(200);
    const byName = Object.fromEntries(detail.body.contacts.map((c: { name: string }) => [c.name, c]));
    expect(detail.body.contacts[0].name).toBe('Dana District');
    expect(byName['Dana District']).toMatchObject({ isPrimary: true, phone: null, phones: [], sites: [{ name: 'Store 2' }] });
    expect(byName['Pat Payables'].isPrimary).toBe(false);
    expect(byName['Sam Store'].sites).toEqual([{ id: s1.body.id, name: 'Store 1', siteNumber: null }]);
  });
});

describe('ticket site contact', () => {
  it('uses one contact record from the account, on any of its tickets', async () => {
    const dispatcher = await makeStaff(prisma, 'DISPATCHER');
    const h = { 'x-staff-id': dispatcher.id };
    const srv = app.getHttpServer();
    const acct = await request(srv).post('/api/accounts').set(h).send({ name: 'Acme' }).expect(201);
    const other = await request(srv).post('/api/accounts').set(h).send({ name: 'Other' }).expect(201);
    const site = await request(srv).post(`/api/accounts/${acct.body.id}/sites`).set(h).send({ name: 'Store 1' }).expect(201);
    const dana = await request(srv).post(`/api/accounts/${acct.body.id}/contacts`).set(h).send({ name: 'Dana', phones: [{ label: 'OFFICE', number: '555-0120' }], siteIds: [site.body.id] }).expect(201);
    const pat = await request(srv).post(`/api/accounts/${acct.body.id}/contacts`).set(h).send({ name: 'Pat' }).expect(201);
    const stranger = await request(srv).post(`/api/accounts/${other.body.id}/contacts`).set(h).send({ name: 'Stranger' }).expect(201);

    const t = await request(srv)
      .post('/api/tickets')
      .set(h)
      .send({ accountId: acct.body.id, siteId: site.body.id, contactId: dana.body.id, title: 'Leak' })
      .expect(201);
    const got = await request(srv).get(`/api/tickets/${t.body.id}`).set(h).expect(200);
    expect(got.body.contact).toMatchObject({ name: 'Dana', phone: '555-0120' });

    // An account-level contact can be the site contact too; the same record, no copy.
    await request(srv).patch(`/api/tickets/${t.body.id}`).set(h).send({ contactId: pat.body.id }).expect(200);
    await request(srv).patch(`/api/tickets/${t.body.id}`).set(h).send({ contactId: stranger.body.id }).expect(400);
    const cleared = await request(srv).patch(`/api/tickets/${t.body.id}`).set(h).send({ contactId: null }).expect(200);
    expect(cleared.body.contactId).toBeNull();
    expect(await prisma.contact.count({ where: { accountId: acct.body.id } })).toBe(2);
  });
});

describe('contact phone numbers and emails', () => {
  it('keeps several labeled numbers and addresses with one primary of each', async () => {
    const dispatcher = await makeStaff(prisma, 'DISPATCHER');
    const h = { 'x-staff-id': dispatcher.id };
    const srv = app.getHttpServer();
    const acct = await request(srv).post('/api/accounts').set(h).send({ name: 'Acme' }).expect(201);
    const c = await request(srv)
      .post(`/api/accounts/${acct.body.id}/contacts`)
      .set(h)
      .send({
        name: 'Dana',
        phones: [
          { label: 'OFFICE', number: '973-555-0100', extension: '12' },
          { label: 'MOBILE', number: '973-555-0199', isPrimary: true },
          { label: 'FAX', number: '973-555-0101' },
        ],
        emails: [{ label: 'OFFICE', address: 'Dana@Acme.test' }, { label: 'HOME', address: 'dana@home.test' }],
      })
      .expect(201);
    expect(c.body.phones.map((p: { label: string; isPrimary: boolean }) => [p.label, p.isPrimary])).toEqual([
      ['MOBILE', true],
      ['OFFICE', false],
      ['FAX', false],
    ]);
    expect(c.body.phones[1].extension).toBe('12');
    expect(c.body).toMatchObject({ phone: '973-555-0199', email: 'dana@acme.test' });
    expect(c.body.emails[0]).toMatchObject({ address: 'dana@acme.test', isPrimary: true });

    // Replacing the list: the office number becomes primary, with its extension in the summary.
    const u = await request(srv)
      .patch(`/api/contacts/${c.body.id}`)
      .set(h)
      .send({ phones: [{ label: 'OFFICE', number: '973-555-0100', extension: '12', isPrimary: true }] })
      .expect(200);
    expect(u.body).toMatchObject({ phone: '973-555-0100 x12', email: 'dana@acme.test' });
    expect(u.body.phones).toHaveLength(1);
    expect(u.body.emails).toHaveLength(2);

    await request(srv).patch(`/api/contacts/${c.body.id}`).set(h).send({ emails: [{ address: 'not an email' }] }).expect(400);
  });
});

describe('site regional manager', () => {
  it('links a site to one of the account contacts as regional manager', async () => {
    const dispatcher = await makeStaff(prisma, 'DISPATCHER');
    const h = { 'x-staff-id': dispatcher.id };
    const srv = app.getHttpServer();
    const acct = await request(srv).post('/api/accounts').set(h).send({ name: 'Acme' }).expect(201);
    const other = await request(srv).post('/api/accounts').set(h).send({ name: 'Other' }).expect(201);
    const rm = await request(srv).post(`/api/accounts/${acct.body.id}/contacts`).set(h).send({ name: 'Rita Regional', title: 'Regional manager' }).expect(201);
    const outsider = await request(srv).post(`/api/accounts/${other.body.id}/contacts`).set(h).send({ name: 'Out' }).expect(201);

    const site = await request(srv).post(`/api/accounts/${acct.body.id}/sites`).set(h).send({ name: 'Store 1', regionalManagerId: rm.body.id }).expect(201);
    expect(site.body.regionalManager).toMatchObject({ name: 'Rita Regional' });
    const bad = await request(srv).patch(`/api/sites/${site.body.id}`).set(h).send({ regionalManagerId: outsider.body.id }).expect(400);
    expect(bad.body.code).toBe('CONTACT_NOT_ON_ACCOUNT');

    const detail = await request(srv).get(`/api/accounts/${acct.body.id}`).set(h).expect(200);
    expect(detail.body.sites[0].regionalManager.id).toBe(rm.body.id);

    const cleared = await request(srv).patch(`/api/sites/${site.body.id}`).set(h).send({ regionalManagerId: null }).expect(200);
    expect(cleared.body.regionalManager).toBeNull();
    // Deactivating or deleting the contact never deletes the site.
    await request(srv).patch(`/api/sites/${site.body.id}`).set(h).send({ regionalManagerId: rm.body.id }).expect(200);
    await prisma.contact.delete({ where: { id: rm.body.id } });
    expect((await prisma.site.findUniqueOrThrow({ where: { id: site.body.id } })).regionalManagerId).toBeNull();
  });
});

describe('site region', () => {
  it('sets a site region from the pick list', async () => {
    const dispatcher = await makeStaff(prisma, 'DISPATCHER');
    const h = { 'x-staff-id': dispatcher.id };
    const srv = app.getHttpServer();
    const mw = await request(srv).post('/api/regions').set(h).send({ name: 'Midwest' }).expect(201);
    await request(srv).post('/api/regions').set(h).send({ name: 'Midwest' }).expect(409);
    const ec = await request(srv).post('/api/regions').set(h).send({ name: 'East Coast', sortOrder: -1 }).expect(201);
    const acct = await request(srv).post('/api/accounts').set(h).send({ name: 'Acme' }).expect(201);
    const site = await request(srv).post(`/api/accounts/${acct.body.id}/sites`).set(h).send({ name: 'Store 1', regionId: mw.body.id }).expect(201);
    expect(site.body.region).toEqual({ id: mw.body.id, name: 'Midwest' });

    // Turned off: hidden from the pick list but kept on the site.
    await request(srv).patch(`/api/regions/${mw.body.id}`).set(h).send({ active: false }).expect(200);
    const list = await request(srv).get('/api/regions').set(h).expect(200);
    expect(list.body.map((r: { name: string }) => r.name)).toEqual(['East Coast']);
    const all = await request(srv).get('/api/regions?includeInactive=true').set(h).expect(200);
    expect(all.body.find((r: { id: string }) => r.id === mw.body.id)._count.sites).toBe(1);

    const moved = await request(srv).patch(`/api/sites/${site.body.id}`).set(h).send({ regionId: ec.body.id }).expect(200);
    expect(moved.body.region.name).toBe('East Coast');
    await request(srv).patch(`/api/sites/${site.body.id}`).set(h).send({ regionId: null }).expect(200);
  });
});

describe('site director of operations', () => {
  it('links a site to an account contact as director of operations', async () => {
    const dispatcher = await makeStaff(prisma, 'DISPATCHER');
    const h = { 'x-staff-id': dispatcher.id };
    const srv = app.getHttpServer();
    const acct = await request(srv).post('/api/accounts').set(h).send({ name: 'Acme' }).expect(201);
    const other = await request(srv).post('/api/accounts').set(h).send({ name: 'Other' }).expect(201);
    const dir = await request(srv).post(`/api/accounts/${acct.body.id}/contacts`).set(h).send({ name: 'Dee Director' }).expect(201);
    const rm = await request(srv).post(`/api/accounts/${acct.body.id}/contacts`).set(h).send({ name: 'Rita Regional' }).expect(201);
    const outsider = await request(srv).post(`/api/accounts/${other.body.id}/contacts`).set(h).send({ name: 'Out' }).expect(201);
    const site = await request(srv)
      .post(`/api/accounts/${acct.body.id}/sites`)
      .set(h)
      .send({ name: 'Store 1', regionalManagerId: rm.body.id, directorOfOperationsId: dir.body.id })
      .expect(201);
    expect(site.body).toMatchObject({ regionalManager: { name: 'Rita Regional' }, directorOfOperations: { name: 'Dee Director' } });
    const bad = await request(srv).patch(`/api/sites/${site.body.id}`).set(h).send({ directorOfOperationsId: outsider.body.id }).expect(400);
    expect(bad.body.message).toContain('director of operations');
    const cleared = await request(srv).patch(`/api/sites/${site.body.id}`).set(h).send({ directorOfOperationsId: null }).expect(200);
    expect(cleared.body).toMatchObject({ directorOfOperations: null, regionalManager: { name: 'Rita Regional' } });
  });
});

describe('Main site for accounts without sites', () => {
  it('creates a Main site from the address and uses it for tickets', async () => {
    const dispatcher = await makeStaff(prisma, 'DISPATCHER');
    const h = { 'x-staff-id': dispatcher.id };
    const srv = app.getHttpServer();
    const acct = await request(srv).post('/api/accounts').set(h).send({ name: 'Corner Deli', address1: '5 Elm St', city: 'Newark', state: 'NJ', zip: '07102' }).expect(201);
    const detail = await request(srv).get(`/api/accounts/${acct.body.id}`).set(h).expect(200);
    expect(detail.body.sites).toHaveLength(1);
    expect(detail.body.sites[0]).toMatchObject({ name: 'Main', isMain: true, address1: '5 Elm St', city: 'Newark' });
    const mainId = detail.body.sites[0].id;

    // A ticket without a site goes to the Main site.
    const t = await request(srv).post('/api/tickets').set(h).send({ accountId: acct.body.id, title: 'Slicer down' }).expect(201);
    expect(t.body.siteId).toBe(mainId);

    // The Main site follows the account's address while it has not been changed separately.
    await request(srv).patch(`/api/accounts/${acct.body.id}`).set(h).send({ address1: '9 Oak Ave' }).expect(200);
    expect((await prisma.site.findUniqueOrThrow({ where: { id: mainId } })).address1).toBe('9 Oak Ave');
    await request(srv).patch(`/api/sites/${mainId}`).set(h).send({ address1: 'Rear entrance, 9 Oak Ave' }).expect(200);
    await request(srv).patch(`/api/accounts/${acct.body.id}`).set(h).send({ address1: '1 New Rd' }).expect(200);
    expect((await prisma.site.findUniqueOrThrow({ where: { id: mainId } })).address1).toBe('Rear entrance, 9 Oak Ave');

    // With several sites, a ticket without a site stays without one so the dispatcher chooses.
    await request(srv).post(`/api/accounts/${acct.body.id}/sites`).set(h).send({ name: 'Second store' }).expect(201);
    const t2 = await request(srv).post('/api/tickets').set(h).send({ accountId: acct.body.id, title: 'Leak' }).expect(201);
    expect(t2.body.siteId).toBeNull();
  });

  it('makes the Main site when the first ticket is opened for an account with no address', async () => {
    const dispatcher = await makeStaff(prisma, 'DISPATCHER');
    const h = { 'x-staff-id': dispatcher.id };
    const srv = app.getHttpServer();
    const acct = await request(srv).post('/api/accounts').set(h).send({ name: 'No Address Co' }).expect(201);
    expect(await prisma.site.count({ where: { accountId: acct.body.id } })).toBe(0);
    const t = await request(srv).post('/api/tickets').set(h).send({ accountId: acct.body.id, title: 'Help' }).expect(201);
    const site = await prisma.site.findUniqueOrThrow({ where: { id: t.body.siteId } });
    expect(site).toMatchObject({ name: 'Main', isMain: true });
  });
});
