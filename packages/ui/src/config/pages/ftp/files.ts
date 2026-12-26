import type { FtpFile } from '@tgcs/core/api/link.ts'

/** A place on the vehicle: "/" is the top. Its virtual folders, such as @SYS, have no slash before them. */
export const joinPath = (folder: string, name: string): string => (folder === '/' ? (name.startsWith('@') ? name : `/${name}`) : `${folder}/${name}`)
/** "/APM/LOGS" as the places on the way to it. */
export function crumbs(path: string): { name: string; path: string }[] {
  const out = [{ name: 'Vehicle', path: '/' }]
  for (const name of path.split('/').filter(Boolean)) out.push({ name, path: joinPath(out.at(-1)!.path, name) })
  return out
}
export const parentOf = (path: string): string => crumbs(path).at(-2)?.path ?? '/'

export interface Entry { name: string; path: string; isDirectory: boolean; size: number; modified: number | undefined }
/** What a folder has, without "." and "..", and with @SYS at the top, which firmware before 4.6 doesn't list. TP FileBrowser.cs. */
export function entriesOf(folder: string, files: readonly FtpFile[]): Entry[] {
  const out = files.filter((f) => f.name !== '' && f.name !== '.' && f.name !== '..')
    .map((f) => ({ name: f.name.replace(/^\/+/, ''), path: joinPath(folder, f.name.replace(/^\/+/, '')), isDirectory: f.isDirectory, size: f.size, modified: f.modified }))
  if (folder === '/' && !out.some((e) => e.name === '@SYS')) out.push({ name: '@SYS', path: '@SYS', isDirectory: true, size: 0, modified: undefined })
  return out
}
export function typeOf(e: Entry): string {
  if (e.isDirectory) return 'Folder'
  const dot = e.name.lastIndexOf('.')
  return dot > 0 && dot < e.name.length - 1 ? `${e.name.slice(dot + 1).toUpperCase()} file` : 'File'
}
export type SortBy = 'name' | 'type' | 'size' | 'date'
const order = new Intl.Collator('en', { numeric: true, sensitivity: 'base' })
/** Folders first, whichever way round. */
export function sorted(entries: readonly Entry[], by: SortBy, descending: boolean): Entry[] {
  const d = descending ? -1 : 1
  const compare = (a: Entry, b: Entry) =>
    by === 'size' ? a.size - b.size : by === 'date' ? (a.modified ?? 0) - (b.modified ?? 0) : by === 'type' ? order.compare(typeOf(a), typeOf(b)) : 0
  return [...entries].sort((a, b) => Number(b.isDirectory) - Number(a.isDirectory) || d * (compare(a, b) || order.compare(a.name, b.name)))
}
export function sizeText(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`
  const [n, unit] = bytes < 1e6 ? [bytes / 1e3, 'kB'] : bytes < 1e9 ? [bytes / 1e6, 'MB'] : [bytes / 1e9, 'GB']
  return `${n.toFixed(1)} ${unit}`
}
export function dateText(ms: number | undefined): string {
  if (!ms) return ''
  const t = new Date(ms), two = (n: number) => String(n).padStart(2, '0')
  return `${t.getFullYear()}-${two(t.getMonth() + 1)}-${two(t.getDate())} ${two(t.getHours())}:${two(t.getMinutes())}`
}
const count = (n: number, of: string) => `${n} ${of}${n === 1 ? '' : 's'}`
/** "2 folders, 3 files picked, 1.2 MB" */
export function summary(entries: readonly Entry[], picked: ReadonlySet<string>): string {
  const some = entries.filter((e) => picked.has(e.name)), of = some.length > 0 ? some : entries
  const folders = of.filter((e) => e.isDirectory).length, files = of.length - folders
  const parts = [folders > 0 && count(folders, 'folder'), (files > 0 || folders === 0) && count(files, 'file')].filter(Boolean)
  return `${parts.join(', ')}${some.length > 0 ? ' picked' : ''}${files > 0 ? `, ${sizeText(of.reduce((n, e) => n + (e.isDirectory ? 0 : e.size), 0))}` : ''}`
}
/** What a deletion asks. TP DeleteToolStripMenuItem_Click. */
export function deleteQuestion(items: readonly Entry[]): string {
  const folders = items.some((e) => e.isDirectory)
  const what = items.length > 1 ? `these ${items.length}${folders ? ' files and folders, with everything in the folders,' : ' files'}`
    : folders ? `the folder ${items[0]!.name} and everything in it` : items[0]!.name
  return `Delete ${what} from the vehicle? This can't be undone.`
}
/** Why a name can't be one on the vehicle. */
export const badName = (name: string): string | undefined =>
  name.trim() === '' ? 'It needs a name' : /[/\\\0]/.test(name) ? 'A name has no slashes' : name === '.' || name === '..' ? 'Not a name' : undefined

/** What was dropped or picked: folders to make, outermost first, and files, each with its place under the open folder. */
export interface Upload { folders: string[]; files: { path: string; file: File }[] }
export async function uploadOf(items: readonly FileSystemEntry[]): Promise<Upload> {
  const out: Upload = { folders: [], files: [] }
  const add = async (e: FileSystemEntry, at: string): Promise<void> => {
    const path = `${at}${e.name}`
    if (e.isFile) {
      out.files.push({ path, file: await new Promise<File>((resolve, reject) => { (e as FileSystemFileEntry).file(resolve, reject) }) })
      return
    }
    out.folders.push(path)
    const reader = (e as FileSystemDirectoryEntry).createReader()
    // it gives a hundred at a time
    for (;;) {
      const some = await new Promise<FileSystemEntry[]>((resolve, reject) => { reader.readEntries(resolve, reject) })
      if (some.length === 0) break
      for (const s of some) await add(s, `${path}/`)
    }
  }
  for (const e of items) await add(e, '')
  return out
}
