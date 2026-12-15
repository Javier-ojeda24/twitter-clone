import Database from 'better-sqlite3';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const MIGRATIONS_DIR = join(import.meta.dirname, '../../prisma/migrations');

export interface TestDatabase {
  /** Prisma/SQLite connection URL for the temporary database. */
  url: string;
  /** Removes the temporary database files. */
  cleanup: () => void;
}

/**
 * Creates an isolated SQLite file in the OS temp directory and applies every
 * real Prisma migration to it, so tests run against the production schema.
 */
export function createTestDatabase(): TestDatabase {
  const dir = mkdtempSync(join(tmpdir(), 'twitter-clone-test-'));
  const file = join(dir, 'test.db');

  const database = new Database(file);
  const migrations = readdirSync(MIGRATIONS_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  for (const migration of migrations) {
    const sql = readFileSync(join(MIGRATIONS_DIR, migration, 'migration.sql'), 'utf8');
    database.exec(sql);
  }
  database.close();

  return {
    url: `file:${file.replaceAll('\\', '/')}`,
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  };
}
