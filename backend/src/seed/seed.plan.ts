import { SEED_USERS } from './seed.data.js';

/** Shared sample password of every seed user (documented in the README). */
export const SAMPLE_PASSWORD = 'Password123!';
/** Tweets are spread over this many days before the reference date. */
export const SEED_REFERENCE_WINDOW_DAYS = 6;
/** Fixed PRNG seed: same seed, same content, graph and offsets on every run. */
export const SEED_PRNG_SEED = 20260101;

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

export interface PlannedUser {
  email: string;
  username: string;
  usernameKey: string;
  name: string;
  bio: string;
}
export interface PlannedTweet {
  email: string;
  content: string;
  createdAt: Date;
}
export interface PlannedFollow {
  follower: string;
  following: string;
  createdAt: Date;
}
export interface PlannedLike {
  /** Email of the user who likes. */
  email: string;
  /** Index into `SeedPlan.tweets`. */
  tweetIndex: number;
  createdAt: Date;
}
export interface SeedPlan {
  users: PlannedUser[];
  tweets: PlannedTweet[];
  follows: PlannedFollow[];
  likes: PlannedLike[];
}

/** mulberry32: tiny seeded PRNG returning floats in [0, 1). */
function createRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Probability that any given user likes a tweet of the author at `index`. */
function likeProbability(authorIndex: number): number {
  if (authorIndex < 2) return 0.6; // the two popular users
  if (authorIndex < 4) return 0.3;
  return 0.12;
}

/**
 * Builds the whole dataset without touching the database. Only dates depend on
 * `reference`; content, graph and like choices depend on the fixed PRNG seed,
 * and the PRNG is consumed in a fixed order so the output is reproducible.
 */
export function buildSeedPlan(reference: Date): SeedPlan {
  const random = createRandom(SEED_PRNG_SEED);
  const ref = reference.getTime();
  const emails = SEED_USERS.map((u) => `${u.key}@example.com`);
  const n = SEED_USERS.length;

  const users: PlannedUser[] = SEED_USERS.map((u, i) => ({
    email: emails[i],
    username: u.username,
    usernameKey: u.username.toLowerCase(),
    name: u.name,
    bio: u.bio,
  }));

  const tweets: PlannedTweet[] = [];
  SEED_USERS.forEach((u, i) => {
    for (const content of u.tweets) {
      const minutesAgo = 10 + Math.floor(random() * (SEED_REFERENCE_WINDOW_DAYS * 24 * 60 - 10));
      tweets.push({ email: emails[i], content, createdAt: new Date(ref - minutesAgo * MINUTE) });
    }
  });

  // Follow graph. Edges are collected in a Map keyed by pair so duplicates collapse.
  const edges = new Map<string, [number, number]>();
  const addEdge = (from: number, to: number) => {
    if (from !== to) edges.set(`${from}>${to}`, [from, to]);
  };
  for (let i = 0; i < n; i++) {
    addEdge(i, (i + 1) % n); // ring: everyone follows the next two users,
    addEdge(i, (i + 2) % n); // so everyone has >= 2 followers and followings
    if (i % 2 === 0) addEdge(i, (i + n - 1) % n); // reciprocal pairs
    if (i >= 2) addEdge(i, i % 2); // everybody follows the two popular users
  }
  for (let i = 0; i < n; i++) {
    for (let extra = 0; extra < 2; extra++) addEdge(i, Math.floor(random() * n));
  }
  const follows: PlannedFollow[] = [...edges.values()].map(([from, to]) => ({
    follower: emails[from],
    following: emails[to],
    createdAt: new Date(ref - Math.floor(random() * SEED_REFERENCE_WINDOW_DAYS * 24 * 60) * MINUTE - DAY),
  }));

  // Cross-likes: every other user may like each tweet; no self-likes.
  const authorIndex = new Map(emails.map((e, i) => [e, i]));
  const likes: PlannedLike[] = [];
  tweets.forEach((tweet, tweetIndex) => {
    const author = authorIndex.get(tweet.email)!;
    for (let i = 0; i < n; i++) {
      if (i === author || random() >= likeProbability(author)) continue;
      const delay = (5 + Math.floor(random() * 720)) * MINUTE;
      likes.push({
        email: emails[i],
        tweetIndex,
        createdAt: new Date(Math.min(ref, tweet.createdAt.getTime() + delay)),
      });
    }
  });

  return { users, tweets, follows, likes };
}
