import { NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { MediaService } from '../media/media.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { UsersService } from './users.service.js';

const createdAt = new Date();
const row = {
  id: 1, email: 'a@b.com', username: 'Alice', usernameKey: 'alice', name: 'Alice',
  bio: 'hi', avatarFile: null, passwordHash: 'HASH', createdAt, updatedAt: createdAt,
};
const withCounts = { ...row, _count: { followers: 3, following: 2 } };

function build() {
  const findUnique = vi.fn().mockResolvedValue(withCounts);
  const update = vi.fn().mockResolvedValue({ ...row, name: 'New' });
  const findUniqueOrThrow = vi.fn().mockResolvedValue(row);
  const followFindUnique = vi.fn().mockResolvedValue(null);
  const prisma = {
    user: { findUnique, findUniqueOrThrow, update },
    follow: { findUnique: followFindUnique },
  } as unknown as PrismaService;
  return { service: new UsersService(prisma, { save: vi.fn(), remove: vi.fn() } as unknown as MediaService), findUnique, findUniqueOrThrow, update, followFindUnique };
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
      id: 1, username: 'Alice', name: 'Alice', bio: 'hi', avatarUrl: null, createdAt, followersCount: 3, followingCount: 2, isFollowing: false,
    });
  });

  it('throws NotFoundException for an unknown username', async () => {
    const { service, findUnique } = build();
    findUnique.mockResolvedValue(null);
    await expect(service.getPublicProfile('ghost')).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('UsersService.getPublicProfile isFollowing', () => {
  it('is false and does not query follows without a viewer', async () => {
    const { service, followFindUnique } = build();
    expect((await service.getPublicProfile('alice')).isFollowing).toBe(false);
    expect(followFindUnique).not.toHaveBeenCalled();
  });

  it("is false and does not query follows for the viewer's own profile", async () => {
    const { service, followFindUnique } = build();
    expect((await service.getPublicProfile('alice', 1)).isFollowing).toBe(false);
    expect(followFindUnique).not.toHaveBeenCalled();
  });

  it('is true when a follow row (viewer -> profile) exists', async () => {
    const { service, followFindUnique } = build();
    followFindUnique.mockResolvedValue({ id: 9 });
    const result = await service.getPublicProfile('alice', 2);
    expect(followFindUnique).toHaveBeenCalledWith({
      where: { followerId_followingId: { followerId: 2, followingId: 1 } },
      select: { id: true },
    });
    expect(result.isFollowing).toBe(true);
    expect(Object.keys(result).sort()).toEqual([
      'avatarUrl', 'bio', 'createdAt', 'followersCount', 'followingCount', 'id', 'isFollowing', 'name', 'username',
    ]);
  });

  it('is false when the viewer does not follow the profile', async () => {
    const { service } = build();
    expect((await service.getPublicProfile('alice', 2)).isFollowing).toBe(false);
  });

  it('still throws NotFoundException for an unknown user with a viewer', async () => {
    const { service, findUnique, followFindUnique } = build();
    findUnique.mockResolvedValue(null);
    await expect(service.getPublicProfile('ghost', 2)).rejects.toBeInstanceOf(NotFoundException);
    expect(followFindUnique).not.toHaveBeenCalled();
  });
});

describe('UsersService avatar', () => {
  const file = { buffer: Buffer.alloc(4), size: 4 };
  const name = `${'d'.repeat(32)}.png`;
  const old = `${'e'.repeat(32)}.png`;
  const setup = () => {
    const media = { save: vi.fn().mockResolvedValue(name), remove: vi.fn().mockResolvedValue(undefined) };
    const findUniqueOrThrow = vi.fn().mockResolvedValue({ avatarFile: old });
    const update = vi.fn().mockResolvedValue({ ...row, avatarFile: name });
    const prisma = { user: { findUniqueOrThrow, update } } as unknown as PrismaService;
    return { service: new UsersService(prisma, media as unknown as MediaService), media, update };
  };

  it('setAvatar updates the row first, then removes the old file', async () => {
    const { service, media, update } = setup();
    const result = await service.setAvatar(1, file);
    expect(update).toHaveBeenCalledWith({ where: { id: 1 }, data: { avatarFile: name } });
    expect(media.remove).toHaveBeenCalledWith(old);
    expect(media.remove).not.toHaveBeenCalledWith(name);
    expect(result.avatarUrl).toBe(`/media/${name}`);
  });

  it('setAvatar removes the new file and keeps the old one when the update fails', async () => {
    const { service, media, update } = setup();
    update.mockRejectedValue(new Error('db down'));
    await expect(service.setAvatar(1, file)).rejects.toThrow('db down');
    expect(media.remove).toHaveBeenCalledTimes(1);
    expect(media.remove).toHaveBeenCalledWith(name);
  });

  it('removeAvatar clears the column and removes the old file', async () => {
    const { service, media, update } = setup();
    update.mockResolvedValue({ ...row, avatarFile: null });
    const result = await service.removeAvatar(1);
    expect(update).toHaveBeenCalledWith({ where: { id: 1 }, data: { avatarFile: null } });
    expect(media.remove).toHaveBeenCalledWith(old);
    expect(result.avatarUrl).toBeNull();
  });
});

describe('UsersService.updateProfile', () => {
  it('updates only the given user with only the provided fields and returns the user body', async () => {
    const { service, update } = build();
    const result = await service.updateProfile(1, { name: 'New' });
    expect(update).toHaveBeenCalledWith({ where: { id: 1 }, data: { name: 'New' } });
    expect(result).toEqual({
      id: 1, email: 'a@b.com', username: 'Alice', name: 'New', bio: 'hi', avatarUrl: null, createdAt,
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
      id: 1, email: 'a@b.com', username: 'Alice', name: 'Alice', bio: 'hi', avatarUrl: null, createdAt,
    });
  });
});
