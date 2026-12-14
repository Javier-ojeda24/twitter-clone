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
    @Param('id', ParseTweetIdPipe) id: number,
  ): Promise<void> {
    return this.tweets.remove(user.id, id);
  }
}
