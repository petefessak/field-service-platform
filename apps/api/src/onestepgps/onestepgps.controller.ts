import { Body, Controller, Get, HttpException, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { Roles, StaffAuthGuard } from '../common/auth';
import { PrismaService } from '../common/prisma.service';
import { ZodPipe } from '../common/zod.pipe';
import { OneStepError } from './onestepgps.client';
import { OneStepGpsService } from './onestepgps.service';

const assignSchema = z.object({ workerId: z.string().uuid().nullable() });
type AssignInput = z.infer<typeof assignSchema>;

@Controller()
@UseGuards(StaffAuthGuard)
export class OneStepGpsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly gps: OneStepGpsService,
  ) {}

  @Get('vehicles')
  list() {
    return this.prisma.vehicle.findMany({
      orderBy: { name: 'asc' },
      include: { worker: { select: { id: true, name: true, type: true } } },
    });
  }

  /** Assign a truck to a tech (or unassign with null). A tech has at most one truck. */
  @Patch('vehicles/:id')
  @Roles('DISPATCHER')
  assign(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(assignSchema)) body: AssignInput) {
    return this.prisma.$transaction(async (tx) => {
      if (body.workerId) await tx.vehicle.updateMany({ where: { workerId: body.workerId, NOT: { id } }, data: { workerId: null } });
      return tx.vehicle.update({
        where: { id },
        data: { workerId: body.workerId },
        include: { worker: { select: { id: true, name: true, type: true } } },
      });
    });
  }

  /** Techs ranked by how close their truck is to the ticket's site, with what each is doing now. */
  @Get('tickets/:id/nearest-techs')
  async nearest(@Param('id', ParseUUIDPipe) id: string) {
    const r = await this.gps.nearestTechs(id);
    if (!r) throw new HttpException({ code: 'NO_SITE_LOCATION', message: "This ticket's site has no map point (latitude and longitude), so distances can't be worked out." }, 409);
    return r;
  }

  @Get('integrations/onestepgps')
  status() {
    return this.gps.status();
  }

  @Post('integrations/onestepgps/sync')
  @Roles('DISPATCHER')
  async syncNow() {
    if (!this.gps.config) throw new HttpException({ code: 'NOT_CONFIGURED', message: 'OneStep GPS is not set up on the server (ONESTEPGPS_API_KEY).' }, 409);
    try {
      return await this.gps.sync();
    } catch (e) {
      if (e instanceof OneStepError) throw new HttpException({ code: 'ONESTEPGPS_ERROR', message: e.message }, 502);
      throw e;
    }
  }
}
