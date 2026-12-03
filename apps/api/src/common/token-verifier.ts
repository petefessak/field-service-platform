import { Injectable } from '@nestjs/common';
import { createRemoteJWKSet, JWTPayload, jwtVerify } from 'jose';

export interface VerifiedIdentity {
  subject: string;
  email?: string;
  emailVerified: boolean;
  name?: string;
}

export class InvalidTokenError extends Error {}

/**
 * Verifies Keycloak access tokens (signed JWTs) against the realm's published signing keys.
 *
 * Config:
 *   KEYCLOAK_ISSUER    e.g. http://localhost:8080/realms/staff  (must match the token's iss exactly)
 *   KEYCLOAK_AUDIENCE  defaults to platform-api                  (the realm adds it to office and mobile tokens)
 *   KEYCLOAK_JWKS_URL  optional; defaults to {issuer}/protocol/openid-connect/certs
 */
@Injectable()
export class TokenVerifier {
  private jwks?: ReturnType<typeof createRemoteJWKSet>;
  private jwksUrl?: string;

  async verify(token: string): Promise<VerifiedIdentity> {
    const issuer = process.env.KEYCLOAK_ISSUER;
    if (!issuer) throw new InvalidTokenError('Sign-in is not configured (KEYCLOAK_ISSUER missing).');
    const audience = process.env.KEYCLOAK_AUDIENCE ?? 'platform-api';
    const url = process.env.KEYCLOAK_JWKS_URL ?? `${issuer.replace(/\/$/, '')}/protocol/openid-connect/certs`;
    if (!this.jwks || this.jwksUrl !== url) {
      this.jwks = createRemoteJWKSet(new URL(url), { cooldownDuration: 30_000 });
      this.jwksUrl = url;
    }

    let payload: JWTPayload;
    try {
      ({ payload } = await jwtVerify(token, this.jwks, {
        issuer,
        audience,
        algorithms: ['RS256', 'PS256', 'ES256'],
        clockTolerance: 30,
      }));
    } catch (e) {
      throw new InvalidTokenError(`Invalid sign-in token: ${(e as Error).message}`);
    }
    if (!payload.sub) throw new InvalidTokenError('Sign-in token has no subject.');
    return {
      subject: payload.sub,
      email: typeof payload.email === 'string' ? payload.email.toLowerCase() : undefined,
      emailVerified: payload.email_verified === true,
      name: typeof payload.name === 'string' ? payload.name : undefined,
    };
  }
}
