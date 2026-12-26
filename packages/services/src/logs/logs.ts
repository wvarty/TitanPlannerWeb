/** Telemetry logs: the list, and sorting them into folders. TP Utilities/LogIndex and ExtLibs/Utilities/LogSort.cs. */
import type { SortedLogs, TlogEntry } from '@tgcs/core/api/services.ts'
import { MAV_TYPE, type MavFrame } from '@tgcs/core/mavlink/index.ts'
import { TlogFile } from '@tgcs/core/link/tlog.ts'
import { TlogLog } from '@tgcs/core/logs/index.ts'
import type { TlogRecord } from '@tgcs/core/logs/tlog.ts'
import { mkdir, open, readdir, readFile, rename, rm, stat } from 'node:fs/promises'
import { basename, dirname, extname, join, parse, resolve } from 'node:path'
import { forEachLimit, walk } from '../files.ts'
import { readFacts } from './dataflash.ts'
import { FileSource } from './source.ts'

export async function listTlogs(dir: string): Promise<TlogEntry[]> {
  const out: TlogEntry[] = []
  await forEachLimit(walk(dir), 16, async (path) => {
    if (extname(path).toLowerCase() !== '.tlog') return
    const s = await stat(path).catch(() => undefined)
    if (s) out.push({ path, name: basename(path), size: s.size, modified: s.mtimeMs })
  })
  return out.sort((a, b) => b.modified - a.modified || b.name.localeCompare(a.name))
}

/** AP_Int32 parameters are logged as signed values, even when used as unsigned ids. */
export function parseSystemId(value: string): number {
  const id = /^\s*[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?\s*$/i.test(value) ? Number(value) : NaN
  if (!Number.isInteger(id)) throw new TypeError(`${value} is not a system id`)
  if (id < -0x8000_0000 || id > 0xffff_ffff) throw new RangeError(`${value} is not a system id`)
  return id >>> 0
}

const typeName = (type: number): string => Object.entries(MAV_TYPE).find(([, v]) => v === type)?.[0] ?? String(type)

/** The folder a dataflash log belongs in; undefined when it doesn't say enough. */
async function dataflashFolder(log: string, text: boolean, signal: AbortSignal): Promise<string[] | undefined> {
  const facts = await readFacts(log, text, signal)
  let sysid = 0
  try {
    sysid = parseSystemId(String(facts.params.get('SYSID_THISMAV') ?? facts.params.get('MAV_SYSID')))
  } catch {
    // stays 0, as in TP
  }
  const said = facts.messages.map((m) => m.toLowerCase())
  const says = (word: string) => said.some((m) => m.includes(word))
  let type = 'GENERIC'
  if (says('copter')) {
    const frame = said.find((m) => m.includes('frame:')) ?? ''
    type = frame.includes('hexa') ? 'HEXAROTOR' : frame.includes('octo') ? 'OCTOROTOR' : 'QUADROTOR'
  }
  if (says('plane')) type = 'FIXED_WING'
  if (says('rover')) type = 'GROUND_ROVER'
  if (!facts.simulated && (sysid === 0 || type === 'GENERIC')) return undefined
  const serial = facts.params.get('BRD_SERIAL_NUM') ?? 0
  return [...(facts.simulated ? ['SITL'] : []), type, String(sysid), ...(serial ? [String(serial)] : [])]
}

function* framesOf(file: Uint8Array): Generator<MavFrame> {
  const log = new TlogFile(file)
  for (let r = log.read(0, 0); r; r = log.read(r.next, 0)) if (r.frame) yield r.frame
}
function telemetryFolder(frames: Iterable<MavFrame>): { folder: string[]; enough: boolean } {
  const beats: MavFrame[] = []
  let simulated = false
  let serial = 0
  for (const f of frames) {
    if (beats.length > 100) break
    // not what a ground station sent
    if (f.compid === 190) continue
    if (f.is('SIMSTATE') || f.is('HIL_CONTROLS')) simulated = true
    else if (f.is('HEARTBEAT')) beats.push(f)
    else if (f.is('PARAM_VALUE') && f.as('PARAM_VALUE').param_id === 'BRD_SERIAL_NUM') serial = Math.trunc(f.as('PARAM_VALUE').param_value)
  }
  const last = beats.at(-1)
  if (!last) return { folder: ['BAD'], enough: false }
  const type = (f: MavFrame) => f.as('HEARTBEAT').type
  const several = new Set(beats.map((f) => f.sysid * 256 + f.compid)).size > 1
  const vehicle = several ? (beats.findLast((f) => type(f) !== MAV_TYPE.ANTENNA_TRACKER && type(f) !== MAV_TYPE.GCS) ?? last) : last
  return {
    folder: [...(simulated ? ['SITL'] : []), typeName(type(vehicle)), String(vehicle.sysid), ...(serial ? [String(serial)] : [])],
    enough: beats.length > 100,
  }
}

/** A hundred heartbeats are usually well within this. */
const HEAD = 16 * 1024 * 1024
async function head(path: string): Promise<Buffer> {
  const f = await open(path, 'r')
  try {
    const b = Buffer.alloc(HEAD)
    const { bytesRead } = await f.read(b, 0, HEAD, 0)
    return b.subarray(0, bytesRead)
  } finally {
    await f.close()
  }
}

/** Moves a log with the files that go with it: the same name, then a dot. Never over one that is there.
 * `stays`: why the log itself did. */
async function moveLog(log: string, dir: string): Promise<{ moved: number; stays?: string | undefined }> {
  if (dirname(log) === dir) return { moved: 0 }
  const stem = parse(log).name
  await mkdir(dir, { recursive: true })
  let moved = 0
  let stays: string | undefined
  for (const name of await readdir(dirname(log))) {
    if (!name.startsWith(`${stem}.`)) continue
    const to = join(dir, name)
    const own = name === basename(log)
    if (await stat(to).catch(() => undefined)) {
      // unless it has just been moved there with another of its name
      if (own && await stat(log).catch(() => undefined)) stays = `There is one of that name in ${dir}`
      continue
    }
    await rename(join(dirname(log), name), to).then(() => moved++, (e: NodeJS.ErrnoException) => {
      // its .rlog may be on its way already, in its own turn
      if (own && e.code !== 'ENOENT') stays = e.message
    })
  }
  return { moved, stays }
}

export interface SortOptions {
  /** look in the subfolders as well, and at dataflash logs: TP's Sort TLogs. Otherwise what it does as it starts. */
  recursive: boolean
  /** logs being written */
  exclude: string[]
  signal: AbortSignal
  progress: (p: { percent: number; text: string }) => void
  /** leaves alone what changed this recently. Windows refuses to move a file in use; other systems don't. */
  quietMs?: number
}

/** TP LogSort.SortLogs. */
export async function sortLogs(dir: string, o: SortOptions): Promise<SortedLogs> {
  const exclude = new Set(o.exclude.map((p) => resolve(p)))
  const wanted = o.recursive ? /\.(tlog|rlog|bin|log)$/i : /\.(tlog|rlog)$/i
  const logs: string[] = []
  if (o.recursive) {
    for await (const path of walk(dir)) if (wanted.test(path)) logs.push(path)
  } else {
    for (const e of await readdir(dir, { withFileTypes: true }).catch(() => [])) if (e.isFile() && wanted.test(e.name)) logs.push(join(dir, e.name))
  }
  const result: SortedLogs = { moved: 0, deleted: 0, skipped: [] }
  const skip = (path: string, reason: string) => void result.skipped.push({ path, reason })
  let done = 0
  // a log moves with the files of its name (quad.tlog with quad.rlog and quad.tlog.param): once, by whichever comes first.
  // Two at once both counted what one moved on Windows.
  const groups = new Set<string>()
  await forEachLimit(logs, 2, async (log) => {
    try {
      const group = join(dirname(log), parse(log).name)
      if (groups.has(group)) return
      const s = await stat(log)
      if (exclude.has(resolve(log))) return skip(log, 'It is being written')
      if (Date.now() - s.mtimeMs < (o.quietMs ?? 60_000)) return skip(log, 'It changed less than a minute ago and may still be written')
      if (s.size === 0) {
        await rm(log)
        result.deleted++
        return
      }
      const folder = s.size <= 1024 ? ['SMALL'] : await folderOf(log, s.size, o.signal)
      if (!folder) return skip(log, 'It does not say which vehicle it is from')
      if (groups.has(group)) return
      groups.add(group)
      const { moved, stays } = await moveLog(log, join(dir, ...folder))
      result.moved += moved
      if (stays) skip(log, stays)
    } catch (e) {
      o.signal.throwIfAborted()
      // in use or unreadable: it stays where it is and the rest go on, as in TP. Gone, it went with another of its name
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') skip(log, (e as Error).message)
    } finally {
      o.progress({ percent: (++done * 100) / logs.length, text: `Sorting logs ${done} / ${logs.length}` })
    }
  }, o.signal)
  result.skipped.sort((a, b) => a.path.localeCompare(b.path))
  return result
}

async function folderOf(log: string, size: number, signal: AbortSignal): Promise<string[] | undefined> {
  const ext = extname(log).toLowerCase()
  if (ext === '.bin' || ext === '.log') return dataflashFolder(log, ext === '.log', signal)
  if (size <= HEAD) return telemetryFolder(framesOf(await readFile(log))).folder
  const start = telemetryFolder(framesOf(await head(log)))
  if (start.enough) return start.folder
  const source = await FileSource.open(log)
  try {
    const all = await TlogLog.open(source, { signal, pause: () => new Promise((r) => void setImmediate(r)) })
    const types = ['HEARTBEAT', 'SIMSTATE', 'HIL_CONTROLS', 'PARAM_VALUE'].filter((t) => all.formats.has(t))
    return telemetryFolder((function* () {
      for (const r of all.of(...types)) yield (r as TlogRecord).frame
    })()).folder
  } finally {
    await source.close()
  }
}
