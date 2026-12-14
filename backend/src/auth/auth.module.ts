import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { PasswordService } from './password.service.js';
import { SessionGuard } from './session.guard.js';

@Module({
  controllers: [AuthController],
  providers: [AuthService, PasswordService, SessionGuard],
  exports: [PasswordService, AuthService, SessionGuard],
})
export class AuthModule {}
