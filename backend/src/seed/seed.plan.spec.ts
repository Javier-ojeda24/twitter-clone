import { describe, expect, it } from 'vitest';
import {
  SAMPLE_PASSWORD,
  SEED_REFERENCE_WINDOW_DAYS,
  buildSeedPlan,
} from './seed.plan.js';

const REFERENCE = new Date('2026-03-15T12:00:00.000Z');
const points = (s: string) => [...s].length;

describe('buildSeedPlan', () => {
  const plan = buildSeedPlan(REFERENCE);

  it('is deterministic for the same reference date', () => {
    expect(buildSeedPlan(REFERENCE)).toEqual(plan);
  });

  it('shifts only dates when the reference changes, not content or graph', () => {
    const other = buildSeedPlan(new Date('2030-01-01T00:00:00.000Z'));
    expect(other.users).toEqual(plan.users);
    expect(other.tweets.map((t) => t.content)).toEqual(plan.tweets.map((t) => t.content));
    expect(other.follows.map((f) => [f.follower, f.following])).toEqual(
      plan.follows.map((f) => [f.follower, f.following]),
    );
    expect(other.likes.map((l) => [l.email, l.tweetIndex])).toEqual(
      plan.likes.map((l) => [l.email, l.tweetIndex]),
    );
  });

  it('documents a sample password that satisfies the 8-128 rule', () => {
    expect(SAMPLE_PASSWORD).toBe('Password123!');
    expect(SAMPLE_PASSWORD.length).toBeGreaterThanOrEqual(8);
    expect(SAMPLE_PASSWORD.length).toBeLessThanOrEqual(128);
  });

  it('has >= 12 valid, unique users with example.com emails', () => {
    expect(plan.users.length).toBeGreaterThanOrEqual(12);
    for (const u of plan.users) {
      expect(u.username).toMatch(/^[A-Za-z0-9_]{3,20}$/);
      expect(u.usernameKey).toBe(u.username.toLowerCase());
      expect(u.email).toMatch(/^[a-z]+@example\.com$/);
      expect(points(u.name)).toBeGreaterThanOrEqual(1);
      expect(points(u.name)).toBeLessThanOrEqual(50);
      expect(points(u.bio)).toBeLessThanOrEqual(160);
    }
    expect(new Set(plan.users.map((u) => u.email)).size).toBe(plan.users.length);
    expect(new Set(plan.users.map((u) => u.usernameKey)).size).toBe(plan.users.length);
  });

  it('has >= 60 distinct tweets of 1-280 code points, every user writes some', () => {
    expect(plan.tweets.length).toBeGreaterThanOrEqual(60);
    for (const t of plan.tweets) {
      expect(points(t.content)).toBeGreaterThanOrEqual(1);
      expect(points(t.content)).toBeLessThanOrEqual(280);
      expect(t.content).toBe(t.content.trim());
      expect(t.content.toLowerCase()).not.toContain('lorem ipsum');
    }
    const keys = plan.tweets.map((t) => `${t.email}|${t.content}`);
    expect(new Set(keys).size).toBe(keys.length);
    const authors = new Set(plan.tweets.map((t) => t.email));
    for (const u of plan.users) expect(authors.has(u.email)).toBe(true);
  });

  it('includes emoji tweets and at least two long tweets near 280 code points', () => {
    const emoji = plan.tweets.filter((t) => /\p{Extended_Pictographic}/u.test(t.content));
    expect(emoji.length).toBeGreaterThanOrEqual(2);
    const long = plan.tweets.filter((t) => points(t.content) >= 250);
    expect(long.length).toBeGreaterThanOrEqual(2);
  });

  it('spreads createdAt over the window before the reference, never in the future', () => {
    const days = new Set<string>();
    for (const t of plan.tweets) {
      expect(t.createdAt.getTime()).toBeLessThanOrEqual(REFERENCE.getTime());
      expect(t.createdAt.getTime()).toBeGreaterThanOrEqual(
        REFERENCE.getTime() - SEED_REFERENCE_WINDOW_DAYS * 86_400_000,
      );
      days.add(t.createdAt.toISOString().slice(0, 10));
    }
    expect(days.size).toBeGreaterThanOrEqual(3);
  });

  it('gives every user >= 2 followers and >= 2 followings, no self or duplicate follows', () => {
    const pairs = plan.follows.map((f) => `${f.follower}>${f.following}`);
    expect(new Set(pairs).size).toBe(pairs.length);
    for (const f of plan.follows) expect(f.follower).not.toBe(f.following);
    for (const u of plan.users) {
      expect(plan.follows.filter((f) => f.follower === u.email).length).toBeGreaterThanOrEqual(2);
      expect(plan.follows.filter((f) => f.following === u.email).length).toBeGreaterThanOrEqual(2);
    }
  });

  it('contains reciprocal follow pairs', () => {
    const set = new Set(plan.follows.map((f) => `${f.follower}>${f.following}`));
    const reciprocal = plan.follows.filter((f) => set.has(`${f.following}>${f.follower}`));
    expect(reciprocal.length).toBeGreaterThanOrEqual(4);
  });

  it('has >= 100 unique cross-likes, no self-likes, like dates not before the tweet', () => {
    expect(plan.likes.length).toBeGreaterThanOrEqual(100);
    const keys = plan.likes.map((l) => `${l.email}|${l.tweetIndex}`);
    expect(new Set(keys).size).toBe(keys.length);
    const likers = new Set<string>();
    for (const l of plan.likes) {
      const tweet = plan.tweets[l.tweetIndex];
      expect(tweet).toBeDefined();
      expect(tweet.email).not.toBe(l.email);
      expect(l.createdAt.getTime()).toBeGreaterThanOrEqual(tweet.createdAt.getTime());
      expect(l.createdAt.getTime()).toBeLessThanOrEqual(REFERENCE.getTime());
      likers.add(l.email);
    }
    expect(likers.size).toBe(plan.users.length);
  });

  it('makes the first users clearly more popular than the rest', () => {
    const followers = (email: string) => plan.follows.filter((f) => f.following === email).length;
    const likesReceived = (email: string) =>
      plan.likes.filter((l) => plan.tweets[l.tweetIndex].email === email).length;
    const [top, ...rest] = plan.users;
    const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
    expect(followers(top.email)).toBeGreaterThan(median(rest.map((u) => followers(u.email))));
    expect(likesReceived(top.email)).toBeGreaterThan(2 * median(rest.map((u) => likesReceived(u.email))));
  });
});
