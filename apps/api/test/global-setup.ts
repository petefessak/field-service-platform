import { execSync } from 'child_process';

export default function globalSetup() {
  process.env.DATABASE_URL =
    process.env.TEST_DATABASE_URL ?? 'postgresql://postgres@localhost:5432/platform_test?schema=public&host=/tmp';
  execSync('npx prisma migrate deploy', { stdio: 'ignore', env: process.env });
}
