import { Injectable, NotFoundException } from '@nestjs/common';
import type { User } from '../generated/prisma/client.js';
import { toPublicUser } from '../auth/auth.service.js';
import type { PublicUser } from '../auth/auth.service.js';
import { mediaUrl } from '../media/media-url.js';
import { KeyedLock } from '../media/keyed-lock.js';
import { MediaService } from '../media/media.service.js';
import type { UploadedImage } from '../media/uploaded-image.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { UpdateProfileDto } from './dto/update-profile.dto.js';

/** Profile as seen by anyone: no email. */
export interface PublicProfile {
  id: number;
  username: string;
  name: string;
  bio: string;
  avatarUrl: string | null;
  createdAt: Date;
  followersCount: number;
  followingCount: number;
  /** True only when the viewer (a valid session) follows this profile; false for anonymous and own profile. */
  isFollowing: boolean;
}

type UserWithCounts = User & { _count: { followers: number; following: number } };

const toPublicProfile = (user: UserWithCounts, isFollowing: boolean): PublicProfile => ({
  id: user.id,
  username: user.username,
  name: user.name,
  bio: user.bio,
  avatarUrl: mediaUrl(user.avatarFile),
  createdAt: user.createdAt,
  followersCount: user._count.followers,
  followingCount: user._count.following,
  isFollowing,
});

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly media: MediaService,
  ) {}

  async getPublicProfile(username: string, viewerId?: number): Promise<PublicProfile> {
    const user = await this.prisma.user.findUnique({
      where: { usernameKey: username.toLowerCase() },
      include: { _count: { select: { followers: true, following: true } } },
    });
    if (!user) {
      throw new NotFoundException('User not found');
    }
    const isFollowing =
      viewerId !== undefined &&
      viewerId !== user.id &&
      (await this.prisma.follow.findUnique({
        where: { followerId_followingId: { followerId: viewerId, followingId: user.id } },
        select: { id: true },
      })) !== null;
    return toPublicProfile(user, isFollowing);
  }

  /** Serialises avatar changes per user so "read old, write new, delete old" cannot interleave. */
  private readonly avatarLock = new KeyedLock();

  /** Validates and stores the file, points the user at it, then deletes the previous file. */
  async setAvatar(userId: number, file: UploadedImage): Promise<PublicUser> {
    const name = await this.media.save(file);
    try {
      return await this.avatarLock.run(userId, async () => {
        const previous = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { avatarFile: true } });
        const user = await this.prisma.user.update({ where: { id: userId }, data: { avatarFile: name } });
        await this.media.remove(previous.avatarFile);
        return toPublicUser(user);
      });
    } catch (error) {
      await this.media.remove(name);
      throw error;
    }
  }

  /** Idempotent: clears the avatar (row first), then deletes the old file. */
  removeAvatar(userId: number): Promise<PublicUser> {
    return this.avatarLock.run(userId, async () => {
      const previous = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { avatarFile: true } });
      const user = await this.prisma.user.update({ where: { id: userId }, data: { avatarFile: null } });
      await this.media.remove(previous.avatarFile);
      return toPublicUser(user);
    });
  }

  /** Updates only name/bio of the given user; an empty dto writes nothing. */
  async updateProfile(userId: number, dto: UpdateProfileDto): Promise<PublicUser> {
    const data: { name?: string; bio?: string } = {};
    if (dto.name !== undefined) {
      data.name = dto.name;
    }
    if (dto.bio !== undefined) {
      data.bio = dto.bio;
    }
    if (Object.keys(data).length === 0) {
      return toPublicUser(await this.prisma.user.findUniqueOrThrow({ where: { id: userId } }));
    }
    return toPublicUser(await this.prisma.user.update({ where: { id: userId }, data }));
  }
}
