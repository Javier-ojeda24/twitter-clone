import { describe, expect, it } from 'vitest';
import { detectImageType } from './image-type.js';

const bytes = (...values: number[]) => Buffer.from(values);
const webp = Buffer.concat([
  Buffer.from('RIFF'),
  bytes(0x24, 0, 0, 0),
  Buffer.from('WEBPVP8 '),
  Buffer.alloc(8),
]);

describe('detectImageType', () => {
  it.each([
    ['JPEG', bytes(0xff, 0xd8, 0xff, 0xe0, 0, 0x10), 'jpg', 'image/jpeg'],
    ['PNG', bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0), 'png', 'image/png'],
    ['WebP', webp, 'webp', 'image/webp'],
  ])('detects %s by its magic bytes', (_label, buffer, ext, mime) => {
    expect(detectImageType(buffer)).toEqual({ ext, mime });
  });

  it.each([
    ['empty', Buffer.alloc(0)],
    ['too short', bytes(0xff, 0xd8)],
    ['GIF', Buffer.from('GIF89a......')],
    ['SVG text', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')],
    ['HTML', Buffer.from('<html><script>alert(1)</script></html>')],
    ['RIFF that is not WebP (WAV)', Buffer.concat([Buffer.from('RIFF'), bytes(1, 0, 0, 0), Buffer.from('WAVEfmt ')])],
    ['PNG signature cut short', bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a)],
    ['plain text named .jpg', Buffer.from('not an image at all')],
  ])('rejects %s', (_label, buffer) => {
    expect(detectImageType(buffer)).toBeNull();
  });
});
