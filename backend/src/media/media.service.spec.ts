import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MAX_IMAGE_BYTES } from './media.constants.js';
import { MediaService } from './media.service.js';
import { mediaUrl } from './media-url.js';

const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(32, 1),
]);

describe('MediaService', () => {
  let dir: string;
  let media: MediaService;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'media-spec-'));
    media = new MediaService(dir);
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('stores a valid image under a random 32-hex name with the detected extension', async () => {
    const name = await media.save({ buffer: PNG, size: PNG.length });
    expect(name).toMatch(/^[a-f0-9]{32}\.png$/);
    expect(readFileSync(join(dir, name))).toEqual(PNG);
    const other = await media.save({ buffer: PNG, size: PNG.length });
    expect(other).not.toBe(name);
  });

  it('creates the upload directory on first use', async () => {
    const nested = new MediaService(join(dir, 'a', 'b'));
    const name = await nested.save({ buffer: PNG, size: PNG.length });
    expect(readdirSync(join(dir, 'a', 'b'))).toEqual([name]);
  });

  it('rejects content that is not JPEG/PNG/WebP with 415 and writes nothing', async () => {
    const text = Buffer.from('<svg></svg>');
    await expect(media.save({ buffer: text, size: text.length })).rejects.toMatchObject({
      status: 415,
      response: { message: 'Unsupported image type' },
    });
    expect(readdirSync(dir)).toEqual([]);
  });

  it('rejects a file over 5 MB with 413 and writes nothing', async () => {
    expect(MAX_IMAGE_BYTES).toBe(5 * 1024 * 1024);
    const big = Buffer.concat([PNG, Buffer.alloc(MAX_IMAGE_BYTES)]);
    await expect(media.save({ buffer: big, size: big.length })).rejects.toMatchObject({
      status: 413,
      response: { message: 'Image too large' },
    });
    expect(readdirSync(dir)).toEqual([]);
  });

  it('accepts a file of exactly 5 MB', async () => {
    const exact = Buffer.concat([PNG, Buffer.alloc(MAX_IMAGE_BYTES - PNG.length)]);
    await expect(media.save({ buffer: exact, size: exact.length })).resolves.toMatch(/\.png$/);
  });

  it('remove deletes a stored file and ignores null, undefined, missing and malicious names', async () => {
    const name = await media.save({ buffer: PNG, size: PNG.length });
    await media.remove(name);
    expect(readdirSync(dir)).toEqual([]);
    await expect(media.remove(null)).resolves.toBeUndefined();
    await expect(media.remove(undefined)).resolves.toBeUndefined();
    await expect(media.remove(name)).resolves.toBeUndefined();
    writeFileSync(join(dir, 'keep.txt'), 'x');
    await media.remove('../keep.txt');
    await media.remove('keep.txt');
    expect(readdirSync(dir)).toEqual(['keep.txt']);
  });

  it('open only serves valid stored names and returns null otherwise', async () => {
    const name = await media.save({ buffer: PNG, size: PNG.length });
    const opened = await media.open(name);
    expect(opened).toMatchObject({ type: 'image/png', size: PNG.length });
    opened?.stream.destroy();
    await expect(media.open('0'.repeat(32) + '.png')).resolves.toBeNull();
    await expect(media.open('../etc/passwd')).resolves.toBeNull();
    await expect(media.open(name.replace('.png', '.svg'))).resolves.toBeNull();
    await expect(media.open('')).resolves.toBeNull();
  });
});

describe('mediaUrl', () => {
  it('maps a stored name to a same-origin /media path and null to null', () => {
    expect(mediaUrl('a'.repeat(32) + '.jpg')).toBe('/media/' + 'a'.repeat(32) + '.jpg');
    expect(mediaUrl(null)).toBeNull();
    expect(mediaUrl(undefined)).toBeNull();
  });
});

describe('MediaService.remove logging', () => {
  it('logs an unexpected unlink failure but stays silent for a file that is already gone', async () => {
    const { Logger } = await import('@nestjs/common');
    const { mkdirSync } = await import('node:fs');
    const { vi } = await import('vitest');
    const base = mkdtempSync(join(tmpdir(), 'media-log-'));
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    try {
      const service = new MediaService(base);
      await service.remove(`${'0'.repeat(32)}.png`);
      expect(warn).not.toHaveBeenCalled();
      // A directory with a valid-looking stored name cannot be unlinked: EISDIR/EPERM, not ENOENT.
      mkdirSync(join(base, `${'1'.repeat(32)}.png`));
      await service.remove(`${'1'.repeat(32)}.png`);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0][0])).toContain('1'.repeat(32));
    } finally {
      warn.mockRestore();
      rmSync(base, { recursive: true, force: true });
    }
  });
});
