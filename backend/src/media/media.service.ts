import { createReadStream, type ReadStream } from 'node:fs';
import { mkdir, stat, unlink, writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import {
  Inject,
  Injectable,
  Logger,
  PayloadTooLargeException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { detectImageType, type ImageType } from './image-type.js';
import { MAX_IMAGE_BYTES, STORED_NAME, UPLOAD_DIR } from './media.constants.js';
import type { UploadedImage } from './uploaded-image.js';

const MIME_BY_EXT: Record<ImageType['ext'], ImageType['mime']> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

export interface OpenedImage {
  stream: ReadStream;
  type: ImageType['mime'];
  size: number;
}

@Injectable()
export class MediaService {
  private readonly logger = new Logger(MediaService.name);

  constructor(@Inject(UPLOAD_DIR) private readonly dir: string) {}

  /**
   * Validates by size and by content, then stores the bytes under a random name.
   * Nothing is written to disk unless the file passed every check.
   */
  async save(file: UploadedImage): Promise<string> {
    if (file.size > MAX_IMAGE_BYTES || file.buffer.length > MAX_IMAGE_BYTES) {
      throw new PayloadTooLargeException({ message: 'Image too large' });
    }
    const type = detectImageType(file.buffer);
    if (!type) {
      throw new UnsupportedMediaTypeException({ message: 'Unsupported image type' });
    }
    await mkdir(this.dir, { recursive: true });
    const name = `${randomBytes(16).toString('hex')}.${type.ext}`;
    // 'wx': never overwrite an existing file.
    await writeFile(join(this.dir, name), file.buffer, { flag: 'wx' });
    return name;
  }

  /** Best effort: a missing file, a null name or a name this app never produces is ignored. */
  async remove(name: string | null | undefined): Promise<void> {
    if (!name || !STORED_NAME.test(name)) {
      return;
    }
    try {
      await unlink(join(this.dir, name));
    } catch (error) {
      // Already gone is expected (the DB row is the source of truth). Anything else (permissions,
      // EMFILE, a full disk) would silently leak files, so leave a trace in the log.
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        this.logger.warn(`Could not remove stored image ${name}: ${(error as Error).message}`);
      }
    }
  }

  /** Opens a stored file for serving; null for any name this app did not store. */
  async open(name: string): Promise<OpenedImage | null> {
    const match = STORED_NAME.exec(name);
    if (!match) {
      return null;
    }
    const path = join(this.dir, name);
    try {
      const info = await stat(path);
      if (!info.isFile()) {
        return null;
      }
      return {
        stream: createReadStream(path),
        type: MIME_BY_EXT[match[1] as ImageType['ext']],
        size: info.size,
      };
    } catch {
      return null;
    }
  }
}
