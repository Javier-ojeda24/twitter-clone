import { Controller, Get, NotFoundException, Param, Res, StreamableFile } from '@nestjs/common';
import type { Response } from 'express';
import { MediaService } from './media.service.js';

@Controller('media')
export class MediaController {
  constructor(private readonly media: MediaService) {}

  /** Public. Serves only files this app stored; any other name is a plain 404. */
  @Get(':name')
  async get(
    @Param('name') name: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const opened = await this.media.open(name);
    if (!opened) {
      throw new NotFoundException({ message: 'Not found' });
    }
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'public, max-age=31536000, immutable',
    });
    return new StreamableFile(opened.stream, { type: opened.type, length: opened.size });
  }
}
