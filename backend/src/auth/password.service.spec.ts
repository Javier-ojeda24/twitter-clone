import { PasswordService } from './password.service.js';

describe('PasswordService', () => {
  const service = new PasswordService();

  it('returns an argon2id hash that is not the plaintext', async () => {
    const hash = await service.hash('s3cret-password');
    expect(hash).not.toBe('s3cret-password');
    expect(hash).not.toContain('s3cret-password');
    expect(hash.startsWith('$argon2id$')).toBe(true);
  });

  it('salts: hashing the same password twice gives different hashes', async () => {
    const a = await service.hash('same-password');
    const b = await service.hash('same-password');
    expect(a).not.toBe(b);
    expect(await service.verify(a, 'same-password')).toBe(true);
    expect(await service.verify(b, 'same-password')).toBe(true);
  });

  it('verify returns true for the right password', async () => {
    const hash = await service.hash('right-password');
    expect(await service.verify(hash, 'right-password')).toBe(true);
  });

  it('verify returns false for a wrong password', async () => {
    const hash = await service.hash('right-password');
    expect(await service.verify(hash, 'wrong-password')).toBe(false);
  });

  it('verify returns false (does not throw) for a malformed hash', async () => {
    expect(await service.verify('not-a-hash', 'whatever')).toBe(false);
  });
});
