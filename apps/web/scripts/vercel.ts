// Builds the page and its relay as Vercel takes them, into .vercel/output: https://vercel.com/docs/build-output-api. docs/adr/0018-vercel.md
import { cp, mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { build } from 'vite'
import { policy } from './pages.ts'
import { config, dist, root } from './vite.ts'

const out = join(root, '../../.vercel/output'), relay = join(out, 'functions/relay.func')
await rm(out, { recursive: true, force: true })
await mkdir(relay, { recursive: true })
await build({ ...config, build: { ...config.build, sourcemap: false } })
await cp(dist, join(out, 'static'), { recursive: true })
await build({
  configFile: false, root, publicDir: false, logLevel: 'warn', ssr: { noExternal: true },
  build: { ssr: join(root, 'scripts/vercel-relay.ts'), outDir: relay, emptyOutDir: true, target: 'node22', rollupOptions: { output: { entryFileNames: 'index.mjs' } } },
})
const json = (path: string, value: unknown) => writeFile(join(out, path), `${JSON.stringify(value, null, 2)}\n`)
await json('functions/relay.func/.vc-config.json', {
  runtime: 'nodejs22.x', handler: 'index.mjs', launcherType: 'Nodejs', shouldAddHelpers: false,
  // a tile of heights is larger than an answer that is not streamed may be
  supportsResponseStreaming: true, maxDuration: 60,
})
await json('config.json', {
  version: 3,
  routes: [
    { src: '/relay/.*', dest: '/relay' },
    { src: '/.*', headers: { 'Content-Security-Policy': policy, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-cache' }, continue: true },
    // those names change with what is in them
    { src: '/assets/.*', headers: { 'Cache-Control': 'max-age=31536000, immutable' }, continue: true },
    { handle: 'filesystem' },
    { src: '/.*', status: 404 },
  ],
})
