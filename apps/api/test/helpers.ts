import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient, StaffRole } from '@prisma/client';
import { AppModule } from '../src/app.module';

export const TEST_DB =
  process.env.TEST_DATABASE_URL ?? 'postgresql://postgres@localhost:5432/platform_test?schema=public&host=/tmp';

export async function makeApp(): Promise<{ app: INestApplication; prisma: PrismaClient }> {
  process.env.DATABASE_URL = TEST_DB;
  process.env.AUTH_MODE = process.env.AUTH_MODE === 'keycloak' ? 'keycloak' : 'dev';
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication();
  app.setGlobalPrefix('api');
  await app.init();
  const prisma = new PrismaClient({ datasources: { db: { url: TEST_DB } } });
  return { app, prisma };
}

export async function resetDb(prisma: PrismaClient) {
  const tables = await prisma.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  await prisma.$executeRawUnsafe(
    `TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`,
  );
}

export async function makeStaff(prisma: PrismaClient, role: StaffRole, workerId?: string) {
  const n = Math.random().toString(36).slice(2, 8);
  return prisma.staffUser.create({
    data: { identitySubject: `sub-${n}`, email: `${n}@example.test`, name: `${role} ${n}`, role, workerId },
  });
}
