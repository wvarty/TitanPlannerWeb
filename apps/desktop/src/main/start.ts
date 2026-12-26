/** The first of the installed app: starts the newest code there is, an update's or its own. It comes with a whole package only: keep it small. */
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { app } from 'electron'
import { failed, newest, readInstalled, trying, works, type Start } from './code.ts'

const own = import.meta.dirname, installed = readInstalled(own)
const folder = join(process.env['TGCS_USER_DATA'] ?? app.getPath('userData'), 'app')
let code = own
try {
  const found = newest(folder, installed)
  if (found) {
    trying(found)
    code = found
  }
} catch (e) {
  console.error('The updates were not read', e)
}
Object.assign(globalThis, { tgcsStart: { ...installed, folder, works: () => { if (code !== own) works(code) } } satisfies Start })
try {
  await import(pathToFileURL(join(code, 'main.mjs')).href)
} catch (e) {
  if (code === own) throw e
  console.error(`${code} does not start`, e)
  failed(code)
  // anew, not from here: half of it may have been done
  if (process.env['TGCS_TEST'] !== '1') app.relaunch(process.env['APPIMAGE'] ? { execPath: process.env['APPIMAGE'], args: process.argv.slice(1) } : {})
  app.exit(1)
}
