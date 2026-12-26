/** The plugins in {data}/plugins: a folder for each, with its plugin.json. TP PluginLoader.cs LoadAll. */
import { mkdir, readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { PluginFolder, pluginServicesMethods } from '@tgcs/core/api/plugins.ts'
import type { Handlers } from '@tgcs/core/rpc/index.ts'

export async function listPlugins(path: string): Promise<PluginFolder[]> {
  await mkdir(path, { recursive: true })
  const folders = (await readdir(path, { withFileTypes: true })).filter((f) => (f.isDirectory() || f.isSymbolicLink()) && !f.name.startsWith('.'))
  return Promise.all(folders.map(async ({ name }): Promise<PluginFolder> => {
    try {
      return { folder: name, manifest: JSON.parse((await readFile(join(path, name, 'plugin.json'), 'utf8')).replace(/^\uFEFF/, '')) as unknown }
    } catch (e) {
      return { folder: name, error: (e as { code?: string }).code === 'ENOENT' ? 'It has no plugin.json' : `plugin.json: ${e instanceof Error ? e.message : String(e)}` }
    }
  })).then((list) => list.sort((a, b) => (a.folder < b.folder ? -1 : 1)))
}
export const pluginHandlers = (dataDir: string): Handlers<typeof pluginServicesMethods> => {
  const path = join(dataDir, 'plugins')
  return { 'plugins.list': async () => ({ path, folders: await listPlugins(path) }) }
}
