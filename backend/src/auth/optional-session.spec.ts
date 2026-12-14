import { ExecutionContext } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { AuthService } from './auth.service.js';
import { optionalUserFactory } from './current-user.decorator.js';
import { OptionalSessionGuard } from './optional-session.guard.js';

const publicUser = { id: 1, email: 'a@b.com', username: 'Alice', name: 'Alice', bio: '', createdAt: new Date() };
const ctx = (req: object) => ({ switchToHttp: () => ({ getRequest: () => req }) }) as unknown as ExecutionContext;

function build(result: unknown = publicUser) {
  const authenticate = vi.fn().mockResolvedValue(result);
  return { guard: new OptionalSessionGuard({ authenticate } as unknown as AuthService), authenticate };
}

describe('OptionalSessionGuard', () => {
  it('attaches the user for a valid sid cookie and lets the request through', async () => {
    const { guard, authenticate } = build();
    const req: Record<string, unknown> = { cookies: { sid: 'tok' } };
    expect(await guard.canActivate(ctx(req))).toBe(true);
    expect(authenticate).toHaveBeenCalledWith('tok');
    expect(req.user).toEqual(publicUser);
  });

  it('lets the request through with no user when the session is invalid or expired', async () => {
    const { guard } = build(null);
    const req: Record<string, unknown> = { cookies: { sid: 'garbage' } };
    expect(await guard.canActivate(ctx(req))).toBe(true);
    expect(req.user).toBeUndefined();
  });

  it.each([[undefined], [{}], [{ sid: '' }], [{ sid: 5 }], [{ sid: ['a'] }], [{ sid: { a: 1 } }]])(
    'lets the request through without calling authenticate for cookies %j',
    async (cookies) => {
      const { guard, authenticate } = build();
      const req: Record<string, unknown> = { cookies };
      expect(await guard.canActivate(ctx(req))).toBe(true);
      expect(authenticate).not.toHaveBeenCalled();
      expect(req.user).toBeUndefined();
    },
  );

  it('does not swallow unexpected errors (a DB failure stays a 5xx, not a silent anonymous)', async () => {
    const { guard, authenticate } = build();
    authenticate.mockRejectedValue(new Error('db down'));
    await expect(guard.canActivate(ctx({ cookies: { sid: 'tok' } }))).rejects.toThrow('db down');
  });
});

describe('optionalUserFactory', () => {
  it('returns the attached user or undefined', () => {
    expect(optionalUserFactory(undefined, ctx({ user: publicUser }))).toEqual(publicUser);
    expect(optionalUserFactory(undefined, ctx({}))).toBeUndefined();
  });
});
