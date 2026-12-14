import { Body, Controller, Get, Param, Patch, UseGuards } from '@nestjs/common';
import type { PublicUser } from '../auth/auth.service.js';
import { CurrentUser, OptionalUser } from '../auth/current-user.decorator.js';
import { OptionalSessionGuard } from '../auth/optional-session.guard.js';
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

  /** Public: an invalid or missing session is anonymous (isFollowing false), never a 401. */
  @Get(':username')
  @UseGuards(OptionalSessionGuard)
  getProfile(
    @Param('username') username: string,
    @OptionalUser() viewer: PublicUser | undefined,
  ): Promise<PublicProfile> {
    return this.users.getPublicProfile(username, viewer?.id);
  }
}
