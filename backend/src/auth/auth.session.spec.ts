import { createHash } from 'node:crypto';
import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuthService } from './auth.service.js';
import { currentUserFactory } from './current-user.decorator.js';
import { PasswordService } from './password.service.js';
import { SessionGuard } from './session.guard.js';

const sha = (v: string) => createHash('sha256').update(v).digest('hex');
const user = {
  id: 1,
  email: 'a@b.com',
  username: 'Alice',
  usernameKey: 'alice',
  name: 'Alice',
  bio: '',
  avatarFile: null,
  passwordHash: 'HASH',
  createdAt: new Date(),
  updatedAt: new Date(),
};
const publicUser = {
  id: 1,
  email: 'a@b.com',
  username: 'Alice',
  name: 'Alice',
  bio: '',
  avatarUrl: null,
  createdAt: user.createdAt,
};
const INVALID = { message: 'Invalid credentials' };

function build() {
  const prisma = {
    user: { findFirst: vi.fn().mockResolvedValue(user) },
    session: {
      create: vi.fn().mockResolvedValue({}),
      findUnique: vi.fn(),
      deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
  };
  const passwords = {
    hash: vi.fn().mockResolvedValue('DUMMY'),
    verify: vi.fn().mockResolvedValue(true),
  };
  const service = new AuthService(
    prisma as unknown as PrismaService,
    passwords as unknown as PasswordService,
  );
  return { service, prisma, passwords };
}

describe('AuthService.login', () => {
  it('looks up by lowercase identifier and stores only the sha256 of the token', async () => {
    const { service, prisma } = build();
    const result = await service.login({ identifier: 'ALICE@B.com', password: 'pw' });
    expect(prisma.user.findFirst).toHaveBeenCalledWith({
      where: { OR: [{ email: 'alice@b.com' }, { usernameKey: 'alice@b.com' }] },
    });
    expect(result.user).toEqual(publicUser);
    expect(result.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const data = prisma.session.create.mock.calls[0][0].data as {
      tokenHash: string;
      userId: number;
      expiresAt: Date;
    };
    expect(data.tokenHash).toBe(sha(result.token));
    expect(data.tokenHash).not.toBe(result.token);
    expect(data.userId).toBe(1);
    expect(data.expiresAt.getTime() - Date.now()).toBeGreaterThan(24 * 3600_000 - 5000);
    expect(result.expiresAt).toEqual(data.expiresAt);
  });

  it('wrong password: 401 Invalid credentials, no session', async () => {
    const { service, prisma, passwords } = build();
    passwords.verify.mockResolvedValue(false);
    const err = await service.login({ identifier: 'a', password: 'x' }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(UnauthorizedException);
    expect((err as UnauthorizedException).getResponse()).toEqual(INVALID);
    expect(prisma.session.create).not.toHaveBeenCalled();
  });

  it('unknown user: verifies against a dummy hash and fails identically', async () => {
    const { service, prisma, passwords } = build();
    prisma.user.findFirst.mockResolvedValue(null);
    passwords.verify.mockResolvedValue(true);
    const err = await service.login({ identifier: 'a', password: 'x' }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(UnauthorizedException);
    expect((err as UnauthorizedException).getResponse()).toEqual(INVALID);
    expect(passwords.verify).toHaveBeenCalledWith('DUMMY', 'x');
    expect(prisma.session.create).not.toHaveBeenCalled();
  });
});

describe('AuthService.authenticate / logout', () => {
  it('returns the user for a live session', async () => {
    const { service, prisma } = build();
    prisma.session.findUnique.mockResolvedValue({
      id: 5,
      expiresAt: new Date(Date.now() + 10_000),
      user,
    });
    expect(await service.authenticate('tok')).toEqual(publicUser);
    expect(prisma.session.findUnique).toHaveBeenCalledWith({
      where: { tokenHash: sha('tok') },
      include: { user: true },
    });
  });

  it('returns null for an unknown token', async () => {
    const { service, prisma } = build();
    prisma.session.findUnique.mockResolvedValue(null);
    expect(await service.authenticate('tok')).toBeNull();
  });

  it('returns null and deletes an expired session', async () => {
    const { service, prisma } = build();
    prisma.session.findUnique.mockResolvedValue({ id: 5, expiresAt: new Date(Date.now() - 1), user });
    expect(await service.authenticate('tok')).toBeNull();
    expect(prisma.session.deleteMany).toHaveBeenCalledWith({ where: { id: 5 } });
  });

  it('logout deletes by token hash', async () => {
    const { service, prisma } = build();
    await service.logout('tok');
    expect(prisma.session.deleteMany).toHaveBeenCalledWith({ where: { tokenHash: sha('tok') } });
  });
});

describe('SessionGuard', () => {
  const ctx = (req: object) =>
    ({ switchToHttp: () => ({ getRequest: () => req }) }) as unknown as ExecutionContext;

  it('attaches user and token and allows', async () => {
    const auth = { authenticate: vi.fn().mockResolvedValue(publicUser) };
    const req: Record<string, unknown> = { cookies: { sid: 'tok' } };
    expect(await new SessionGuard(auth as unknown as AuthService).canActivate(ctx(req))).toBe(true);
    expect(req.user).toEqual(publicUser);
    expect(req.sessionToken).toBe('tok');
  });

  it.each([
    ['no cookies object', {}],
    ['no sid', { cookies: {} }],
    ['empty sid', { cookies: { sid: '' } }],
    ['non-string sid', { cookies: { sid: { a: 1 } } }],
  ])('401 and no lookup: %s', async (_l, req) => {
    const auth = { authenticate: vi.fn() };
    await expect(
      new SessionGuard(auth as unknown as AuthService).canActivate(ctx(req)),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(auth.authenticate).not.toHaveBeenCalled();
  });

  it('401 when the session is not valid', async () => {
    const auth = { authenticate: vi.fn().mockResolvedValue(null) };
    await expect(
      new SessionGuard(auth as unknown as AuthService).canActivate(ctx({ cookies: { sid: 'x' } })),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });
});

describe('CurrentUser decorator', () => {
  it('returns request.user', () => {
    const c = { switchToHttp: () => ({ getRequest: () => ({ user: publicUser }) }) };
    expect(currentUserFactory(undefined, c as unknown as ExecutionContext)).toBe(publicUser);
  });
});

describe('AuthService.onModuleInit', () => {
  it('precomputes the dummy hash once so the first unknown-user login costs the same as later ones', async () => {
    const { service, prisma, passwords } = build();
    await service.onModuleInit();
    expect(passwords.hash).toHaveBeenCalledTimes(1);

    prisma.user.findFirst.mockResolvedValue(null);
    await expect(service.login({ identifier: 'nobody', password: 'x' })).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(passwords.hash).toHaveBeenCalledTimes(1);
    expect(passwords.verify).toHaveBeenCalledWith('DUMMY', 'x');
  });
});
