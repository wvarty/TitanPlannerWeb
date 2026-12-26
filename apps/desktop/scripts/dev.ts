// Vite serves the interface and updates it in place; a change to the other processes rebuilds them and restarts Electron.
import { spawn, type ChildProcess } from 'node:child_process'
import { join } from 'node:path'
import { context } from 'esbuild'
import { createServer } from 'vite'
import { copyNative, copyPython, nodeBuilds, renderer, root, type NativeSystem } from './build.ts'
import { ownBundle } from './dev-bundle.ts'

const electron = await ownBundle()
const server = await createServer({ ...renderer, logLevel: 'info', server: { port: 5173, host: 'localhost' } })
await server.listen()
const url = server.resolvedUrls?.local[0]
if (!url) throw new Error('Vite gave no address')

let app: ChildProcess | undefined
/** the one that was told to go and hasn't yet: the next starts as it does, since two can't run at once */
let going: ChildProcess | undefined
let timer: NodeJS.Timeout | undefined
const unbuilt = new Set(nodeBuilds.map((b) => b.outfile))

function start(): void {
  const child = spawn(electron, ['.', ...process.argv.slice(2)], { cwd: root, stdio: 'inherit', env: { ...process.env, TGCS_DEV_URL: url } })
  app = child
  child.on('exit', (code) => {
    if (app === child) process.exit(code ?? 0) // closed by the person, not by a restart
  })
}
function restart(): void {
  clearTimeout(timer)
  timer = setTimeout(() => {
    const old = app
    app = undefined
    // builds that end apart ask twice
    if (!old) return going ? undefined : start()
    going = old
    old.once('exit', () => {
      going = undefined
      start()
    })
    old.kill()
  }, 150)
}
// Electron goes with this script, however the script is ended
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, () => {
  app?.kill()
  process.exit(0)
})
process.on('exit', () => app?.kill())

// The page that a phone opens by the code in Connection, which Vite does not serve: built beside the app, as it starts
const page = spawn(process.execPath, [join(root, '../web/scripts/build.ts')], { stdio: ['ignore', 'ignore', 'inherit'] })
page.on('exit', (code) => console.log(code === 0 ? 'The page for phones is built.' : 'The page for phones could not be built: a code in Connection opens only in the Android app.'))
process.on('exit', () => page.kill())

await copyPython()
// serial ports and USB, for this computer only
await copyNative([`${process.platform}-${process.arch}` as NativeSystem])
for (const options of nodeBuilds) {
  const c = await context({
    ...options,
    // the build's own plugins first: the one for native modules most of all
    plugins: [...(options.plugins ?? []), {
      name: 'restart',
      setup: (b) => b.onEnd((r) => {
        if (r.errors.length) return
        unbuilt.delete(options.outfile)
        if (unbuilt.size === 0) restart()
      }),
    }],
  })
  await c.watch()
}
