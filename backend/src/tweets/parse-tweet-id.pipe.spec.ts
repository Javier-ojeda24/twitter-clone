import { NotFoundException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { MAX_TWEET_ID, ParseTweetIdPipe } from './parse-tweet-id.pipe.js';

const pipe = new ParseTweetIdPipe();

describe('ParseTweetIdPipe', () => {
  it.each([
    ['1', 1],
    ['42', 42],
    [String(MAX_TWEET_ID), MAX_TWEET_ID],
  ])('parses %s', (raw, expected) => {
    expect(pipe.transform(raw)).toBe(expected);
  });

  it.each([
    'abc',
    '0',
    '-1',
    '1.5',
    '',
    ' 1',
    '1 ',
    '01',
    '+1',
    '1e3',
    '0x10',
    String(MAX_TWEET_ID + 1),
    '99999999999999999999',
  ])('answers 404 "Tweet not found" for %j', (raw) => {
    expect(() => pipe.transform(raw)).toThrow(NotFoundException);
    expect(() => pipe.transform(raw)).toThrow('Tweet not found');
  });
});
