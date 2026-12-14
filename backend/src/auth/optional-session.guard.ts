import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { AuthService } from './auth.service.js';
import { AuthenticatedRequest, SESSION_COOKIE } from './session.guard.js';

/**
 * For public routes that personalise their answer: attaches the user of a valid `sid` session when
 * there is one and otherwise lets the request through anonymously. It never answers 401.
 */
@Injectable()
export class OptionalSessionGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Partial<AuthenticatedRequest>>();
    const token = ((req.cookies ?? {}) as Record<string, unknown>)[SESSION_COOKIE];
    if (typeof token === 'string' && token !== '') {
      const user = await this.auth.authenticate(token);
      if (user) {
        req.user = user;
      }
    }
    return true;
  }
}
