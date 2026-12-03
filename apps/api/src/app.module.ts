import { Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { AccountsController } from './accounts/accounts.controller';
import { StaffAuthGuard } from './common/auth';
import { DomainErrorFilter } from './common/errors.filter';
import { PrismaService } from './common/prisma.service';
import { HealthController } from './health.controller';
import { TicketsController } from './tickets/tickets.controller';
import { VisitsController } from './visits/visits.controller';
import { VisitsService } from './visits/visits.service';

@Module({
  controllers: [HealthController, AccountsController, TicketsController, VisitsController],
  providers: [PrismaService, StaffAuthGuard, VisitsService, { provide: APP_FILTER, useClass: DomainErrorFilter }],
})
export class AppModule {}
