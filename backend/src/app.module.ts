import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { AuthModule } from './auth/auth.module.js';
import { FollowsModule } from './follows/follows.module.js';
import { MediaModule } from './media/media.module.js';
import { LikesModule } from './likes/likes.module.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { RealtimeModule } from './realtime/realtime.module.js';
import { SearchModule } from './search/search.module.js';
import { TimelineModule } from './timeline/timeline.module.js';
import { TweetsModule } from './tweets/tweets.module.js';
import { UsersModule } from './users/users.module.js';

@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true }), PrismaModule, AuthModule, UsersModule, TweetsModule, FollowsModule, TimelineModule, LikesModule, SearchModule, MediaModule, RealtimeModule],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
