/** Writes packages/ui/src/help/licenses.json: every package that comes with the app, with its license's text. Run it after a dependency changed: node tools/licenses/generate.ts */
import { existsSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const root = join(import.meta.dirname, '../..')
interface Manifest { name: string; version: string; license?: string | { type: string }; dependencies?: Record<string, string>; optionalDependencies?: Record<string, string> }
const read = (dir: string) => JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as Manifest
/** As Node finds it: the nearest node_modules above. */
function find(name: string, from: string): string | undefined {
  for (let d = from; ; d = dirname(d)) {
    const at = join(d, 'node_modules', name)
    if (existsSync(join(at, 'package.json'))) return realpathSync(at)
    if (d === dirname(d)) return undefined
  }
}
const found = new Map<string, { name: string; version: string; license: string; text: string }>()
function walk(dir: string, own: boolean): void {
  const m = read(dir)
  const key = `${m.name}@${m.version}`
  if (!own) {
    if (found.has(key)) return
    const file = readdirSync(dir).find((f) => /^(licen[cs]e|copying)(\.|-|$)/i.test(f))
    found.set(key, { name: m.name, version: m.version, license: typeof m.license === 'string' ? m.license : m.license?.type ?? '', text: file ? readFileSync(join(dir, file), 'utf8').trim() : '' })
  }
  for (const name of Object.keys({ ...m.dependencies, ...m.optionalDependencies })) {
    const at = find(name, dir)
    // a package for another system is not installed
    if (at && !name.startsWith('@tgcs/')) walk(at, false)
  }
}
for (const dir of [...readdirSync(join(root, 'packages')).map((p) => join(root, 'packages', p)), join(root, 'apps/desktop')]) if (existsSync(join(dir, 'package.json'))) walk(dir, true)
// Electron is a development dependency by its name only: the app is built on it
const electron = find('electron', join(root, 'apps/desktop'))
if (electron) found.set('electron', { name: 'electron', version: read(electron).version, license: 'MIT', text: readFileSync(join(electron, 'LICENSE'), 'utf8').trim() })
const list = [...found.values()].sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version))
writeFileSync(join(root, 'packages/ui/src/help/licenses.json'), `${JSON.stringify(list, null, 1)}\n`)
console.log(`${list.length} packages; licenses: ${[...new Set(list.map((l) => l.license))].join(', ')}; without a text: ${list.filter((l) => !l.text).map((l) => l.name).join(', ') || 'none'}`)
