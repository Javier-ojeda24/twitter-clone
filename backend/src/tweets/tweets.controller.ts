import {
  Body,
  Controller,
  Delete,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import type { PublicUser } from '../auth/auth.service.js';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { SessionGuard } from '../auth/session.guard.js';
import { CreateTweetDto } from './dto/create-tweet.dto.js';
import { ParseTweetIdPipe } from './parse-tweet-id.pipe.js';
import { TweetsService } from './tweets.service.js';
import type { TweetView } from './tweets.service.js';

// The raw string must reach the pipe: typing the param as `number` would let the global
// ValidationPipe (transform: true) coerce '0x10', '1e1' or '01' to an existing id first.
const parseTweetId = new ParseTweetIdPipe();

@Controller('tweets')
@UseGuards(SessionGuard)
export class TweetsController {
  constructor(private readonly tweets: TweetsService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  create(
    @CurrentUser() user: PublicUser,
    @Body() dto: CreateTweetDto,
  ): Promise<TweetView> {
    return this.tweets.create(user.id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @CurrentUser() user: PublicUser,
    @Param('id') rawId: string,
  ): Promise<void> {
    return this.tweets.remove(user.id, parseTweetId.transform(rawId));
  }
}
