import { Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { AccountsController } from './accounts/accounts.controller';
import { StaffAuthGuard } from './common/auth';
import { DomainErrorFilter } from './common/errors.filter';
import { PrismaService } from './common/prisma.service';
import { TokenVerifier } from './common/token-verifier';
import { HealthController } from './health.controller';
import { MeController } from './me.controller';
import { RegionsController } from './regions/regions.controller';
import { OneStepGpsController } from './onestepgps/onestepgps.controller';
import { OneStepGpsService } from './onestepgps/onestepgps.service';
import { TicketsController } from './tickets/tickets.controller';
import { VisitsController } from './visits/visits.controller';
import { VisitsService } from './visits/visits.service';
import { WorkersController } from './workers/workers.controller';

@Module({
  controllers: [HealthController, MeController, AccountsController, TicketsController, VisitsController, WorkersController, OneStepGpsController, RegionsController],
  providers: [PrismaService, TokenVerifier, StaffAuthGuard, VisitsService, OneStepGpsService, { provide: APP_FILTER, useClass: DomainErrorFilter }],
})
export class AppModule {}
