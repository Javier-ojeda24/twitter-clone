import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { AuthenticatedRequest } from './session.guard.js';

export const currentUserFactory = (_data: unknown, context: ExecutionContext) =>
  context.switchToHttp().getRequest<AuthenticatedRequest>().user;

/** The user authenticated by SessionGuard. Use only on guarded routes. */
export const CurrentUser = createParamDecorator(currentUserFactory);

export const optionalUserFactory = (_data: unknown, context: ExecutionContext) =>
  context.switchToHttp().getRequest<Partial<AuthenticatedRequest>>().user;

/** The user attached by OptionalSessionGuard, or undefined for anonymous requests. */
export const OptionalUser = createParamDecorator(optionalUserFactory);
