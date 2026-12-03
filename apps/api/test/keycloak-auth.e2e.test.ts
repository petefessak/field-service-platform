/**
 * Sign-in with Keycloak tokens, using a local signing key and JWKS endpoint in place of Keycloak.
 * (A separate smoke test against a real Keycloak container is in test/keycloak-live.smoke.ts.)
 */
import { createServer, Server } from 'http';
import { AddressInfo } from 'net';
import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { exportJWK, generateKeyPair, JWK, KeyLike, SignJWT } from 'jose';
import request from 'supertest';
import { makeApp, makeStaff, resetDb } from './helpers';

let app: INestApplication;
let prisma: PrismaClient;
let jwksServer: Server;
let privateKey: KeyLike;
let issuer: string;
let otherKey: KeyLike;

async function token(claims: Record<string, unknown>, opts: { key?: KeyLike; aud?: string; exp?: string; iss?: string } = {}) {
  return new SignJWT(claims)
    .setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
    .setIssuer(opts.iss ?? issuer)
    .setAudience(opts.aud ?? 'platform-api')
    .setIssuedAt()
    .setExpirationTime(opts.exp ?? '5m')
    .sign(opts.key ?? privateKey);
}

beforeAll(async () => {
  const pair = await generateKeyPair('RS256');
  privateKey = pair.privateKey;
  otherKey = (await generateKeyPair('RS256')).privateKey;
  const jwk: JWK = { ...(await exportJWK(pair.publicKey)), kid: 'test-key', alg: 'RS256', use: 'sig' };
  jwksServer = createServer((_, res) => {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ keys: [jwk] }));
  });
  await new Promise<void>((r) => jwksServer.listen(0, '127.0.0.1', r));
  const port = (jwksServer.address() as AddressInfo).port;
  issuer = 'http://keycloak.test/realms/staff';
  process.env.KEYCLOAK_ISSUER = issuer;
  process.env.KEYCLOAK_JWKS_URL = `http://127.0.0.1:${port}/certs`;

  ({ app, prisma } = await makeApp());
  process.env.AUTH_MODE = 'keycloak';
});

afterAll(async () => {
  process.env.AUTH_MODE = 'dev';
  await prisma.$disconnect();
  await app.close();
  jwksServer.close();
});

beforeEach(() => resetDb(prisma));

const me = (bearer?: string) => {
  const r = request(app.getHttpServer()).get('/api/me');
  return bearer ? r.set('authorization', `Bearer ${bearer}`) : r;
};

describe('Keycloak sign-in', () => {
  it('accepts a valid token for a known staff member', async () => {
    const staff = await makeStaff(prisma, 'DISPATCHER');
    const res = await me(await token({ sub: staff.identitySubject })).expect(200);
    expect(res.body).toMatchObject({ id: staff.id, role: 'DISPATCHER' });
  });

  it('links an invited email on first sign-in, then recognises the subject after that', async () => {
    const invited = await prisma.staffUser.create({ data: { email: 'pat@example.test', name: 'Pat', role: 'BILLING' } });
    const t = await token({ sub: 'kc-new-subject', email: 'Pat@Example.test', email_verified: true });
    await me(t).expect(200);
    expect((await prisma.staffUser.findUniqueOrThrow({ where: { id: invited.id } })).identitySubject).toBe('kc-new-subject');
    await me(await token({ sub: 'kc-new-subject' })).expect(200);
  });

  it('refuses someone who has a Keycloak account but was never invited', async () => {
    const res = await me(await token({ sub: 'stranger', email: 'stranger@example.test', email_verified: true })).expect(403);
    expect(res.body.message).toMatch(/not been given access/);
  });

  it('refuses first sign-in with an unverified email', async () => {
    await prisma.staffUser.create({ data: { email: 'lee@example.test', name: 'Lee', role: 'TECH' } });
    await me(await token({ sub: 'kc-lee', email: 'lee@example.test', email_verified: false })).expect(403);
  });

  it('does not let a second Keycloak account take over an already-linked email', async () => {
    const staff = await makeStaff(prisma, 'ADMIN');
    await me(await token({ sub: 'kc-imposter', email: staff.email, email_verified: true })).expect(403);
  });

  it('refuses inactive staff', async () => {
    const staff = await makeStaff(prisma, 'TECH');
    await prisma.staffUser.update({ where: { id: staff.id }, data: { active: false } });
    await me(await token({ sub: staff.identitySubject })).expect(403);
  });

  it.each([
    ['no token', undefined],
    ['garbage', 'not-a-jwt'],
  ])('refuses %s', async (_, bearer) => {
    await me(bearer).expect(401);
  });

  it('refuses a token signed by a different key', async () => {
    const staff = await makeStaff(prisma, 'TECH');
    await me(await token({ sub: staff.identitySubject }, { key: otherKey })).expect(401);
  });

  it('refuses a token for another audience', async () => {
    const staff = await makeStaff(prisma, 'TECH');
    await me(await token({ sub: staff.identitySubject }, { aud: 'some-other-app' })).expect(401);
  });

  it('refuses a token from another issuer', async () => {
    const staff = await makeStaff(prisma, 'TECH');
    await me(await token({ sub: staff.identitySubject }, { iss: 'http://evil.test/realms/staff' })).expect(401);
  });

  it('refuses an expired token', async () => {
    const staff = await makeStaff(prisma, 'TECH');
    const expired = await new SignJWT({ sub: staff.identitySubject! })
      .setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
      .setIssuer(issuer)
      .setAudience('platform-api')
      .setIssuedAt(Math.floor(Date.now() / 1000) - 3600)
      .setExpirationTime(Math.floor(Date.now() / 1000) - 600)
      .sign(privateKey);
    await me(expired).expect(401);
  });

  it('ignores the dev x-staff-id header outside dev mode', async () => {
    const staff = await makeStaff(prisma, 'ADMIN');
    await request(app.getHttpServer()).get('/api/me').set('x-staff-id', staff.id).expect(401);
  });

  it('still enforces roles with a valid token', async () => {
    const staff = await makeStaff(prisma, 'READ_ONLY');
    await request(app.getHttpServer())
      .post('/api/accounts')
      .set('authorization', `Bearer ${await token({ sub: staff.identitySubject })}`)
      .send({ name: 'X' })
      .expect(403);
  });
});
