import { NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../prisma/prisma.service.js';
import { UsersService } from './users.service.js';

const createdAt = new Date();
const row = {
  id: 1, email: 'a@b.com', username: 'Alice', usernameKey: 'alice', name: 'Alice',
  bio: 'hi', passwordHash: 'HASH', createdAt, updatedAt: createdAt,
};
const withCounts = { ...row, _count: { followers: 3, following: 2 } };

function build() {
  const findUnique = vi.fn().mockResolvedValue(withCounts);
  const update = vi.fn().mockResolvedValue({ ...row, name: 'New' });
  const findUniqueOrThrow = vi.fn().mockResolvedValue(row);
  const prisma = { user: { findUnique, findUniqueOrThrow, update } } as unknown as PrismaService;
  return { service: new UsersService(prisma), findUnique, findUniqueOrThrow, update };
}

describe('UsersService.getPublicProfile', () => {
  it('looks up by lowercase usernameKey and returns only public fields', async () => {
    const { service, findUnique } = build();
    const result = await service.getPublicProfile('ALICE');
    expect(findUnique).toHaveBeenCalledWith({
      where: { usernameKey: 'alice' },
      include: { _count: { select: { followers: true, following: true } } },
    });
    expect(result).toEqual({
      id: 1, username: 'Alice', name: 'Alice', bio: 'hi', createdAt, followersCount: 3, followingCount: 2,
    });
  });

  it('throws NotFoundException for an unknown username', async () => {
    const { service, findUnique } = build();
    findUnique.mockResolvedValue(null);
    await expect(service.getPublicProfile('ghost')).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('UsersService.updateProfile', () => {
  it('updates only the given user with only the provided fields and returns the user body', async () => {
    const { service, update } = build();
    const result = await service.updateProfile(1, { name: 'New' });
    expect(update).toHaveBeenCalledWith({ where: { id: 1 }, data: { name: 'New' } });
    expect(result).toEqual({
      id: 1, email: 'a@b.com', username: 'Alice', name: 'New', bio: 'hi', createdAt,
    });
  });

  it('keeps bio "" (clear) in the update data', async () => {
    const { service, update } = build();
    await service.updateProfile(1, { bio: '' });
    expect(update).toHaveBeenCalledWith({ where: { id: 1 }, data: { bio: '' } });
  });

  it('empty dto is a no-op: no write, returns the current user', async () => {
    const { service, update, findUniqueOrThrow } = build();
    const result = await service.updateProfile(1, {});
    expect(update).not.toHaveBeenCalled();
    expect(findUniqueOrThrow).toHaveBeenCalledWith({ where: { id: 1 } });
    expect(result).toEqual({
      id: 1, email: 'a@b.com', username: 'Alice', name: 'Alice', bio: 'hi', createdAt,
    });
  });
});
