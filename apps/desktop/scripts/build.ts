import { existsSync } from 'node:fs'
import { cp, mkdir, readdir, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import type { BuildOptions, Plugin } from 'esbuild'
import { build } from 'esbuild'
import { build as viteBuild, type InlineConfig, type Plugin as VitePlugin } from 'vite'
import react from '@vitejs/plugin-react'
import { config as web } from '../../web/scripts/vite.ts'

export const root = join(import.meta.dirname, '..')
/** Where the build goes. scripts/e2e.ts gives each run of the tests one of its own, as a build starts by emptying this. */
const dist = process.env['TPN_DIST'] ?? join(root, 'dist')

const require = createRequire(import.meta.url)
const desktop = createRequire(require.resolve('serialport'))
const services = createRequire(join(root, '../../packages/services/package.json'))
/** the systems packages are made for, and what each native package calls them */
const systems = {
  'darwin-arm64': { serialport: 'darwin-x64+arm64', usb: 'darwin-arm64' },
  'darwin-x64': { serialport: 'darwin-x64+arm64', usb: 'darwin-x64' },
  'win32-x64': { serialport: 'win32-x64', usb: 'win32-x64-msvc' },
  'linux-x64': { serialport: 'linux-x64', usb: 'linux-x64-gnu' },
}
export type NativeSystem = keyof typeof systems
/**
 * The native packages' own parts go into dist/native and are loaded from there: no package is needed beside the build, and one
 * for Windows can be made on a Mac. All are N-API, which runs in any Electron.
 */
export async function copyNative(only = Object.keys(systems) as NativeSystem[]): Promise<void> {
  const to = join(dist, 'native')
  await rm(to, { recursive: true, force: true })
  await mkdir(to, { recursive: true })
  const prebuilds = join(dirname(desktop.resolve('@serialport/bindings-cpp/package.json')), 'prebuilds')
  const usb = createRequire(services.resolve('usb'))
  for (const s of only) {
    const { serialport, usb: usbName } = systems[s]
    // Electron for Linux is built against glibc
    const file = (await readdir(join(prebuilds, serialport))).find((n) => n.endsWith('.node') && !n.includes('musl'))
    if (!file) throw new Error(`serialport has no native part for ${s}`)
    await cp(join(prebuilds, serialport, file), join(to, `serialport-${s}.node`))
    let from: string
    try {
      from = usb.resolve(`@node-usb/usb-${usbName}`)
    } catch {
      // a Mac of the other kind: pnpm-workspace.yaml's supportedArchitectures has what packages are made for
      if (s === 'darwin-x64' || s === 'darwin-arm64') continue
      throw new Error(`usb has no native part for ${s}: run pnpm install`)
    }
    await cp(from, join(to, `usb-${usbName}.node`))
  }
}
const nativeLoader: Plugin = {
  name: 'native',
  setup(b) {
    const load = (file: string) => ({ contents: `module.exports = require(require('node:path').join(__dirname, 'native', ${file}))`, loader: 'js' as const })
    b.onResolve({ filter: /^node-gyp-build$/ }, () => ({ path: 'serialport', namespace: 'native' }))
    b.onResolve({ filter: /^@node-usb\/usb-[^/]+$/ }, ({ path }) => ({ path, namespace: 'native' }))
    // looked for first, beside the package, in a checkout of it; and its version is checked only when asked for
    b.onResolve({ filter: /^\.\/usb\..*\.node$|^@node-usb\/.*package\.json$/ }, ({ path }) => ({ path, namespace: 'missing' }))
    // ssh2 tries these and does without (ADR 0010)
    b.onResolve({ filter: /sshcrypto\.node$|^cpu-features$/ }, ({ path }) => ({ path, namespace: 'missing' }))
    b.onLoad({ filter: /.*/, namespace: 'missing' }, () => ({ contents: 'throw new Error("not here")', loader: 'js' }))
    b.onLoad({ filter: /.*/, namespace: 'native' }, ({ path }) => (path === 'serialport'
      ? { contents: "module.exports = () => require(require('node:path').join(__dirname, 'native', `serialport-${process.platform}-${process.arch}.node`))", loader: 'js' }
      : load(JSON.stringify(`${path.replace('@node-usb/', '')}.node`))))
  },
}

const node = (entry: string, out: string): BuildOptions => ({
  absWorkingDir: root, entryPoints: [entry], outfile: join(dist, out), bundle: true, platform: 'node', target: 'node24', format: 'esm',
  external: ['electron'],
  // the releases page updates come from; without one a build has no updates (spec D-14 is open)
  // TPN_CHANNEL: 'release' for one from main; any other is a development build, and its window says so
  define: { TPN_UPDATE_URL: JSON.stringify(process.env['TPN_UPDATE_URL'] ?? ''), TPN_CHANNEL: JSON.stringify(process.env['TPN_CHANNEL'] ?? '') },
  plugins: [nativeLoader], sourcemap: true, logLevel: 'warning', legalComments: 'none',
  // for CommonJS packages that are bundled and require Node's modules
  banner: { js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url); const __dirname = import.meta.dirname;" },
})
export const nodeBuilds: BuildOptions[] = [
  node('src/main/index.ts', 'main.mjs'),
  node('src/linkhost/index.ts', 'linkhost.mjs'),
  node('src/services/index.ts', 'services.mjs'),
  // a script's thread, beside the Python it loads
  node('../../packages/outputs/src/scripts-worker.ts', 'scripts/worker.mjs'),
  // a sandboxed preload can only be CommonJS
  { ...node('src/preload/index.ts', 'preload.cjs'), format: 'cjs', banner: {} },
]
/** A page that is registered and not written yet says so, in place of failing every test. A real build does fail. */
const unwritten: VitePlugin = {
  name: 'unwritten', enforce: 'pre',
  resolveId(id, from) {
    if (!from || !/\.(page|windows)\.ts$/.test(from) || !/^\.{1,2}\/.*\.tsx$/.test(id) || existsSync(join(dirname(from), id))) return null
    console.warn(`Not written yet: ${id} of ${from}`)
    return `\0unwritten:${id}`
  },
  load: (id) => (id.startsWith('\0unwritten:') ? `export default () => { throw new Error(${JSON.stringify(`${id.slice(11)} is not written yet`)}) }` : null),
}
/**
 * Every style of the app in one layer, under the theme's (packages/ui/src/theme/theme.ts), so that a theme's rule wins without having
 * to be more particular than the one it changes; and under that what no theme can change.
 */
const layers: VitePlugin = {
  name: 'layers', enforce: 'pre',
  transform(code, id) {
    if (!id.endsWith('.css')) return null
    return { code: `@layer guard,app,theme;@layer ${id.endsWith('/theme/guard.css') ? 'guard' : 'app'}{${code}\n}`, map: null }
  },
}
export const renderer: InlineConfig = {
  configFile: false, root: join(root, 'renderer'), plugins: [layers, react(), ...(process.env['TPN_DIST'] ? [unwritten] : [])], logLevel: 'warn',
  worker: { format: 'es' },
  // a pre-bundled copy is not the one whose worker packages/ui/src/map/worker.ts names
  optimizeDeps: { exclude: ['maplibre-gl'] },
  // Electron's own Chromium is the only browser
  build: { outDir: join(dist, 'renderer'), emptyOutDir: true, target: 'chrome140', chunkSizeWarningLimit: 4000, assetsInlineLimit: 0, sourcemap: true },
}

/** Python for the Scripts tab, 13.5 MB: whole files that its thread reads, so they stay out of the archive too. */
export async function copyPython(): Promise<void> {
  const from = dirname(createRequire(join(root, '../../packages/outputs/package.json')).resolve('pyodide/package.json'))
  await mkdir(join(dist, 'scripts'), { recursive: true })
  for (const f of ['pyodide.mjs', 'pyodide.asm.mjs', 'pyodide.asm.wasm', 'python_stdlib.zip', 'pyodide-lock.json', 'package.json']) await cp(join(from, f), join(dist, 'scripts', f))
}

export async function run(): Promise<void> {
  await rm(dist, { recursive: true, force: true })
  await Promise.all([...nodeBuilds.map((o) => build(o)), viteBuild(renderer),
    // the page that a phone joined to this app gets
    viteBuild({ ...web, build: { ...web.build, outDir: join(dist, 'web'), sourcemap: false } }), copyNative(), copyPython()])
}
if (import.meta.main) await run()
