import { Controller, Delete, Get, HttpCode, HttpStatus, Param, Post, Query, UseGuards } from '@nestjs/common';
import type { PublicUser } from '../auth/auth.service.js';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { SessionGuard } from '../auth/session.guard.js';
import { FollowsService } from './follows.service.js';
import type { FollowListQuery, FollowPage } from './follows.service.js';

// Query values are typed as a plain record on purpose: the global ValidationPipe (transform: true)
// would coerce a typed `limit: number` ('5abc' -> NaN, '1.5' -> 1.5) before our strict parsing runs.
@Controller('users/:username')
export class FollowsController {
  constructor(private readonly follows: FollowsService) {}

  @Post('follow')
  @UseGuards(SessionGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  follow(@CurrentUser() user: PublicUser, @Param('username') username: string): Promise<void> {
    return this.follows.follow(user.id, username);
  }

  @Delete('follow')
  @UseGuards(SessionGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  unfollow(@CurrentUser() user: PublicUser, @Param('username') username: string): Promise<void> {
    return this.follows.unfollow(user.id, username);
  }

  @Get('followers')
  followers(@Param('username') username: string, @Query() query: Record<string, unknown>): Promise<FollowPage> {
    return this.follows.listFollowers(username, query as FollowListQuery);
  }

  @Get('following')
  following(@Param('username') username: string, @Query() query: Record<string, unknown>): Promise<FollowPage> {
    return this.follows.listFollowing(username, query as FollowListQuery);
  }
}
