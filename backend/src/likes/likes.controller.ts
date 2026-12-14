import { Controller, Delete, HttpCode, HttpStatus, Param, Post, UseGuards } from '@nestjs/common';
import type { PublicUser } from '../auth/auth.service.js';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { SessionGuard } from '../auth/session.guard.js';
import { ParseTweetIdPipe } from '../tweets/parse-tweet-id.pipe.js';
import { LikesService } from './likes.service.js';

// The raw string must reach the pipe: typing the param as `number` would let the global
// ValidationPipe (transform: true) coerce '0x10', '1e1' or '01' to an existing id first (L14).
const parseTweetId = new ParseTweetIdPipe();

@Controller('tweets')
@UseGuards(SessionGuard)
export class LikesController {
  constructor(private readonly likes: LikesService) {}

  @Post(':id/like')
  @HttpCode(HttpStatus.NO_CONTENT)
  like(@CurrentUser() user: PublicUser, @Param('id') rawId: string): Promise<void> {
    return this.likes.like(user.id, parseTweetId.transform(rawId));
  }

  @Delete(':id/like')
  @HttpCode(HttpStatus.NO_CONTENT)
  unlike(@CurrentUser() user: PublicUser, @Param('id') rawId: string): Promise<void> {
    return this.likes.unlike(user.id, parseTweetId.transform(rawId));
  }
}
