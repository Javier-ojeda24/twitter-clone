import {
  CallHandler,
  ExecutionContext,
  NestInterceptor,
  PayloadTooLargeException,
  Type,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Observable } from 'rxjs';
import { MAX_IMAGE_BYTES } from './media.constants.js';

/**
 * Multipart parsing for one image field (memory storage, one file, 5 MB cap). Multer's own
 * "File too large" error is replaced by the S24 body {"message":"Image too large"}.
 */
export function ImageInterceptor(field: string): Type<NestInterceptor> {
  const Base = FileInterceptor(field, { limits: { fileSize: MAX_IMAGE_BYTES, files: 1 } });
  class ImageUploadInterceptor extends Base {
    override async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
      try {
        return await super.intercept(context, next);
      } catch (error) {
        if (error instanceof PayloadTooLargeException) {
          throw new PayloadTooLargeException({ message: 'Image too large' });
        }
        throw error;
      }
    }
  }
  return ImageUploadInterceptor;
}
