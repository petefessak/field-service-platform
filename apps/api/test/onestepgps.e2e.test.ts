import { INestApplication } from '@nestjs/common';
import { PrismaClient, StaffUser } from '@prisma/client';
import request from 'supertest';
import { parseDevices } from '../src/onestepgps/onestepgps.client';
import { OneStepGpsService } from '../src/onestepgps/onestepgps.service';
import { makeApp, makeStaff, resetDb } from './helpers';

let app: INestApplication;
let prisma: PrismaClient;
let gps: OneStepGpsService;
let dispatcher: StaffUser;
let calls: string[];
let reply: () => Response;

const KEY = 'test-key-123';
const as = (u: StaffUser) => ({ 'x-staff-id': u.id });
const ago = (m: number) => new Date(Date.now() - m * 60_000);
const SITE = { lat: 40.758, lng: -73.9855 };

const device = (id: string, name: string, lat: number, lng: number, at: Date, speed = 0) => ({
  device_id: id,
  display_name: name,
  active_state: 'active',
  latest_device_point: { lat, lng, speed, angle: 90, dt_tracker: at.toISOString() },
});
const ok = (devices: unknown[]) => () => new Response(JSON.stringify({ result_list: devices }), { status: 200 });

beforeAll(async () => {
  ({ app, prisma } = await makeApp());
  gps = app.get(OneStepGpsService);
  gps.fetchImpl = (async (url: string) => {
    calls.push(String(url));
    return reply();
  }) as typeof fetch;
});
afterAll(async () => {
  delete process.env.ONESTEPGPS_API_KEY;
  await prisma.$disconnect();
  await app.close();
});
beforeEach(async () => {
  await resetDb(prisma);
  process.env.ONESTEPGPS_API_KEY = KEY;
  calls = [];
  dispatcher = await makeStaff(prisma, 'DISPATCHER');
  await prisma.item.createMany({
    data: [
      { code: 'TRAVEL', name: 'Travel time', group: 'LABOR', unitPrice: 65, unitIsHour: true },
      { code: 'LABOR', name: 'On-site labor', group: 'LABOR', unitPrice: 95, unitIsHour: true },
    ],
  });
});

describe('parseDevices', () => {
  it('reads the device list and skips unusable positions', () => {
    const at = new Date('2026-12-03T15:00:00Z');
    const out = parseDevices({
      result_list: [
        device('a', 'Truck 1', 40.7, -73.9, at, 31),
        { device_id: 'b', display_name: 'Truck 2', latest_device_point: { lat: 0, lng: 0, dt_tracker: at.toISOString() } },
        { device_id: 'c', active_state: 'inactive' },
        { display_name: 'no id' },
      ],
    });
    expect(out).toHaveLength(3);
    expect(out[0]).toMatchObject({ externalId: 'a', name: 'Truck 1', point: { lat: 40.7, lng: -73.9, speed: 31, heading: 90 } });
    expect(out[0].point?.reportedAt.toISOString()).toBe(at.toISOString());
    expect(out[1].point).toBeNull();
    expect(out[2]).toMatchObject({ name: 'c', active: false, point: null });
  });
  it('rejects a body without a list', () => {
    expect(() => parseDevices({ error: 'x' })).toThrow('without a device list');
  });
});

describe('sync', () => {
  it('stores trucks and their positions once per report', async () => {
    const t = ago(3);
    reply = ok([device('dev-1', 'Truck 1', 40.75, -73.98, t, 25), device('dev-2', 'Truck 2', 40.6, -73.9, t)]);
    const srv = app.getHttpServer();
    const r1 = await request(srv).post('/api/integrations/onestepgps/sync').set(as(dispatcher)).expect(201);
    expect(r1.body).toMatchObject({ vehicles: 2, newPoints: 2 });
    expect(calls[0]).toContain('/device?latest_point=true');
    expect(calls[0]).toContain(`api-key=${KEY}`);

    // Same report again: nothing new.
    const r2 = await request(srv).post('/api/integrations/onestepgps/sync').set(as(dispatcher)).expect(201);
    expect(r2.body.newPoints).toBe(0);

    const list = await request(srv).get('/api/vehicles').set(as(dispatcher)).expect(200);
    expect(list.body.map((v: { name: string }) => v.name)).toEqual(['Truck 1', 'Truck 2']);
    expect(list.body[0]).toMatchObject({ externalId: 'dev-1', lastSpeed: 25, lastLatitude: 40.75 });

    const status = await request(srv).get('/api/integrations/onestepgps').set(as(dispatcher)).expect(200);
    expect(status.body).toMatchObject({ configured: true, lastError: null, lastResult: { vehicles: 2 } });
  });

  it('reports a refused key without echoing it', async () => {
    reply = () => new Response('nope', { status: 401 });
    const r = await request(app.getHttpServer()).post('/api/integrations/onestepgps/sync').set(as(dispatcher)).expect(502);
    expect(r.body.message).toContain('refused the API key');
    expect(JSON.stringify(r.body)).not.toContain(KEY);
  });

  it('says when it is not set up', async () => {
    delete process.env.ONESTEPGPS_API_KEY;
    const r = await request(app.getHttpServer()).post('/api/integrations/onestepgps/sync').set(as(dispatcher)).expect(409);
    expect(r.body.code).toBe('NOT_CONFIGURED');
  });

  it('only dispatchers can sync or assign', async () => {
    const tech = await makeStaff(prisma, 'TECH');
    await request(app.getHttpServer()).post('/api/integrations/onestepgps/sync').set(as(tech)).expect(403);
  });
});

describe('assigning trucks', () => {
  it('gives each tech at most one truck', async () => {
    reply = ok([device('dev-1', 'Truck 1', 40.75, -73.98, ago(1)), device('dev-2', 'Truck 2', 40.6, -73.9, ago(1))]);
    await gps.sync();
    const [v1, v2] = await prisma.vehicle.findMany({ orderBy: { name: 'asc' } });
    const w = await prisma.worker.create({ data: { name: 'Sam Tech', type: 'EMPLOYEE' } });
    const srv = app.getHttpServer();
    await request(srv).patch(`/api/vehicles/${v1.id}`).set(as(dispatcher)).send({ workerId: w.id }).expect(200);
    const moved = await request(srv).patch(`/api/vehicles/${v2.id}`).set(as(dispatcher)).send({ workerId: w.id }).expect(200);
    expect(moved.body.worker.name).toBe('Sam Tech');
    expect((await prisma.vehicle.findUnique({ where: { id: v1.id } }))?.workerId).toBeNull();
    await request(srv).patch(`/api/vehicles/${v2.id}`).set(as(dispatcher)).send({ workerId: null }).expect(200);
  });
});

describe('office check-in uses the truck GPS', () => {
  async function setup(truckAt: { lat: number; lng: number; minutesAgo: number } | null) {
    const srv = app.getHttpServer();
    const account = await request(srv).post('/api/accounts').set(as(dispatcher)).send({ name: 'Acme' }).expect(201);
    const site = await request(srv)
      .post(`/api/accounts/${account.body.id}/sites`)
      .set(as(dispatcher))
      .send({ name: 'Store 114', latitude: SITE.lat, longitude: SITE.lng, geofenceEnabled: true, geofenceRadiusMeters: 200 })
      .expect(201);
    const ticket = await request(srv).post('/api/tickets').set(as(dispatcher)).send({ accountId: account.body.id, siteId: site.body.id, title: 'Cooler' }).expect(201);
    const worker = await prisma.worker.create({ data: { name: 'Sam Tech', type: 'EMPLOYEE' } });
    if (truckAt) {
      reply = ok([device('dev-1', 'Truck 7', truckAt.lat, truckAt.lng, ago(truckAt.minutesAgo))]);
      await gps.sync();
      await prisma.vehicle.update({ where: { externalId: 'dev-1' }, data: { workerId: worker.id } });
    }
    const visit = await request(srv).post(`/api/tickets/${ticket.body.id}/visits`).set(as(dispatcher)).send({ workerId: worker.id }).expect(201);
    return visit.body.id as string;
  }
  const checkIn = (visitId: string, minutesAgo: number) =>
    request(app.getHttpServer())
      .post(`/api/visits/${visitId}/check-in`)
      .set(as(dispatcher))
      .send({ kind: 'ONSITE', channel: 'OFFICE', at: ago(minutesAgo).toISOString() })
      .expect(201);

  it('does not flag when the truck was at the site', async () => {
    const visitId = await setup({ lat: 40.7581, lng: -73.9856, minutesAgo: 12 });
    const r = await checkIn(visitId, 10);
    expect(r.body.warnings).toEqual([]);
    const seg = await prisma.timeSegment.findFirstOrThrow({ where: { visitId } });
    expect(seg).toMatchObject({ outsideGeofence: false, startLocationSource: 'VEHICLE' });
    expect(seg.startDistanceMeters).toBeLessThan(50);
  });

  it('flags with the distance when the truck was elsewhere', async () => {
    const visitId = await setup({ lat: 40.7, lng: -73.9, minutesAgo: 10 });
    const r = await checkIn(visitId, 10);
    expect(r.body.warnings[0]).toMatch(/m from the site \(truck Truck 7 GPS\); flagged/);
    const seg = await prisma.timeSegment.findFirstOrThrow({ where: { visitId } });
    expect(seg.outsideGeofence).toBe(true);
  });

  it('still flags when no truck position is close enough in time', async () => {
    const visitId = await setup({ lat: SITE.lat, lng: SITE.lng, minutesAgo: 30 });
    const r = await checkIn(visitId, 10);
    expect(r.body.warnings[0]).toContain('no phone or truck location');
  });
});

describe('nearest techs for a new call', () => {
  it('ranks available techs by truck distance and shows who is busy', async () => {
    const srv = app.getHttpServer();
    const account = await request(srv).post('/api/accounts').set(as(dispatcher)).send({ name: 'Acme' }).expect(201);
    const mkSite = (name: string, lat: number, lng: number) =>
      request(srv).post(`/api/accounts/${account.body.id}/sites`).set(as(dispatcher)).send({ name, latitude: lat, longitude: lng }).expect(201);
    const site = await mkSite('Store 114', SITE.lat, SITE.lng);
    const other = await mkSite('Store 9', 40.75, -73.99);
    const newCall = await request(srv).post('/api/tickets').set(as(dispatcher)).send({ accountId: account.body.id, siteId: site.body.id, title: 'No heat' }).expect(201);
    const busyJob = await request(srv).post('/api/tickets').set(as(dispatcher)).send({ accountId: account.body.id, siteId: other.body.id, title: 'Leak' }).expect(201);

    const [near, far, busy, stale] = await Promise.all(
      ['Near Nick', 'Far Fran', 'Busy Bo', 'Stale Sue'].map((name) => prisma.worker.create({ data: { name, type: 'EMPLOYEE' } })),
    );
    reply = ok([
      device('d-near', 'Truck 1', 40.765, -73.98, ago(1)), // about 0.6 mi
      device('d-far', 'Truck 2', 40.85, -73.9, ago(1)), // about 7.8 mi
      device('d-busy', 'Truck 3', 40.7585, -73.9856, ago(1)), // at the site, but on another job
      device('d-stale', 'Truck 4', 40.758, -73.9855, ago(90)), // at the site, position 90 min old
    ]);
    await gps.sync();
    for (const [ext, w] of [['d-near', near], ['d-far', far], ['d-busy', busy], ['d-stale', stale]] as const) {
      await prisma.vehicle.update({ where: { externalId: ext }, data: { workerId: w.id } });
    }
    const v = await request(srv).post(`/api/tickets/${busyJob.body.id}/visits`).set(as(dispatcher)).send({ workerId: busy.id }).expect(201);
    await request(srv).post(`/api/visits/${v.body.id}/check-in`).set(as(dispatcher)).send({ kind: 'ONSITE', channel: 'OFFICE', at: ago(20).toISOString() }).expect(201);
    await request(srv).post(`/api/tickets/${busyJob.body.id}/visits`).set(as(dispatcher)).send({ workerId: far.id, scheduledStart: new Date(Date.now() + 2 * 3_600_000).toISOString() }).expect(201);

    const r = await request(srv).get(`/api/tickets/${newCall.body.id}/nearest-techs`).set(as(dispatcher)).expect(200);
    expect(r.body.techs.map((t: { worker: { name: string } }) => t.worker.name)).toEqual(['Near Nick', 'Far Fran', 'Busy Bo', 'Stale Sue']);
    const [n, f, b, s] = r.body.techs;
    expect(n).toMatchObject({ status: 'AVAILABLE', stale: false, upcoming: 0 });
    expect(n.miles).toBeGreaterThan(0.3);
    expect(n.miles).toBeLessThan(1);
    expect(n.etaMinutes).toBeGreaterThanOrEqual(1);
    expect(f).toMatchObject({ status: 'AVAILABLE', upcoming: 1 });
    expect(f.miles).toBeGreaterThan(n.miles);
    expect(b).toMatchObject({ status: 'ON_SITE', currentJob: { title: 'Leak' } });
    expect(s.stale).toBe(true);
  });

  it('explains when the site has no map point', async () => {
    const srv = app.getHttpServer();
    const account = await request(srv).post('/api/accounts').set(as(dispatcher)).send({ name: 'Acme' }).expect(201);
    const t = await request(srv).post('/api/tickets').set(as(dispatcher)).send({ accountId: account.body.id, title: 'No site' }).expect(201);
    const r = await request(srv).get(`/api/tickets/${t.body.id}/nearest-techs`).set(as(dispatcher)).expect(409);
    expect(r.body.code).toBe('NO_SITE_LOCATION');
  });
});
