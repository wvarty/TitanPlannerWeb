/** MAVFtp's downloads and uploads. TP Controls/MavFTPUI.cs. */
import { mkdir, writeFile } from 'node:fs/promises'
import { join, parse } from 'node:path'
import { ftpMethods, type FtpProgress } from '@tgcs/core/api/ftp.ts'
import { ftpCrc32, type FtpFileInfo, type MavFtp } from '@tgcs/core/ftp/index.ts'
import type { FeatureFactory } from '@tgcs/core/host/feature.ts'
import { CancelledError } from '@tgcs/core/link/index.ts'

/**
 * The vehicle chooses these names: only the last part counts, without what Windows doesn't allow in one. Undefined for one
 * that is no name.
 */
export function safeName(name: string): string | undefined {
  const last = name.split(/[\\/]/).pop()!
  // eslint-disable-next-line no-control-regex
  const safe = last.replace(/[<>:"|?*\u0000-\u001f]/g, '_').replace(/[. ]+$/, '')
  if (safe === '') return undefined
  return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(safe) ? `_${safe}` : safe
}
/** Writes it beside what is there: "LOG (2).BIN" where LOG.BIN is. */
async function writeNew(folder: string, name: string, data: Uint8Array): Promise<string> {
  const { name: stem, ext } = parse(name)
  for (let n = 1; ; n++) {
    const file = join(folder, n === 1 ? name : `${stem} (${n})${ext}`)
    try {
      await writeFile(file, data, { flag: 'wx' })
      return file
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e
    }
  }
}
const isReal = (e: FtpFileInfo): boolean => e.name !== '' && e.name !== '.' && e.name !== '..'

interface Wanted { path: string; size: number; folder: string; name: string }
/** The files of a folder and of those in it. A folder is made even where it is empty. */
async function filesOf(ftp: MavFtp, path: string, into: string, refused: string[], signal: AbortSignal, say: (text: string) => void): Promise<Wanted[]> {
  say(`Getting the list of files in ${path}`)
  await mkdir(into, { recursive: true })
  const out: Wanted[] = []
  for (const e of await ftp.listDirectory(path, { signal })) {
    if (!isReal(e)) continue
    const name = safeName(e.name), from = `${path.replace(/\/+$/, '')}/${e.name}`
    if (name === undefined) refused.push(from)
    else if (e.isDirectory) out.push(...(await filesOf(ftp, from, join(into, name), refused, signal, say)))
    else out.push({ path: from, size: e.size, folder: into, name })
  }
  return out
}

export const ftpFiles: FeatureFactory<typeof ftpMethods> = (ctx) => ({
  handlers: {
    'ftp.download': async ({ vehicle, folder, burst, items }, { signal, progress }) => {
      const ftp = ctx.ftp(vehicle)
      const files: string[] = [], refused: string[] = [], wanted: Wanted[] = []
      const tell = (p: Partial<FtpProgress> & { text: string }) => { progress({ percent: -1, done: 0, total: 0, ...p }) }
      for (const i of items) {
        const name = safeName(i.path)
        if (name === undefined) refused.push(i.path)
        else if (i.isDirectory) wanted.push(...(await filesOf(ftp, i.path, join(folder, name), refused, signal, (text) => { tell({ text }) })))
        else wanted.push({ path: i.path, size: i.size, folder, name })
      }
      const total = wanted.reduce((n, w) => n + w.size, 0)
      let before = 0
      for (const w of wanted) {
        if (signal.aborted) throw new CancelledError()
        const at = (bytes: number) => {
          const done = Math.min(total, before + Math.min(bytes, w.size))
          tell({ text: `Downloading ${w.name}`, done, total, percent: total ? (done * 100) / total : -1 })
        }
        at(0)
        const data = await ftp.getFile(w.path, { signal, burst, onProgress: (_text, _percent, bytes) => { at(bytes ?? 0) } })
        files.push(await writeNew(w.folder, w.name, data))
        before += w.size
      }
      return { files, refused }
    },
    'ftp.upload': async ({ vehicle, path, data }, { signal, progress }) => {
      const ftp = ctx.ftp(vehicle), total = data.length, name = path.slice(path.lastIndexOf('/') + 1)
      await ftp.uploadFile(path, data, { signal, onProgress: (_text, percent, done = 0) => { progress({ percent, text: `Uploading ${name}`, done, total }) } })
      progress({ percent: -1, text: 'Checking the copy', done: total, total })
      if ((await ftp.calcFileCrc32(path, { signal })) !== ftpCrc32(0, data)) throw new Error("The copy on the vehicle isn't the same as the file. Upload it again.")
    },
    'ftp.crc': ({ vehicle, path }, { signal }) => ctx.ftp(vehicle).calcFileCrc32(path, { signal }),
  },
})
