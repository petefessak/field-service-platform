import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { Roles, StaffAuthGuard } from '../common/auth';
import { PrismaService } from '../common/prisma.service';
import { ZodPipe } from '../common/zod.pipe';

const createSchema = z.object({ name: z.string().trim().min(1).max(100), sortOrder: z.number().int().optional() });
const updateSchema = createSchema.partial().extend({ active: z.boolean().optional() });
const listSchema = z.object({ includeInactive: z.enum(['true', 'false']).optional() });

/** The region pick list for sites (Midwest, East Coast, ...). */
@Controller('regions')
@UseGuards(StaffAuthGuard)
export class RegionsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  list(@Query(new ZodPipe(listSchema)) q: z.infer<typeof listSchema>) {
    return this.prisma.region.findMany({
      where: q.includeInactive === 'true' ? {} : { active: true },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      include: { _count: { select: { sites: true } } },
    });
  }

  @Post()
  @Roles('DISPATCHER', 'BILLING')
  create(@Body(new ZodPipe(createSchema)) body: z.infer<typeof createSchema>) {
    return this.prisma.region.create({ data: body });
  }

  /** Rename, reorder or turn off. A region is never deleted, so old sites keep it. */
  @Patch(':id')
  @Roles('DISPATCHER', 'BILLING')
  update(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(updateSchema)) body: z.infer<typeof updateSchema>) {
    return this.prisma.region.update({ where: { id }, data: body });
  }
}
