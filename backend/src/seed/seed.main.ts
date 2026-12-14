import { runSeedCli } from './seed.cli.js';

// Entry point of `pnpm --filter backend seed` (compiled to dist/seed/seed.main.js).
process.exitCode = await runSeedCli();
