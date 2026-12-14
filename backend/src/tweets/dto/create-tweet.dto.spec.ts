import { ValidationPipe } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { CreateTweetDto } from './create-tweet.dto.js';

const pipe = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
});
const run = (value: unknown) =>
  pipe.transform(value, { type: 'body', metatype: CreateTweetDto });

describe('CreateTweetDto', () => {
  it.each([
    ['one character', 'a', 'a'],
    ['280 characters', 'a'.repeat(280), 'a'.repeat(280)],
    ['280 emoji (code points)', '😀'.repeat(280), '😀'.repeat(280)],
    ['surrounding whitespace trimmed', '  \n hello world \t ', 'hello world'],
    [
      '280 characters plus surrounding whitespace',
      ` ${'a'.repeat(280)} `,
      'a'.repeat(280),
    ],
    ['inner whitespace kept', 'a  b', 'a  b'],
  ])('accepts %s', async (_label, content, expected) => {
    const dto = (await run({ content })) as CreateTweetDto;
    expect(dto.content).toBe(expected);
  });

  it.each([
    ['empty', { content: '' }],
    ['whitespace only', { content: ' \n\t  ' }],
    ['281 characters', { content: 'a'.repeat(281) }],
    ['281 emoji', { content: '😀'.repeat(281) }],
    ['missing content', {}],
    ['number', { content: 5 }],
    ['null', { content: null }],
    ['array', { content: ['x'] }],
    ['object', { content: { a: 1 } }],
    ['unknown field authorId', { content: 'hi', authorId: 2 }],
    ['unknown field author', { content: 'hi', author: { id: 2 } }],
  ])('rejects %s', async (_label, body) => {
    await expect(run(body)).rejects.toMatchObject({ status: 400 });
  });
});
