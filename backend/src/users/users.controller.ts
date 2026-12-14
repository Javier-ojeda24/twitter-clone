import { Body, Controller, Get, Param, Patch, UseGuards } from '@nestjs/common';
import type { PublicUser } from '../auth/auth.service.js';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { SessionGuard } from '../auth/session.guard.js';
import { UpdateProfileDto } from './dto/update-profile.dto.js';
import { UsersService } from './users.service.js';
import type { PublicProfile } from './users.service.js';

@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Patch('me')
  @UseGuards(SessionGuard)
  updateMe(@CurrentUser() user: PublicUser, @Body() dto: UpdateProfileDto): Promise<PublicUser> {
    return this.users.updateProfile(user.id, dto);
  }

  @Get(':username')
  getProfile(@Param('username') username: string): Promise<PublicProfile> {
    return this.users.getPublicProfile(username);
  }
}
