import { INestApplication } from '@nestjs/common';
import { PrismaClient, StaffUser } from '@prisma/client';
import request from 'supertest';
import { makeApp, makeStaff, resetDb } from './helpers';

let app: INestApplication;
let prisma: PrismaClient;
let dispatcher: StaffUser;

const as = (user: StaffUser) => ({ 'x-staff-id': user.id });
const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();

beforeAll(async () => {
  ({ app, prisma } = await makeApp());
});
afterAll(async () => {
  await prisma.$disconnect();
  await app.close();
});
beforeEach(async () => {
  await resetDb(prisma);
  dispatcher = await makeStaff(prisma, 'DISPATCHER');
  await prisma.item.createMany({
    data: [
      { code: 'TRAVEL', name: 'Travel time', group: 'LABOR', unitPrice: 65, unitIsHour: true },
      { code: 'LABOR', name: 'On-site labor', group: 'LABOR', unitPrice: 95, unitIsHour: true },
    ],
  });
});

async function setup(opts: { scPermission?: 'XML' | 'GPS' | 'BOTH'; geofence?: boolean; workerType?: 'EMPLOYEE' | 'CONTRACTOR' } = {}) {
  const account = await request(app.getHttpServer())
    .post('/api/accounts')
    .set(as(dispatcher))
    .send({
      name: 'Acme Retail',
      ...(opts.scPermission ? { serviceChannelSubscriberId: 2014, serviceChannelPermission: opts.scPermission } : {}),
    })
    .expect(201);
  const site = await request(app.getHttpServer())
    .post(`/api/accounts/${account.body.id}/sites`)
    .set(as(dispatcher))
    .send({
      name: 'Store 114',
      latitude: 40.758,
      longitude: -73.9855,
      geofenceEnabled: opts.geofence ?? false,
      geofenceRadiusMeters: 200,
      serviceChannelLocationId: 114,
    })
    .expect(201);
  const ticket = await request(app.getHttpServer())
    .post('/api/tickets')
    .set(as(dispatcher))
    .send({
      accountId: account.body.id,
      siteId: site.body.id,
      title: 'Walk-in cooler not cooling',
      source: opts.scPermission ? 'SERVICECHANNEL' : 'MANUAL',
      ...(opts.scPermission ? { serviceChannelWorkOrderId: 88001234, notToExceed: 750 } : {}),
    })
    .expect(201);
  const worker = await prisma.worker.create({ data: { name: 'Sam Tech', type: opts.workerType ?? 'EMPLOYEE' } });
  const tech = await makeStaff(prisma, 'TECH', worker.id);
  const visit = await request(app.getHttpServer())
    .post(`/api/tickets/${ticket.body.id}/visits`)
    .set(as(dispatcher))
    .send({ workerId: worker.id })
    .expect(201);
  return { account: account.body, site: site.body, ticket: ticket.body, worker, tech, visit: visit.body };
}

describe('full visit: travel then on site', () => {
  it('records both segments, creates two draft charges and completes the ticket', async () => {
    const { ticket, tech, visit } = await setup();
    const srv = app.getHttpServer();

    await request(srv).post(`/api/visits/${visit.id}/check-in`).set(as(tech)).send({ kind: 'TRAVEL', at: minutesAgo(120) }).expect(201);
    await request(srv).post(`/api/visits/${visit.id}/check-out`).set(as(tech)).send({ kind: 'TRAVEL', at: minutesAgo(95) }).expect(201);
    await request(srv).post(`/api/visits/${visit.id}/check-in`).set(as(tech)).send({ kind: 'ONSITE', at: minutesAgo(95) }).expect(201);
    await request(srv)
      .post(`/api/visits/${visit.id}/check-out`)
      .set(as(tech))
      .send({ kind: 'ONSITE', at: minutesAgo(5), outcome: 'COMPLETED', resolution: 'Replaced fan motor', signatureName: 'J. Store Manager' })
      .expect(201);

    const t = await request(srv).get(`/api/tickets/${ticket.id}`).set(as(dispatcher)).expect(200);
    expect(t.body.status).toBe('COMPLETED');
    expect(t.body.resolution).toBe('Replaced fan motor');
    expect(t.body.completedAt).not.toBeNull();
    expect(t.body.visits[0].outcome).toBe('COMPLETED');
    expect(t.body.visits[0].segments.map((s: { kind: string }) => s.kind)).toEqual(['TRAVEL', 'ONSITE']);

    const charges = t.body.charges as { item: { code: string }; quantity: string; stage: string }[];
    expect(charges).toHaveLength(2);
    const travel = charges.find((c) => c.item.code === 'TRAVEL')!;
    const onsite = charges.find((c) => c.item.code === 'LABOR')!;
    expect(Number(travel.quantity)).toBe(0.5); // 25 min rounds up to 30
    expect(Number(onsite.quantity)).toBe(1.5); // 90 min
    expect(onsite.stage).toBe('DRAFT');
  });

  it('allows several visits on one ticket in the same day', async () => {
    const { ticket, tech, visit, worker } = await setup();
    const srv = app.getHttpServer();
    await request(srv).post(`/api/visits/${visit.id}/check-in`).set(as(tech)).send({ kind: 'ONSITE', at: minutesAgo(300) }).expect(201);
    await request(srv)
      .post(`/api/visits/${visit.id}/check-out`)
      .set(as(tech))
      .send({ kind: 'ONSITE', at: minutesAgo(240), outcome: 'PARTS_ON_ORDER' })
      .expect(201);
    expect((await prisma.ticket.findUniqueOrThrow({ where: { id: ticket.id } })).status).toBe('WAITING_PARTS');

    const second = await request(srv).post(`/api/tickets/${ticket.id}/visits`).set(as(dispatcher)).send({ workerId: worker.id }).expect(201);
    await request(srv).post(`/api/visits/${second.body.id}/check-in`).set(as(tech)).send({ kind: 'ONSITE', at: minutesAgo(60) }).expect(201);
    expect((await prisma.ticket.findUniqueOrThrow({ where: { id: ticket.id } })).status).toBe('IN_PROGRESS');
  });
});

describe('check-in rules', () => {
  it('refuses a second check-in while one is open', async () => {
    const { tech, visit } = await setup();
    const srv = app.getHttpServer();
    await request(srv).post(`/api/visits/${visit.id}/check-in`).set(as(tech)).send({ kind: 'TRAVEL' }).expect(201);
    const res = await request(srv).post(`/api/visits/${visit.id}/check-in`).set(as(tech)).send({ kind: 'ONSITE' }).expect(409);
    expect(res.body.code).toBe('SEGMENT_ALREADY_OPEN');
  });

  it('requires an outcome when leaving site', async () => {
    const { tech, visit } = await setup();
    const srv = app.getHttpServer();
    await request(srv).post(`/api/visits/${visit.id}/check-in`).set(as(tech)).send({ kind: 'ONSITE', at: minutesAgo(30) }).expect(201);
    const res = await request(srv).post(`/api/visits/${visit.id}/check-out`).set(as(tech)).send({ kind: 'ONSITE' }).expect(409);
    expect(res.body.code).toBe('ONSITE_OUTCOME_REQUIRED');
  });

  it('does not let a tech check in to someone else’s visit', async () => {
    const { visit } = await setup();
    const otherWorker = await prisma.worker.create({ data: { name: 'Other', type: 'EMPLOYEE' } });
    const other = await makeStaff(prisma, 'TECH', otherWorker.id);
    await request(app.getHttpServer()).post(`/api/visits/${visit.id}/check-in`).set(as(other)).send({ kind: 'TRAVEL' }).expect(403);
  });

  it('replays an offline retry instead of creating a duplicate', async () => {
    const { tech, visit } = await setup();
    const srv = app.getHttpServer();
    const body = { kind: 'TRAVEL', at: minutesAgo(10), clientRequestId: 'phone-req-0001' };
    const first = await request(srv).post(`/api/visits/${visit.id}/check-in`).set(as(tech)).send(body).expect(201);
    const again = await request(srv).post(`/api/visits/${visit.id}/check-in`).set(as(tech)).send(body).expect(201);
    expect(again.body.replayed).toBe(true);
    expect(again.body.segment.id).toBe(first.body.segment.id);
    expect(await prisma.timeSegment.count()).toBe(1);
  });

  it('flags, but does not block, an on-site check-in outside the geofence', async () => {
    const { tech, visit } = await setup({ geofence: true });
    const res = await request(app.getHttpServer())
      .post(`/api/visits/${visit.id}/check-in`)
      .set(as(tech))
      .send({ kind: 'ONSITE', latitude: 40.7484, longitude: -73.9857 })
      .expect(201);
    expect(res.body.segment.outsideGeofence).toBe(true);
    expect(res.body.segment.startDistanceMeters).toBeGreaterThan(1000);
    expect(res.body.warnings[0]).toMatch(/flagged for office review/);
  });
});

describe('office check-in for WorkMarket contractors', () => {
  it('lets a dispatcher enter a contractor’s time and records who entered it', async () => {
    const { visit } = await setup({ workerType: 'CONTRACTOR' });
    const res = await request(app.getHttpServer())
      .post(`/api/visits/${visit.id}/check-in`)
      .set(as(dispatcher))
      .send({ kind: 'TRAVEL', channel: 'OFFICE', at: minutesAgo(15) })
      .expect(201);
    expect(res.body.segment.enteredVia).toBe('OFFICE');
    expect(res.body.segment.enteredById).toBe(dispatcher.id);
  });

  it('requires the actual time for office entries', async () => {
    const { visit } = await setup({ workerType: 'CONTRACTOR' });
    await request(app.getHttpServer())
      .post(`/api/visits/${visit.id}/check-in`)
      .set(as(dispatcher))
      .send({ kind: 'TRAVEL', channel: 'OFFICE' })
      .expect(400);
  });

  it('does not let a tech make office entries', async () => {
    const { tech, visit } = await setup();
    await request(app.getHttpServer())
      .post(`/api/visits/${visit.id}/check-in`)
      .set(as(tech))
      .send({ kind: 'TRAVEL', channel: 'OFFICE', at: minutesAgo(5) })
      .expect(403);
  });
});

describe('ServiceChannel outbox', () => {
  it('queues travel (WorkTypeId 2) and on-site (WorkTypeId 1) check-ins against the work order number', async () => {
    const { tech, visit } = await setup({ scPermission: 'XML' });
    const srv = app.getHttpServer();
    await request(srv).post(`/api/visits/${visit.id}/check-in`).set(as(tech)).send({ kind: 'TRAVEL', at: minutesAgo(60) }).expect(201);
    await request(srv).post(`/api/visits/${visit.id}/check-out`).set(as(tech)).send({ kind: 'TRAVEL', at: minutesAgo(40) }).expect(201);
    await request(srv).post(`/api/visits/${visit.id}/check-in`).set(as(tech)).send({ kind: 'ONSITE', at: minutesAgo(40) }).expect(201);
    await request(srv)
      .post(`/api/visits/${visit.id}/check-out`)
      .set(as(tech))
      .send({ kind: 'ONSITE', at: minutesAgo(1), outcome: 'COMPLETED', resolution: 'Done' })
      .expect(201);

    const events = await prisma.integrationEvent.findMany({ orderBy: { createdAt: 'asc' } });
    expect(events).toHaveLength(4);
    expect(events.every((e) => e.status === 'PENDING')).toBe(true);
    const bodies = events.map((e) => (e.payload as { workOrderId: number; body: Record<string, unknown> }));
    expect(bodies.every((b) => b.workOrderId === 88001234)).toBe(true);
    expect(bodies.map((b) => b.body.WorkTypeId)).toEqual([2, 2, 1, 1]);
    expect(bodies[3].body).toMatchObject({ PrimaryStatus: 'Completed', Resolution: 'Done', ActionStatus: 'Complete' });
  });

  it('records the event as failed when a GPS-only client gets an office-entered time', async () => {
    const { visit } = await setup({ scPermission: 'GPS', workerType: 'CONTRACTOR' });
    const res = await request(app.getHttpServer())
      .post(`/api/visits/${visit.id}/check-in`)
      .set(as(dispatcher))
      .send({ kind: 'TRAVEL', channel: 'OFFICE', at: minutesAgo(10) })
      .expect(201);
    expect(res.body.warnings[0]).toMatch(/Not sent to ServiceChannel/);
    const ev = await prisma.integrationEvent.findFirstOrThrow();
    expect(ev.status).toBe('FAILED');
  });

  it('sends nothing for tickets that did not come from ServiceChannel', async () => {
    const { tech, visit } = await setup();
    await request(app.getHttpServer()).post(`/api/visits/${visit.id}/check-in`).set(as(tech)).send({ kind: 'TRAVEL' }).expect(201);
    expect(await prisma.integrationEvent.count()).toBe(0);
  });
});

describe('dispatch board and workers', () => {
  it('lists visits in a date range, plus anyone currently checked in', async () => {
    const { tech, visit, worker, ticket } = await setup();
    const srv = app.getHttpServer();
    await prisma.visit.update({ where: { id: visit.id }, data: { scheduledStart: new Date('2026-12-01T14:00:00Z') } });
    const tomorrow = await request(srv)
      .post(`/api/tickets/${ticket.id}/visits`)
      .set(as(dispatcher))
      .send({ workerId: worker.id, scheduledStart: '2026-12-04T14:00:00Z' })
      .expect(201);

    const day = await request(srv).get('/api/visits?from=2026-12-04T00:00:00Z&to=2026-12-05T00:00:00Z').set(as(dispatcher)).expect(200);
    expect(day.body.map((v: { id: string }) => v.id)).toEqual([tomorrow.body.id]);

    // The Dec 1 visit shows up once its tech is on the road.
    await request(srv).post(`/api/visits/${visit.id}/check-in`).set(as(tech)).send({ kind: 'TRAVEL' }).expect(201);
    const again = await request(srv).get('/api/visits?from=2026-12-04T00:00:00Z&to=2026-12-05T00:00:00Z').set(as(dispatcher)).expect(200);
    expect(again.body.map((v: { id: string }) => v.id).sort()).toEqual([tomorrow.body.id, visit.id].sort());
    expect(again.body[0].ticket.account.name).toBe('Acme Retail');
  });

  it('refuses a range over 31 days', async () => {
    await request(app.getHttpServer()).get('/api/visits?from=2026-01-01&to=2026-03-01').set(as(dispatcher)).expect(400);
  });

  it('adds a WorkMarket contractor and lists workers by type', async () => {
    const srv = app.getHttpServer();
    await request(srv).post('/api/workers').set(as(dispatcher)).send({ name: 'Chris Contractor', type: 'CONTRACTOR', workMarketUserId: 'wm-123' }).expect(201);
    await prisma.worker.create({ data: { name: 'Erin Employee', type: 'EMPLOYEE' } });
    const res = await request(srv).get('/api/workers?type=CONTRACTOR').set(as(dispatcher)).expect(200);
    expect(res.body.map((w: { name: string }) => w.name)).toEqual(['Chris Contractor']);
  });
});
