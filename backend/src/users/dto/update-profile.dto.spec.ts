import { ValidationPipe } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { UpdateProfileDto } from './update-profile.dto.js';

const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });
const run = (value: unknown) =>
  pipe.transform(value, { type: 'body', metatype: UpdateProfileDto });

describe('UpdateProfileDto', () => {
  it.each([
    [{}],
    [{ name: 'A' }],
    [{ name: 'a'.repeat(50) }],
    [{ bio: '' }],
    [{ bio: 'b'.repeat(160) }],
    [{ name: 'N', bio: 'B' }],
  ])('accepts %j', async (body) => {
    await expect(run(body)).resolves.toEqual(body);
  });

  it.each([
    [{ name: '' }],
    [{ name: 'a'.repeat(51) }],
    [{ bio: 'b'.repeat(161) }],
    [{ name: 5 }],
    [{ name: null }],
    [{ bio: 5 }],
    [{ bio: null }],
    [{ bio: ['x'] }],
    [{ email: 'x@y.com' }],
    [{ username: 'newname' }],
    [{ password: 'password1' }],
    [{ role: 'admin' }],
  ])('rejects %j', async (body) => {
    await expect(run(body)).rejects.toMatchObject({ status: 400 });
  });
});
