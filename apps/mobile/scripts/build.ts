import { cpSync } from 'node:fs'
import { join } from 'node:path'
import { build } from 'vite'
import { config, root as web } from '../../web/scripts/vite.ts'

/** The browser app's page with the native parts before it, into the folder the Android app carries. */
const root = join(import.meta.dirname, '..'), outDir = join(root, 'dist')
await build({ ...config, root, publicDir: join(web, 'public'), build: { ...config.build, outDir, sourcemap: false } })
cpSync(join(web, 'public'), outDir, { recursive: true })
