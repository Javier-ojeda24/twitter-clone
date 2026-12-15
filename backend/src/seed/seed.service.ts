import { PasswordService } from '../auth/password.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { PlannedUser, SAMPLE_PASSWORD, buildSeedPlan } from './seed.plan.js';

export interface SeedCount {
  /** Rows inserted by this run. */
  created: number;
  /** Rows of the seed dataset now present in the database. */
  total: number;
}
export interface SeedSummary {
  users: SeedCount;
  tweets: SeedCount;
  follows: SeedCount;
  likes: SeedCount;
}
export interface SeedOptions {
  /** End of the tweet date window; defaults to the current hour (UTC). */
  reference?: Date;
}

const HOUR = 3_600_000;
const tweetKey = (authorId: number, content: string) => `${authorId}\u0000${content}`;
const pairKey = (a: number, b: number) => `${a}:${b}`;

/**
 * Idempotent seeding through natural keys: users by email, tweets by
 * (author, content), follows and likes by their unique pairs. Re-running
 * inserts only what is missing and never rewrites existing rows (so existing
 * password hashes and dates stay untouched). The password is hashed outside the
 * transaction, only for users that do not exist yet.
 */
export async function runSeed(
  prisma: PrismaService,
  passwords: Pick<PasswordService, 'hash'>,
  options: SeedOptions = {},
): Promise<SeedSummary> {
  const reference = options.reference ?? new Date(Math.floor(Date.now() / HOUR) * HOUR);
  const plan = buildSeedPlan(reference);

  const existing = await prisma.user.findMany({
    where: { email: { in: plan.users.map((u) => u.email) } },
    select: { email: true },
  });
  const known = new Set(existing.map((u) => u.email));
  const newUsers = plan.users.filter((u) => !known.has(u.email));
  const userRows: (PlannedUser & { passwordHash: string })[] = [];
  for (const u of newUsers) {
    userRows.push({ ...u, passwordHash: await passwords.hash(SAMPLE_PASSWORD) });
  }

  return prisma.$transaction(
    async (tx) => {
      const createdUsers = await tx.user.createMany({ data: userRows });
      const users = await tx.user.findMany({
        where: { email: { in: plan.users.map((u) => u.email) } },
        select: { id: true, email: true },
      });
      const idOf = new Map(users.map((u) => [u.email, u.id]));
      const ids = users.map((u) => u.id);

      const haveTweets = await tx.tweet.findMany({
        where: { authorId: { in: ids } },
        select: { authorId: true, content: true },
      });
      const tweetsPresent = new Set(haveTweets.map((t) => tweetKey(t.authorId, t.content)));
      const createdTweets = await tx.tweet.createMany({
        data: plan.tweets
          .map((t) => ({ authorId: idOf.get(t.email)!, content: t.content, createdAt: t.createdAt }))
          .filter((t) => !tweetsPresent.has(tweetKey(t.authorId, t.content))),
      });
      const tweetRows = await tx.tweet.findMany({
        where: { authorId: { in: ids } },
        select: { id: true, authorId: true, content: true },
      });
      const tweetId = new Map(tweetRows.map((t) => [tweetKey(t.authorId, t.content), t.id]));

      // SQLite does not support createMany({ skipDuplicates }), so existing
      // unique pairs are filtered out by hand, like the tweets above.
      const haveFollows = await tx.follow.findMany({
        where: { followerId: { in: ids } },
        select: { followerId: true, followingId: true },
      });
      const followsPresent = new Set(haveFollows.map((f) => pairKey(f.followerId, f.followingId)));
      const createdFollows = await tx.follow.createMany({
        data: plan.follows
          .map((f) => ({
            followerId: idOf.get(f.follower)!,
            followingId: idOf.get(f.following)!,
            createdAt: f.createdAt,
          }))
          .filter((f) => !followsPresent.has(pairKey(f.followerId, f.followingId))),
      });

      const haveLikes = await tx.like.findMany({
        where: { userId: { in: ids } },
        select: { userId: true, tweetId: true },
      });
      const likesPresent = new Set(haveLikes.map((l) => pairKey(l.userId, l.tweetId)));
      const createdLikes = await tx.like.createMany({
        data: plan.likes
          .map((l) => {
            const tweet = plan.tweets[l.tweetIndex];
            return {
              userId: idOf.get(l.email)!,
              tweetId: tweetId.get(tweetKey(idOf.get(tweet.email)!, tweet.content))!,
              createdAt: l.createdAt,
            };
          })
          .filter((l) => !likesPresent.has(pairKey(l.userId, l.tweetId))),
      });

      return {
        users: { created: createdUsers.count, total: plan.users.length },
        tweets: { created: createdTweets.count, total: plan.tweets.length },
        follows: { created: createdFollows.count, total: plan.follows.length },
        likes: { created: createdLikes.count, total: plan.likes.length },
      };
    },
    { timeout: 60_000 },
  );
}
