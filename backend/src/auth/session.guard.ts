import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';
import { AuthService, PublicUser } from './auth.service.js';

export const SESSION_COOKIE = 'sid';

export type AuthenticatedRequest = Request & { user: PublicUser; sessionToken: string };

/** Requires a valid, non-expired `sid` session cookie; attaches the user to the request. */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const cookies = (req.cookies ?? {}) as Record<string, unknown>;
    const token = cookies[SESSION_COOKIE];
    if (typeof token !== 'string' || token === '') {
      throw new UnauthorizedException();
    }
    const user = await this.auth.authenticate(token);
    if (!user) {
      throw new UnauthorizedException();
    }
    req.user = user;
    req.sessionToken = token;
    return true;
  }
}
