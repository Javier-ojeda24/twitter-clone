import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { RealtimeModule } from '../realtime/realtime.module.js';
import { LikesController } from './likes.controller.js';
import { LikesService } from './likes.service.js';

@Module({
  imports: [AuthModule, RealtimeModule],
  controllers: [LikesController],
  providers: [LikesService],
})
export class LikesModule {}
