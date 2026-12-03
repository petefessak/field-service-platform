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
import { InvalidTokenError, TokenVerifier } from './token-verifier';

/**
 * Staff authentication.
 *
 * AUTH_MODE=keycloak (the default): requests carry `Authorization: Bearer <access token>` from the
 * Keycloak "staff" realm. The token is verified, then matched to a staff record:
 *   1. by its subject, if this person has signed in before;
 *   2. otherwise by verified email, if an admin has invited that email and it is not yet linked.
 * Nobody gets in just by having a Keycloak account: there must be an active staff record.
 * Roles come from the staff record, so access is managed in the platform's own admin screens.
 *
 * AUTH_MODE=dev: accepts an `x-staff-id` header instead, for local work and tests only.
 */
export const ROLES_KEY = 'roles';
export const Roles = (...roles: StaffRole[]) => SetMetadata(ROLES_KEY, roles);

@Injectable()
export class StaffAuthGuard implements CanActivate {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reflector: Reflector,
    private readonly tokens: TokenVerifier,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest();
    const mode = process.env.AUTH_MODE ?? 'keycloak';
    const user = mode === 'dev' ? await this.fromDevHeader(req) : await this.fromBearerToken(req);
    if (!user.active) throw new ForbiddenException('This staff account is inactive.');

    const roles = this.reflector.getAllAndOverride<StaffRole[] | undefined>(ROLES_KEY, [ctx.getHandler(), ctx.getClass()]);
    if (roles && roles.length && user.role !== 'ADMIN' && !roles.includes(user.role)) {
      throw new ForbiddenException(`Requires one of: ${roles.join(', ')}.`);
    }
    req.staff = user;
    return true;
  }

  private async fromDevHeader(req: { headers: Record<string, unknown> }): Promise<StaffUser> {
    const id = req.headers['x-staff-id'];
    if (typeof id !== 'string' || !id) throw new UnauthorizedException('Missing x-staff-id header.');
    const user = await this.prisma.staffUser.findUnique({ where: { id } });
    if (!user) throw new UnauthorizedException('Unknown staff user.');
    return user;
  }

  private async fromBearerToken(req: { headers: Record<string, unknown> }): Promise<StaffUser> {
    const header = req.headers['authorization'];
    const match = typeof header === 'string' ? /^Bearer\s+(.+)$/i.exec(header) : null;
    if (!match) throw new UnauthorizedException('Sign in required.');

    let identity;
    try {
      identity = await this.tokens.verify(match[1]);
    } catch (e) {
      if (e instanceof InvalidTokenError) throw new UnauthorizedException(e.message);
      throw e;
    }

    const known = await this.prisma.staffUser.findUnique({ where: { identitySubject: identity.subject } });
    if (known) return known;

    if (!identity.email || !identity.emailVerified) {
      throw new ForbiddenException('Your email address must be verified before you can sign in.');
    }
    // First sign-in: link to the invited staff record with this email, if it is not linked yet.
    const linked = await this.prisma.staffUser.updateMany({
      where: { email: { equals: identity.email, mode: 'insensitive' }, identitySubject: null },
      data: { identitySubject: identity.subject },
    });
    if (linked.count === 1) {
      return this.prisma.staffUser.findUniqueOrThrow({ where: { identitySubject: identity.subject } });
    }
    throw new ForbiddenException('You have not been given access. Ask an administrator to invite you.');
  }
}

export const CurrentStaff = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): StaffUser => ctx.switchToHttp().getRequest().staff,
);
