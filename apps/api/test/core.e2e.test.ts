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
