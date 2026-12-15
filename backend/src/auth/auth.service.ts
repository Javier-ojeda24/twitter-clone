import { createHash, randomBytes } from 'node:crypto';
import {
  ConflictException,
  Injectable,
  OnModuleInit,
  UnauthorizedException,
} from '@nestjs/common';
import type { User } from '../generated/prisma/client.js';
import { mediaUrl } from '../media/media-url.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { LoginDto } from './dto/login.dto.js';
import { RegisterDto } from './dto/register.dto.js';
import { PasswordService } from './password.service.js';
import { SessionEvents } from './session-events.js';

export interface PublicUser {
  id: number;
  email: string;
  username: string;
  name: string;
  bio: string;
  avatarUrl: string | null;
  createdAt: Date;
}

const UNIQUE_VIOLATION = 'P2002';

/** Sessions last 24 hours (user decision L8). */
export const SESSION_TTL_MS = 24 * 60 * 60 * 1000;

export const sha256Hex = (value: string): string => createHash('sha256').update(value).digest('hex');

export const toPublicUser = (user: User): PublicUser => ({
  id: user.id,
  email: user.email,
  username: user.username,
  name: user.name,
  bio: user.bio,
  avatarUrl: mediaUrl(user.avatarFile),
  createdAt: user.createdAt,
});

@Injectable()
export class AuthService implements OnModuleInit {
  private dummyHash?: Promise<string>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly sessionEvents: SessionEvents = new SessionEvents(),
  ) {}

  async register(dto: RegisterDto): Promise<PublicUser> {
    const email = dto.email.toLowerCase();
    const usernameKey = dto.username.toLowerCase();

    await this.assertAvailable(email, usernameKey);
    const passwordHash = await this.passwords.hash(dto.password);

    try {
      const user = await this.prisma.user.create({
        data: {
          email,
          username: dto.username,
          usernameKey,
          name: dto.name,
          passwordHash,
        },
      });
      return toPublicUser(user);
    } catch (error) {
      // A concurrent register can win the race between the check and the insert.
      if ((error as { code?: string } | null)?.code === UNIQUE_VIOLATION) {
        await this.assertAvailable(email, usernameKey);
        throw new ConflictException({ message: 'Email already registered' });
      }
      throw error;
    }
  }

  /** Verifies credentials and opens a session. The raw token is returned once; only its hash is stored. */
  async login(dto: LoginDto): Promise<{ user: PublicUser; token: string; expiresAt: Date }> {
    const identifier = dto.identifier.trim().toLowerCase();
    const user = await this.prisma.user.findFirst({
      where: { OR: [{ email: identifier }, { usernameKey: identifier }] },
    });
    // Always run one argon2 verification so timing does not reveal whether the user exists.
    const hash = user ? user.passwordHash : await this.getDummyHash();
    const valid = await this.passwords.verify(hash, dto.password);
    if (!user || !valid) {
      throw new UnauthorizedException({ message: 'Invalid credentials' });
    }

    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
    await this.prisma.session.create({
      data: { tokenHash: sha256Hex(token), userId: user.id, expiresAt },
    });
    return { user: toPublicUser(user), token, expiresAt };
  }

  /** The user owning a live session for this raw token, or null (expired sessions are purged). */
  async authenticate(token: string): Promise<PublicUser | null> {
    return (await this.findSession(token))?.user ?? null;
  }

  /** Like authenticate, but also returns when the session expires (used by the WebSocket handshake). */
  async findSession(token: string): Promise<{ user: PublicUser; expiresAt: Date } | null> {
    const session = await this.prisma.session.findUnique({
      where: { tokenHash: sha256Hex(token) },
      include: { user: true },
    });
    if (!session) {
      return null;
    }
    if (session.expiresAt.getTime() <= Date.now()) {
      await this.prisma.session.deleteMany({ where: { id: session.id } });
      return null;
    }
    return { user: toPublicUser(session.user), expiresAt: session.expiresAt };
  }

  async logout(token: string): Promise<void> {
    const tokenHash = sha256Hex(token);
    await this.prisma.session.deleteMany({ where: { tokenHash } });
    this.sessionEvents.emitLogout(tokenHash);
  }

  /** Warms the dummy hash so the first unknown-user login is not slower than later ones. */
  async onModuleInit(): Promise<void> {
    await this.getDummyHash();
  }

  private getDummyHash(): Promise<string> {
    this.dummyHash ??= this.passwords.hash(randomBytes(16).toString('hex'));
    return this.dummyHash;
  }

  private async assertAvailable(email: string, usernameKey: string): Promise<void> {
    if (await this.prisma.user.findUnique({ where: { email } })) {
      throw new ConflictException({ message: 'Email already registered' });
    }
    if (await this.prisma.user.findUnique({ where: { usernameKey } })) {
      throw new ConflictException({ message: 'Username already taken' });
    }
  }
}
