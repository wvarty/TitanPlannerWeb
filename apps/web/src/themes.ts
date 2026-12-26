/** The person's own themes, in the browser's storage: the data folder's `themes`, as apps/desktop/src/main/themes.ts has them on a disk. docs/themes.md */
import path from 'path-browserify'
import { themeId, type ThemeSource } from '@tgcs/core/theme/index.ts'
import schema from '../../../packages/core/data/themes/theme.schema.json'
import { dataDir, fileAt, list, makeFolder, write } from './files.ts'

export const themesDir = `${dataDir}/themes`
const MOST = 1_000_000
async function text(at: string): Promise<string | undefined> {
  try {
    const file = await fileAt(at)
    return file.size > MOST ? undefined : await file.text()
  } catch {
    return undefined
  }
}
export async function readOwnThemes(folder = themesDir): Promise<ThemeSource[]> {
  const byId = new Map<string, ThemeSource>()
  for (const { name, directory } of await list(folder).catch(() => [])) {
    if (!directory && !name.endsWith('.json')) continue
    const id = directory ? name : name.slice(0, -5)
    // what isn't named as a theme is none: the schema for an editor is one of these
    if (!themeId.safeParse(id).success) continue
    const json = await text(directory ? path.join(folder, id, 'theme.json') : path.join(folder, name))
    // a folder before a file of the same name
    if (json !== undefined && (directory || !byId.has(id))) byId.set(id, { id, json, css: directory ? await text(path.join(folder, id, 'theme.css')) : undefined })
  }
  return [...byId.values()].sort((a, b) => a.id.localeCompare(b.id, 'en'))
}
/** Makes the folder, with the schema that lets an editor say what a theme can have. */
export async function prepareThemes(folder = themesDir): Promise<void> {
  await makeFolder(folder)
  await write(path.join(folder, 'theme.schema.json'), new Blob([`${JSON.stringify(schema, null, 2)}\n`]))
}
