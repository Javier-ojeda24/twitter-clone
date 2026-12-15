import { resolve } from 'node:path';
import { Module } from '@nestjs/common';
import { MediaController } from './media.controller.js';
import { UPLOAD_DIR } from './media.constants.js';
import { MediaService } from './media.service.js';

@Module({
  controllers: [MediaController],
  providers: [
    { provide: UPLOAD_DIR, useFactory: () => process.env.UPLOAD_DIR ?? resolve('uploads') },
    MediaService,
  ],
  exports: [MediaService],
})
export class MediaModule {}
