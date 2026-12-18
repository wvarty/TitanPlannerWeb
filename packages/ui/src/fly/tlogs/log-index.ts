/** A telemetry log found: its path under the log folder, its size, and when it was last written (ms since 1970). */
export interface LogFile { relativePath: string; size: number; modified: number }
export interface Log {
  relativePath: string
  name: string
  /** the system ID's folder, and the board serial number's after it ("1", "1 · 12345"), or "" */
  system: string
  /** from its name; its last write when that doesn't say */
  start: number
  /** ms from its start to its last write, when its name gives its start */
  duration: number | undefined
  size: number
}
export interface LogGroup {
  key: string
  name: string
  /** last, and folded at first */
  aside: boolean
  logs: Log[]
}
export const NOT_SORTED = 'Not sorted yet', TOO_SMALL = 'Too small to play', NO_HEARTBEAT = 'Without a heartbeat'
/** longer than this, a last write is from something else than the recording */
const LONGEST_RUN = 2 * 24 * 3600_000
const acronyms = new Set(['VTOL', 'GCS', 'ADSB', 'SITL', 'UAV', 'IMU', 'GPS', 'ODID'])
const compare = (a: string, b: string) => {
  const x = a.toUpperCase(), y = b.toUpperCase()
  return x < y ? -1 : x > y ? 1 : 0
}

/** The logs as the planner sorts them, the group with the newest first and each newest first. TP Utilities/TelemetryLogIndex.cs. */
export function buildLogIndex(files: readonly LogFile[]): LogGroup[] {
  const groups = new Map<string, LogGroup>()
  for (const file of files) {
    const folders = file.relativePath.split(/[\\/]+/).filter(Boolean)
    const name = folders.pop() ?? ''
    const g = groupOf(folders)
    const id = g.key.toUpperCase()
    let group = groups.get(id)
    if (!group) groups.set(id, (group = { key: g.key, name: g.name, aside: g.aside, logs: [] }))
    const start = parseStart(name)
    const run = start === undefined ? 0 : file.modified - start
    group.logs.push({ relativePath: file.relativePath, name, system: g.system, start: start ?? file.modified, duration: run > 0 && run <= LONGEST_RUN ? run : undefined, size: file.size })
  }
  const all = [...groups.values()]
  for (const g of all) g.logs.sort((a, b) => b.start - a.start || compare(a.relativePath, b.relativePath))
  return all.sort((a, b) => Number(a.aside) - Number(b.aside) || b.logs[0]!.start - a.logs[0]!.start || compare(a.name, b.name))
}
function groupOf(folders: string[]): { key: string; name: string; aside: boolean; system: string } {
  const [first, second] = folders
  const rest = (from: number) => folders.slice(from).join(' · ')
  if (first === undefined) return { key: '', name: NOT_SORTED, aside: false, system: '' }
  const key = first.toUpperCase()
  if (key === 'SMALL' || key === 'BAD') return { key, name: key === 'SMALL' ? TOO_SMALL : NO_HEARTBEAT, aside: true, system: rest(1) }
  if (key === 'SITL' && second !== undefined) return { key: `SITL/${second}`, name: `SITL · ${typeName(second)}`, aside: false, system: rest(2) }
  return { key: first, name: typeName(first), aside: false, system: rest(1) }
}

/** When a log started, from the name the planner gives it, in the computer's time: "2026-12-14 00-55-01.tlog", "-1" after it for a second one. */
export function parseStart(name: string | null): number | undefined {
  const m = /^(\d{4})-(\d\d)-(\d\d) (\d\d)-(\d\d)-(\d\d)/.exec(name ?? '')
  if (!m) return undefined
  const [y, mo, d, h, mi, s] = m.slice(1).map(Number) as [number, number, number, number, number, number]
  const date = new Date(y, mo - 1, d, h, mi, s)
  // the 13th month, or the 31st of April
  return mo >= 1 && mo <= 12 && date.getMonth() === mo - 1 && date.getDate() === d && h < 24 && mi < 60 && s < 60 ? date.getTime() : undefined
}
/** FIXED_WING as Fixed Wing. A folder not named in capitals is the person's own, and named as it is. */
export function typeName(folder: string): string {
  if (/\p{Ll}/u.test(folder)) return folder
  return folder.split('_').filter(Boolean).map((w) => (acronyms.has(w) || /\d/.test(w) ? w : w.charAt(0) + w.slice(1).toLowerCase())).join(' ')
}

/** TP TelemetryLogs.FormatSize */
export const sizeText = (bytes: number): string => (bytes < 1024 * 1024 ? `${Math.trunc((bytes + 512) / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`)
const pad = (n: number) => String(n).padStart(2, '0')
/** "6:02", "1:02:03" */
export function durationText(ms: number, ceil = false): string {
  const s = Math.max(0, ceil ? Math.ceil(ms / 1000) : Math.floor(ms / 1000))
  const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60
  return h > 0 ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`
}

/** The path under the log folder; a log that isn't in it stands alone. */
export function relativeTo(root: string, path: string): string {
  const plain = (p: string) => p.replaceAll('\\', '/')
  const r = plain(root).replace(/\/+$/, ''), p = plain(path)
  return r !== '' && p.toLowerCase().startsWith(`${r.toLowerCase()}/`) ? p.slice(r.length + 1) : p.split('/').pop()!
}

/** The speeds TP offers. */
export const speeds = [0.1, 0.25, 0.5, 1, 2, 5, 10]
export const MIN_SPEED = 0.1, MAX_SPEED = 100
/** The list, with the speed it plays at if that is another. */
export const speedChoices = (now: number): number[] => (speeds.includes(now) ? speeds : [...speeds, now].sort((a, b) => a - b))
/** The + and - keys: one up or down over 1, else twice or half. TP BUT_speedup_Click. */
export function nextSpeed(now: number, up: boolean): number {
  const next = now > 1 ? now + (up ? 1 : -1) : now * (up ? 2 : 0.5)
  return Math.min(MAX_SPEED, Math.max(MIN_SPEED, Number(next.toFixed(3))))
}
