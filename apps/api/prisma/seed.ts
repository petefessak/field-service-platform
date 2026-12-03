/* Local demo data: one admin, one dispatcher, one tech, the two labor items, and a sample client. */
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  await prisma.item.upsert({
    where: { code: 'TRAVEL' },
    update: {},
    create: { code: 'TRAVEL', name: 'Travel time', group: 'LABOR', unitPrice: 65, unitIsHour: true },
  });
  await prisma.item.upsert({
    where: { code: 'LABOR' },
    update: {},
    create: { code: 'LABOR', name: 'On-site labor', group: 'LABOR', unitPrice: 95, unitIsHour: true },
  });
  const tech = await prisma.worker.create({ data: { name: 'Demo Tech', type: 'EMPLOYEE' } });
  const users = [
    { identitySubject: 'dev-admin', email: 'admin@example.test', name: 'Demo Admin', role: 'ADMIN' as const },
    { identitySubject: 'dev-dispatch', email: 'dispatch@example.test', name: 'Demo Dispatcher', role: 'DISPATCHER' as const },
    { identitySubject: 'dev-tech', email: 'tech@example.test', name: 'Demo Tech', role: 'TECH' as const, workerId: tech.id },
  ];
  for (const u of users) {
    const user = await prisma.staffUser.upsert({ where: { email: u.email }, update: {}, create: u });
    console.log(`${u.role.padEnd(10)} x-staff-id: ${user.id}`);
  }
  const account = await prisma.account.create({ data: { name: 'Demo Client', serviceChannelPermission: 'XML' } });
  await prisma.contract.create({ data: { accountId: account.id, name: 'Global', type: 'GLOBAL', startDate: new Date() } });
  await prisma.site.create({
    data: { accountId: account.id, name: 'Demo Site', latitude: 40.758, longitude: -73.9855, geofenceEnabled: true },
  });
}

main().finally(() => prisma.$disconnect());
