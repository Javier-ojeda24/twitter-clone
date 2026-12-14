import { Injectable, NotFoundException, PipeTransform } from '@nestjs/common';

/** Largest value of the 32-bit integer column backing Tweet.id. */
export const MAX_TWEET_ID = 2_147_483_647;

/**
 * Turns the :id param into a positive integer. Anything else (text, zero,
 * negatives, decimals, ids beyond the Int range) cannot name an existing tweet,
 * so it yields 404 "Tweet not found" rather than 400 or a database error.
 */
@Injectable()
export class ParseTweetIdPipe implements PipeTransform<string, number> {
  transform(value: string): number {
    if (!/^[1-9][0-9]*$/.test(value)) {
      throw new NotFoundException({ message: 'Tweet not found' });
    }
    const id = Number(value);
    if (id > MAX_TWEET_ID) {
      throw new NotFoundException({ message: 'Tweet not found' });
    }
    return id;
  }
}
