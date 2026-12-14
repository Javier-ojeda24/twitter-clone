import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { PasswordService } from './password.service.js';
import { OptionalSessionGuard } from './optional-session.guard.js';
import { SessionGuard } from './session.guard.js';

@Module({
  controllers: [AuthController],
  providers: [AuthService, PasswordService, SessionGuard, OptionalSessionGuard],
  exports: [PasswordService, AuthService, SessionGuard, OptionalSessionGuard],
})
export class AuthModule {}
