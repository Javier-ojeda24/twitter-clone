import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { RegisterDto } from './register.dto.js';

const valid = {
  email: 'user@example.com',
  username: 'user_01',
  name: 'Test User',
  password: 'password1',
};

async function errorsFor(overrides: Record<string, unknown>) {
  const dto = plainToInstance(RegisterDto, { ...valid, ...overrides });
  const errors = await validate(dto);
  return errors.map((e) => e.property);
}

describe('RegisterDto', () => {
  it('accepts a valid body', async () => {
    expect(await errorsFor({})).toEqual([]);
  });

  it('lowercases and trims the email', async () => {
    const dto = plainToInstance(RegisterDto, {
      ...valid,
      email: '  User@Example.COM ',
    });
    expect(dto.email).toBe('user@example.com');
    expect(await validate(dto)).toEqual([]);
  });

  it.each(['not-an-email', 'a@', '', 'a b@c.com'])('rejects email %j', async (email) => {
    expect(await errorsFor({ email })).toEqual(['email']);
  });

  it.each([
    ['ab', false],
    ['abc', true],
    ['a'.repeat(20), true],
    ['a'.repeat(21), false],
  ])('username length %j valid=%s', async (username, ok) => {
    expect(await errorsFor({ username })).toEqual(ok ? [] : ['username']);
  });

  it.each(['bad name', 'bad-name', 'bád_name', 'user@name'])(
    'rejects username with invalid chars %j',
    async (username) => {
      expect(await errorsFor({ username })).toEqual(['username']);
    },
  );

  it.each([
    ['', false],
    ['a', true],
    ['a'.repeat(50), true],
    ['a'.repeat(51), false],
  ])('name length %j valid=%s', async (name, ok) => {
    expect(await errorsFor({ name })).toEqual(ok ? [] : ['name']);
  });

  it.each([
    ['1234567', false],
    ['12345678', true],
    ['a'.repeat(128), true],
    ['a'.repeat(129), false],
  ])('password length %j valid=%s', async (password, ok) => {
    expect(await errorsFor({ password })).toEqual(ok ? [] : ['password']);
  });

  it('rejects missing and non-string fields', async () => {
    const errors = await validate(plainToInstance(RegisterDto, { email: 5 }));
    expect(errors.map((e) => e.property).sort()).toEqual(['email', 'name', 'password', 'username']);
  });
});
