import { Controller, Get, UseGuards } from '@nestjs/common';
import { StaffUser } from '@prisma/client';
import { CurrentStaff, StaffAuthGuard } from './common/auth';

/** Who am I: used by the office app and mobile app right after sign-in. */
@Controller('me')
@UseGuards(StaffAuthGuard)
export class MeController {
  @Get()
  me(@CurrentStaff() staff: StaffUser) {
    const { id, email, name, role, workerId } = staff;
    return { id, email, name, role, workerId };
  }
}
