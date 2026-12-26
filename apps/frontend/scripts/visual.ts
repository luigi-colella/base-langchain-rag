// Run the screenshot tests in the official Playwright image (docs/development/testing.md#screenshot-tests),
// whatever the machine: build the app, then run Playwright in a container of the image whose
// version is the installed @playwright/test. Arguments go to Playwright, e.g. `--update-snapshots`
// or a test file.
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const frontend = join(import.meta.dirname, '..')
const { version } = JSON.parse(
  readFileSync(join(frontend, 'node_modules', '@playwright', 'test', 'package.json'), 'utf8'),
) as { version: string }

function run(command: string, args: string[]): void {
  const { status, error } = spawnSync(command, args, { cwd: frontend, stdio: 'inherit' })
  if (error !== undefined || status !== 0) {
    process.exit(status ?? 1)
  }
}

// `npm run build`, without a shell.
run(process.execPath, ['node_modules/typescript/bin/tsc', '-b'])
run(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--logLevel', 'warn'])
// On Linux and macOS the files the container writes keep the user's ownership.
const user = process.getuid === undefined || process.getgid === undefined ? [] : ['--user', `${String(process.getuid())}:${String(process.getgid())}`]
run('docker', [
  'run',
  '--rm',
  '--ipc=host',
  ...user,
  '--volume',
  `${frontend}:/work`,
  '--workdir',
  '/work',
  `mcr.microsoft.com/playwright:v${version}-noble`,
  'node',
  'node_modules/@playwright/test/cli.js',
  'test',
  '--config',
  'playwright.visual.config.ts',
  ...process.argv.slice(2),
])
