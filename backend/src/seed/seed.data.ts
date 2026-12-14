/**
 * Static seed content. Order matters: the first users are the "popular" ones
 * (see seed.plan.ts), and the order drives the deterministic follow graph.
 */
export interface SeedUserData {
  /** Local part of the email (`<key>@example.com`). */
  key: string;
  username: string;
  name: string;
  bio: string;
  tweets: string[];
}

export const SEED_USERS: SeedUserData[] = [
  {
    key: 'ana',
    username: 'ana_walker',
    name: 'Ana Walker',
    bio: 'Product designer. Coffee, trails and tiny interfaces.',
    tweets: [
      'Shipped a redesign of our onboarding today. Fewer steps, clearer copy, and nobody had to read a tooltip. Small wins add up. 🎉',
      'Hot take: the best interface is the one you stop noticing.',
      'Spent the morning sketching on paper instead of Figma. Ideas come out messier but much faster.',
      'Reminder that accessibility is not a feature you add at the end. Contrast, focus states and keyboard navigation from day one.',
      'Sunday hike, zero notifications, one very muddy dog. 🥾🐶',
      'I keep a folder of "things that delighted me" from apps I use. Today I added a subtle haptic on a toggle. Tiny, perfect, and it made the whole screen feel alive. Design systems are great, but these little moments are what people remember and tell their friends about.',
    ],
  },
  {
    key: 'ben',
    username: 'ben_carter',
    name: 'Ben Carter',
    bio: 'Backend engineer. SQL enthusiast. Will talk about indexes for free.',
    tweets: [
      'Added a composite index and a 900ms query became 3ms. Never underestimate EXPLAIN.',
      'Unpopular opinion: SQLite is enough for way more projects than people admit.',
      'Code review tip: read the tests first. They tell you what the author thinks the code does.',
      'Cursor pagination beats offset pagination once your table grows. Your future self will thank you. 📈',
      'Friday deploy? No. I like my weekends. Ship on Tuesday, sleep on Saturday.',
      'Today I deleted 1,200 lines of code and the app got faster, the tests got simpler and the bug count went down. The best refactor is the one where you realise a whole layer was never needed. Be brave, read the diff twice, run the suite, and then delete with confidence.',
    ],
  },
  {
    key: 'chloe',
    username: 'chloe_hayes',
    name: 'Chloe Hayes',
    bio: 'Frontend dev. CSS grid fan. Learning to love TypeScript generics.',
    tweets: [
      'CSS grid + container queries = layouts that finally make sense.',
      'Dark mode is not just inverting colors. It is a whole new set of decisions. 🌙',
      'Wrote my first custom hook that I actually reuse everywhere. Growth!',
      'Mobile first is a mindset: start with the smallest screen and let the layout earn its extra space.',
      'Debugging tip: if the bug disappears when you add a console.log, you have a timing issue.',
    ],
  },
  {
    key: 'dan',
    username: 'dan_morgan',
    name: 'Dan Morgan',
    bio: 'DevOps by day, home-lab tinkerer by night.',
    tweets: [
      'My home server just hit 200 days of uptime. Do not touch anything.',
      'Automate the boring things, but write the runbook first.',
      'Docker compose up and everything works on the first try. I do not trust it.',
      'Backups are not real until you have tested a restore. 💾',
      'Coffee number three. The pipeline is green. Life is good.',
    ],
  },
  {
    key: 'emma',
    username: 'emma_brooks',
    name: 'Emma Brooks',
    bio: 'Writer and part-time developer. I turn bugs into short stories.',
    tweets: [
      'Documentation is a love letter to the person who joins the team next year.',
      'Finished a chapter and a pull request on the same day. Best Wednesday ever. ✍️',
      'Naming things is hard because naming things is really deciding what things are.',
      'Rubber duck debugging works. Writing the bug report often works even better.',
      'Reading a long novel on the train and ignoring every Slack message. No regrets.',
    ],
  },
  {
    key: 'felix',
    username: 'felix_ward',
    name: 'Felix Ward',
    bio: 'Mobile developer. Pixels, gestures and way too many simulators.',
    tweets: [
      'Gesture handling is 10% code and 90% edge cases.',
      'My simulator has more battery cycles than my actual phone.',
      'Shipped version 2.0 today. The store review took longer than the feature. 😅',
      'Test on a real, old, slow device. It is humbling and it finds everything.',
      'Animations should explain, not decorate.',
    ],
  },
  {
    key: 'grace',
    username: 'grace_lee',
    name: 'Grace Lee',
    bio: 'Data analyst. I make spreadsheets behave.',
    tweets: [
      'A chart without a clear question is just decoration.',
      'Cleaned a dataset for three hours. The bug was a trailing space. Of course it was.',
      'Median over mean, almost every time. Fight me. 📊',
      'Learning SQL window functions and honestly feeling like a wizard.',
      'Please label your axes. Please.',
    ],
  },
  {
    key: 'henry',
    username: 'henry_adams',
    name: 'Henry Adams',
    bio: 'Security curious. Password manager evangelist.',
    tweets: [
      'Use a password manager. Use a long, unique passphrase. Turn on two-factor. That covers most of it.',
      'Never log secrets. Never. Not even in debug mode "just for a minute".',
      'Hashing is not encryption. If you take one thing from today, take that. 🔐',
      'Rate limit your login endpoint. Your future incident report will be shorter.',
      'Reading about argon2 parameters on a Sunday morning. This is my idea of fun.',
    ],
  },
  {
    key: 'isla',
    username: 'isla_reed',
    name: 'Isla Reed',
    bio: 'QA engineer. I break things politely.',
    tweets: [
      'Found a bug by pasting an emoji into the name field. 🪲 Always test with emoji.',
      'A good bug report has steps, expected result, actual result and a screenshot.',
      'The test passes on my machine is not a testing strategy.',
      'Flaky tests are bugs with a sense of humor.',
      'Today I learned that the empty string is the most dangerous input. Followed closely by whitespace.',
    ],
  },
  {
    key: 'jack',
    username: 'jack_foster',
    name: 'Jack Foster',
    bio: 'Indie hacker building small tools that do one thing well.',
    tweets: [
      'Launched a tiny side project this weekend. Three users so far, two of them are my family. 🚀',
      'Build the smallest thing that could possibly be useful, then listen.',
      'Revenue today: 4 dollars. Motivation today: unlimited.',
      'Cut a feature before launch and nobody noticed. Cut another one.',
      'Working from a cafe with great wifi and terrible chairs.',
    ],
  },
  {
    key: 'kate',
    username: 'kate_murphy',
    name: 'Kate Murphy',
    bio: 'Engineering manager. Fewer meetings, better docs.',
    tweets: [
      'The best thing a manager can do is remove a blocker before anyone asks.',
      'Cancel the recurring meeting. See if anyone notices. Most of the time, nobody does.',
      'Feedback is a gift, but wrap it with context and be specific.',
      'Celebrate the release, then write the retro while the memories are fresh. 🎈',
      'Hiring tip: ask candidates about a bug they are proud of fixing.',
    ],
  },
  {
    key: 'liam',
    username: 'liam_scott',
    name: 'Liam Scott',
    bio: 'Learning to code at 35. Still amazed every time it compiles.',
    tweets: [
      'Day 120 of learning to code: I finally understand what a promise is. Kind of.',
      'Built a todo app. Everyone builds a todo app. Mine has dark mode. 😎',
      'Error messages are just very rude documentation.',
      'Asked a dumb question on the forum and got a kind, detailed answer. This community rocks.',
      'Semicolons: still my nemesis.',
    ],
  },
  {
    key: 'maya',
    username: 'maya_patel',
    name: 'Maya Patel',
    bio: 'Full-stack developer and amateur baker. Both involve a lot of waiting.',
    tweets: [
      'My sourdough starter has a name now. It is called Git, because it keeps branching.',
      'Pair programming with a junior dev taught me more than any book this year.',
      'Wrote the migration, ran it twice, and the second run did nothing. Idempotency is beautiful. ✨',
      'Small pull requests get reviewed in minutes. Giant ones get reviewed in weeks.',
      'Rainy day, fresh bread, and a failing test I finally understand. Perfect.',
    ],
  },
  {
    key: 'noah',
    username: 'noah_kim',
    name: 'Noah Kim',
    bio: 'Open source contributor. Typo fixes count.',
    tweets: [
      'Opened my first pull request to a big open source project. It was a typo fix. It got merged. 🙌',
      'Read the contributing guide. Then read it again. Maintainers are people too.',
      'Open source is mostly patience, issues and kind replies.',
      'Star a repo, then actually read its code. You will learn a lot more.',
      'Good first issue labels are the unsung heroes of the internet.',
    ],
  },
];
