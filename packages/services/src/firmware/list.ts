/** ArduPilot's firmware list and its files, kept on disk. TP APFirmware.GetList. */
import { CUBEPILOT_URL, FACETS, MANIFEST_URL, matches, newest, optionsOf, parseManifest, type Facet, type FirmwareInfo, type Selection } from '@tgcs/core/firmware/manifest.ts'
import type { FirmwareChoice, FirmwareList } from '@tgcs/core/api/services-firmware.ts'
import { createHash } from 'node:crypto'
import { readFile, stat, utimes } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { gunzip } from 'node:zlib'
import { downloadFiles, type Fetch } from '../http.ts'

const ROWS = 100
/** Firmware comes out a few times a day at most. */
const FRESH = 3_600_000

export class FirmwareLibrary {
  readonly #dir: string
  readonly #fetch: Fetch
  readonly #offline: () => boolean
  #list: FirmwareInfo[] | undefined
  #file = 0
  #checked = 0
  #old = false
  #loading: Promise<FirmwareInfo[]> | undefined

  constructor(dir: string, fetch: Fetch, offline: () => boolean) {
    this.#dir = dir
    this.#fetch = fetch
    this.#offline = offline
  }

  all(progress?: (percent: number) => void): Promise<FirmwareInfo[]> {
    if (this.#list && Date.now() - this.#checked < (this.#old ? 10_000 : FRESH)) return Promise.resolve(this.#list)
    return (this.#loading ??= this.#load(progress).finally(() => (this.#loading = undefined)))
  }
  /** The list if it has come: a board's name doesn't wait for the internet. */
  get loaded(): FirmwareInfo[] {
    return this.#list ?? []
  }

  async #load(progress?: (percent: number) => void): Promise<FirmwareInfo[]> {
    const main = join(this.#dir, 'manifest.json.gz')
    const cubepilot = join(this.#dir, 'cubepilot.json')
    const before = (await stat(main).catch(() => undefined))?.mtimeMs
    this.#old = this.#offline()
    if (!this.#offline()) {
      // a manifest that is there stays when the new one can't be fetched, and then it is an old one
      const reached = await this.#fetch(MANIFEST_URL, { method: 'HEAD', signal: AbortSignal.timeout(10_000) }).then((r) => r.ok, () => false)
      this.#old = !reached
      if (reached) await downloadFiles(this.#fetch, [{ url: MANIFEST_URL, path: main }], undefined, (p) => progress?.(p.total ? (p.done / p.total) * 100 : -1)).catch(() => (this.#old = true))
      if (reached) await downloadFiles(this.#fetch, [{ url: CUBEPILOT_URL, path: cubepilot }]).catch(() => undefined)
    }
    const now = (await stat(main).catch(() => undefined))?.mtimeMs
    if (now === undefined) throw new Error("The list of firmware couldn't be downloaded. Check the internet connection, then open this page again. A firmware file can still be loaded.")
    this.#checked = Date.now()
    if (this.#list && now === before && now === this.#file) return this.#list
    const list = parseManifest((await promisify(gunzip)(await readFile(main))).toString())
    const more = await readFile(cubepilot, 'utf8').then(parseManifest).catch((): FirmwareInfo[] => [])
    this.#file = now
    return (this.#list = [...list, ...more])
  }

  async summary(progress?: (percent: number) => void): Promise<FirmwareList> {
    const list = await this.all(progress)
    return { versions: { OFFICIAL: newest(list, 'OFFICIAL'), BETA: newest(list, 'BETA'), DEV: newest(list, 'DEV') }, fetched: this.#file, old: this.#old }
  }
  async choose(selection: Selection, boardIds?: number[]): Promise<FirmwareChoice> {
    const list = (await this.all()).filter((f) => f.format !== 'zip' && (!boardIds || boardIds.includes(f.boardId)))
    const found = matches(list, selection)
    return { options: Object.fromEntries(FACETS.map((f) => [f, optionsOf(list, selection, f)])) as Record<Facet, string[]>, firmware: found.slice(0, ROWS), total: found.length }
  }

  /** The file behind an entry of the list. Only those are fetched. */
  async file(url: string, signal: AbortSignal, progress: (percent: number) => void): Promise<string> {
    if (!(await this.all()).some((f) => f.url === url)) throw new Error("This firmware isn't on the list any more. Open the page again.")
    return this.fetchFile(url, signal, progress)
  }
  async fetchFile(url: string, signal: AbortSignal, progress: (percent: number) => void): Promise<string> {
    const name = decodeURIComponent(new URL(url).pathname.split('/').at(-1) ?? '').replace(/[^\w.-]/g, '_')
    const path = join(this.#dir, 'files', createHash('sha256').update(url).digest('hex').slice(0, 16), name)
    const have = await stat(path).then(() => true, () => false)
    if (this.#offline()) {
      if (!have) throw new Error("This firmware hasn't been downloaded, and the app is set to work offline.")
      return path
    }
    await downloadFiles(this.#fetch, [{ url, path }], signal, (p) => progress(p.total ? (p.done / p.total) * 100 : -1))
    // kept: the last ones used, by their date
    if (have) await utimes(path, new Date(), (await stat(path)).mtime)
    return path
  }
}
