import { execFileSync } from 'node:child_process'
import { cp, readFile, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { root } from './build.ts'

const require = createRequire(import.meta.url)
const stock = require('electron') as unknown as string

/**
 * macOS names the app menu, the Dock and Cmd+Tab after the bundle, which nothing at run time changes: from the source
 * that is Electron.app's "Electron". A copy of it with the packaged app's name and icon, made once for each Electron
 * version, in .builds. The packages get theirs from electron-builder (productName).
 */
export async function ownBundle(): Promise<string> {
  if (process.platform !== 'darwin') return stock
  const { productName } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8')) as { productName: string }
  const { version } = require('electron/package.json') as { version: string }
  const app = join(root, '.builds', 'dev', `${productName}.app`)
  const program = join(app, 'Contents', 'MacOS', 'Electron')
  const made = join(root, '.builds', 'dev', 'made-from')
  if ((await readFile(made, 'utf8').catch(() => '')) === `${version}\n`) return program
  await rm(join(root, '.builds', 'dev'), { recursive: true, force: true })
  await cp(join(stock, '..', '..', '..'), app, { recursive: true, verbatimSymlinks: true })
  const plist = join(app, 'Contents', 'Info.plist')
  for (const key of ['CFBundleName', 'CFBundleDisplayName']) execFileSync('plutil', ['-replace', key, '-string', productName, plist])
  await cp(join(root, 'resources', 'icon.icns'), join(app, 'Contents', 'Resources', 'electron.icns'))
  // the changed bundle is signed again, as for this computer only; Apple silicon runs nothing unsigned
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'ignore' })
  await writeFile(made, `${version}\n`)
  return program
}
