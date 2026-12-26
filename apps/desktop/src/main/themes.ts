/**
 * The person's own themes: in the data folder's `themes`, each a folder with a theme.json and maybe a theme.css, or one .json file.
 * They are read again when one is saved. docs/themes.md
 */
import { watch, type FSWatcher } from 'node:fs'
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { themeId, type ThemeSource } from '@tgcs/core/theme/index.ts'
import schema from '../../../../packages/core/data/themes/theme.schema.json'

const MOST = 1_000_000
async function text(path: string): Promise<string | undefined> {
  try {
    return (await stat(path)).size > MOST ? undefined : await readFile(path, 'utf8')
  } catch {
    return undefined
  }
}
export async function readOwnThemes(folder: string): Promise<ThemeSource[]> {
  const found = await readdir(folder, { withFileTypes: true }).catch(() => [])
  const all = await Promise.all(found.map(async (e): Promise<ThemeSource | undefined> => {
    const file = e.name.endsWith('.json'), id = file ? e.name.slice(0, -5) : e.name
    // what isn't named as a theme is none: the schema for an editor is one of these
    if (!themeId.safeParse(id).success) return undefined
    const json = await text(file ? join(folder, e.name) : join(folder, id, 'theme.json'))
    return json === undefined ? undefined : { id, json, css: file ? undefined : await text(join(folder, id, 'theme.css')) }
  }))
  // a folder before a file of the same name
  const byId = new Map<string, ThemeSource>()
  for (const s of all) if (s && (s.css !== undefined || !byId.has(s.id))) byId.set(s.id, s)
  return [...byId.values()].sort((a, b) => a.id.localeCompare(b.id, 'en'))
}

const told = new Set<() => void>()
let watcher: { folder: string; is: FSWatcher } | undefined
let timer: NodeJS.Timeout | undefined
/** Tells `changed` when a file in the folder does. A folder that isn't there is watched from when it is made here. */
export function onThemes(changed: () => void): () => void {
  told.add(changed)
  return () => {
    told.delete(changed)
    if (told.size) return
    clearTimeout(timer)
    watcher?.is.close()
    watcher = undefined
  }
}
export function watchThemes(folder: string): void {
  if (watcher?.folder === folder) return
  watcher?.is.close()
  watcher = undefined
  try {
    // an editor saves in several steps
    const is = watch(folder, { recursive: true, persistent: false }, () => {
      clearTimeout(timer)
      timer = setTimeout(() => { for (const tell of told) tell() }, 150)
    })
    // the folder was taken away
    is.on('error', () => {
      is.close()
      if (watcher?.is === is) watcher = undefined
    })
    watcher = { folder, is }
  } catch {
    // it isn't there
  }
}
/** Makes the folder, with the schema that lets an editor say what a theme can have. */
export async function prepareThemes(folder: string): Promise<void> {
  await mkdir(folder, { recursive: true })
  const path = join(folder, 'theme.schema.json'), now = `${JSON.stringify(schema, null, 2)}\n`
  if ((await text(path)) !== now) await writeFile(path, now)
  watchThemes(folder)
}
