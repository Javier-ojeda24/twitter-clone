import { ConflictException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuthService } from './auth.service.js';
import { PasswordService } from './password.service.js';

const dto = { email: 'a@b.com', username: 'Alice', name: 'Alice', password: 'password1' };
const row = {
  id: 1, email: 'a@b.com', username: 'Alice', usernameKey: 'alice', name: 'Alice',
  bio: '', avatarFile: null, passwordHash: 'HASH', createdAt: new Date(), updatedAt: new Date(),
};

function build(findUnique = vi.fn().mockResolvedValue(null), create = vi.fn().mockResolvedValue(row)) {
  const prisma = { user: { findUnique, create } } as unknown as PrismaService;
  const passwords = { hash: vi.fn().mockResolvedValue('HASH') } as unknown as PasswordService;
  return { service: new AuthService(prisma, passwords), create, findUnique };
}

describe('AuthService.register', () => {
  it('stores hash and lowercase keys and returns no passwordHash', async () => {
    const { service, create } = build();
    const result = await service.register({ ...dto, email: 'A@B.com' });
    expect(create).toHaveBeenCalledWith({
      data: { email: 'a@b.com', username: 'Alice', usernameKey: 'alice', name: 'Alice', passwordHash: 'HASH' },
    });
    expect(result).toEqual({
      id: 1, email: 'a@b.com', username: 'Alice', name: 'Alice', bio: '', avatarUrl: null, createdAt: row.createdAt,
    });
  });

  it('maps a P2002 race on email to 409 Email already registered', async () => {
    const findUnique = vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(null)
      .mockResolvedValueOnce(row);
    const { service } = build(findUnique, vi.fn().mockRejectedValue({ code: 'P2002' }));
    await expect(service.register(dto)).rejects.toThrow(
      new ConflictException({ message: 'Email already registered' }),
    );
  });

  it('maps a P2002 race on username to 409 Username already taken', async () => {
    const findUnique = vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null).mockResolvedValueOnce(row);
    const { service } = build(findUnique, vi.fn().mockRejectedValue({ code: 'P2002' }));
    await expect(service.register(dto)).rejects.toThrow(
      new ConflictException({ message: 'Username already taken' }),
    );
  });

  it('rethrows non-unique errors', async () => {
    const boom = new Error('db down');
    const { service } = build(undefined, vi.fn().mockRejectedValue(boom));
    await expect(service.register(dto)).rejects.toBe(boom);
  });
});
