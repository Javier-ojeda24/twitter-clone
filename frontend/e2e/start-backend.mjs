// Starts the real NestJS backend for the e2e run (cross-platform, no bash).
// 1. builds the backend (prisma client + nest build), 2. creates a FRESH temp SQLite file under the OS temp dir,
// 3. applies the migrations with `prisma migrate deploy`, 4. runs dist/main.js in this process.
// The temp dir is removed when Playwright stops this process.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const backend = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', 'backend')
// Playwright stops this process with a hard kill on Windows (no exit handlers), so sweep dirs left by earlier runs.
for (const old of readdirSync(tmpdir())) {
  const p = join(tmpdir(), old)
  if (old.startsWith('twitter-clone-e2e-') && Date.now() - statSync(p).mtimeMs > 60 * 60 * 1000) rmSync(p, { recursive: true, force: true })
}
const dir = mkdtempSync(join(tmpdir(), 'twitter-clone-e2e-'))
const databaseUrl = `file:${join(dir, 'e2e.db').replaceAll(sep, '/')}`
// Uploads live inside the temp dir too: hermetic (never in the repo working tree) and removed with it.
const uploadDir = join(dir, 'uploads')
const env = { ...process.env, DATABASE_URL: databaseUrl, UPLOAD_DIR: uploadDir, PORT: process.env.E2E_BACKEND_PORT ?? '4501' }
delete env.NODE_ENV // the sid cookie must not be Secure over plain http

function run(args) {
  const r = spawnSync(process.execPath, args, { cwd: backend, env, stdio: 'inherit' })
  if (r.status !== 0) {
    cleanup()
    process.exit(r.status ?? 1)
  }
}
function cleanup() {
  try {
    rmSync(dir, { recursive: true, force: true })
  } catch {
    // best effort: the OS temp dir is disposable
  }
}
for (const signal of ['SIGINT', 'SIGTERM', 'SIGBREAK']) {
  process.on(signal, () => {
    cleanup()
    process.exit(0)
  })
}
process.on('exit', cleanup)

const prismaCli = join(backend, 'node_modules', 'prisma', 'build', 'index.js')
const nestCli = join(backend, 'node_modules', '@nestjs', 'cli', 'bin', 'nest.js')
if (!existsSync(prismaCli) || !existsSync(nestCli)) {
  console.error('Backend dependencies are missing. Run `pnpm install` at the repo root first.')
  cleanup()
  process.exit(1)
}
run([prismaCli, 'generate'])
run([nestCli, 'build'])
run([prismaCli, 'migrate', 'deploy'])

Object.assign(process.env, env)
await import(pathToFileURL(join(backend, 'dist', 'main.js')).href)
