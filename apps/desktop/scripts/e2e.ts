/** Builds the app into a folder of its own, runs the Playwright tests on it with the arguments given, and removes it. */
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join } from 'node:path'

const root = join(import.meta.dirname, '..')
// inside the package, so that serialport is found from it
await mkdir(join(root, '.builds'), { recursive: true })
const dist = await mkdtemp(join(root, '.builds', 'e2e-'))
const run = async (args: string[]): Promise<number> => {
  const child = spawn(process.execPath, args, { cwd: root, stdio: 'inherit', env: { ...process.env, TGCS_DIST: dist } })
  const [code] = (await once(child, 'exit')) as [number | null]
  return code ?? 1
}
try {
  const require = createRequire(import.meta.url)
  const playwright = require.resolve('@playwright/test/cli')
  // Electron has no install step: its package downloads the program the first time it is loaded. Here, once, and not
  // in two of Playwright's workers at the same time, where the first app started while the other wrote it.
  require('electron')
  // files being written as this reads them are whole a little later
  let failed = await run([join(root, 'scripts', 'build.ts')])
  for (let again = 0; failed && again < 4; again++) {
    console.warn('The build failed; trying again in 30 s')
    await new Promise((r) => setTimeout(r, 30_000))
    failed = await run([join(root, 'scripts', 'build.ts')])
  }
  process.exitCode = failed || (await run([playwright, 'test', ...process.argv.slice(2).filter((a) => a !== '--')]))
} finally {
  await rm(dist, { recursive: true, force: true })
}
