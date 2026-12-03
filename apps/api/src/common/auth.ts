import {
  CanActivate,
  createParamDecorator,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { StaffRole, StaffUser } from '@prisma/client';
import { PrismaService } from './prisma.service';

/**
 * Phase 1 authentication.
 *
 * Production will verify a Keycloak-issued JWT (OpenID Connect) and look the staff user up by its
 * subject claim. Until Keycloak is set up, AUTH_MODE=dev accepts an `x-staff-id` header so the API
 * can be exercised locally and in tests. Any other AUTH_MODE rejects every request, so the dev
 * shortcut can never be left on by accident.
 */
export const ROLES_KEY = 'roles';
export const Roles = (...roles: StaffRole[]) => SetMetadata(ROLES_KEY, roles);

@Injectable()
export class StaffAuthGuard implements CanActivate {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest();
    if (process.env.AUTH_MODE !== 'dev') {
      throw new UnauthorizedException('Sign-in is not configured yet (Keycloak pending).');
    }
    const id = req.headers['x-staff-id'];
    if (typeof id !== 'string' || !id) throw new UnauthorizedException('Missing x-staff-id header.');
    const user = await this.prisma.staffUser.findUnique({ where: { id } });
    if (!user || !user.active) throw new UnauthorizedException('Unknown or inactive staff user.');

    const roles = this.reflector.getAllAndOverride<StaffRole[] | undefined>(ROLES_KEY, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    if (roles && roles.length && user.role !== 'ADMIN' && !roles.includes(user.role)) {
      throw new ForbiddenException(`Requires one of: ${roles.join(', ')}.`);
    }
    req.staff = user;
    return true;
  }
}

export const CurrentStaff = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): StaffUser => ctx.switchToHttp().getRequest().staff,
);
