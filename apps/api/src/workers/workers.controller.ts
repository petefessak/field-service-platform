import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { Roles, StaffAuthGuard } from '../common/auth';
import { PrismaService } from '../common/prisma.service';
import { ZodPipe } from '../common/zod.pipe';

const workerSchema = z.object({
  name: z.string().min(1).max(200),
  email: z.string().email().optional(),
  phone: z.string().max(50).optional(),
  type: z.enum(['EMPLOYEE', 'CONTRACTOR']),
  hourlyRate: z.number().nonnegative().optional(),
  workMarketUserId: z.string().max(100).optional(),
  connecteamUserId: z.string().max(100).optional(),
  serviceChannelUserId: z.number().int().positive().optional(),
});
type WorkerInput = z.infer<typeof workerSchema>;
const updateWorkerSchema = workerSchema.partial().extend({ active: z.boolean().optional() });
type UpdateWorkerInput = z.infer<typeof updateWorkerSchema>;

const listSchema = z.object({
  type: z.enum(['EMPLOYEE', 'CONTRACTOR']).optional(),
  includeInactive: z.enum(['true', 'false']).optional(),
});
type ListInput = z.infer<typeof listSchema>;

/** Field workers: employee techs and WorkMarket contractors. */
@Controller('workers')
@UseGuards(StaffAuthGuard)
export class WorkersController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  list(@Query(new ZodPipe(listSchema)) q: ListInput) {
    return this.prisma.worker.findMany({
      where: { type: q.type, ...(q.includeInactive === 'true' ? {} : { active: true }) },
      orderBy: { name: 'asc' },
    });
  }

  @Post()
  @Roles('DISPATCHER')
  create(@Body(new ZodPipe(workerSchema)) body: WorkerInput) {
    return this.prisma.worker.create({ data: body });
  }

  @Patch(':id')
  @Roles('DISPATCHER')
  update(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(updateWorkerSchema)) body: UpdateWorkerInput) {
    return this.prisma.worker.update({ where: { id }, data: body });
  }
}
