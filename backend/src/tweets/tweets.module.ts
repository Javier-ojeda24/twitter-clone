import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { MediaModule } from '../media/media.module.js';
import { TweetsController } from './tweets.controller.js';
import { TweetsService } from './tweets.service.js';

@Module({
  imports: [AuthModule, MediaModule],
  controllers: [TweetsController],
  providers: [TweetsService],
})
export class TweetsModule {}
