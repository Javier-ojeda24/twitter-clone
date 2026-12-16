import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { LoginRateLimiter } from './login-rate-limiter.js';
import { PasswordService } from './password.service.js';
import { OptionalSessionGuard } from './optional-session.guard.js';
import { SessionEvents } from './session-events.js';
import { SessionGuard } from './session.guard.js';

@Module({
  controllers: [AuthController],
  providers: [AuthService, LoginRateLimiter, SessionEvents, PasswordService, SessionGuard, OptionalSessionGuard],
  exports: [PasswordService, AuthService, SessionEvents, SessionGuard, OptionalSessionGuard],
})
export class AuthModule {}
