/** The logs on the vehicle: their list, and what is being done with them. It goes on while its page is not shown. TP Controls/Logs/DataflashLogs.cs. */
import { create } from 'zustand'
import type { LogDownloadProgress, VehicleLog } from '@tgcs/core/api/logs.ts'
import type { VehicleKey } from '@tgcs/core/api/link.ts'
import { confirm } from '../components/index.ts'
import { durationText, sizeText } from '../fly/tlogs/log-index.ts'
import { link, readField, useVehicles } from '../stores/index.ts'

export type StatusTone = 'info' | 'done' | 'warning' | 'error'
export interface Listed { logs: VehicleLog[]; ticked: ReadonlySet<number>; /** where those downloaded since are */ saved: ReadonlyMap<number, string> }
export interface Status { text: string; tone: StatusTone }
export interface Job { kind: 'list' | 'download' | 'stream'; vehicle: VehicleKey; stop: AbortController; stopping: boolean; /** 0 to 100; -1 when that isn't known */ percent: number; /** the log that is coming, and its own percent */ log?: number; logPercent?: number }
export const useDataflash = create<{ lists: Readonly<Record<VehicleKey, Listed>>; job: Job | undefined; status: Status | undefined; lastFile: string | undefined }>(() => ({ lists: {}, job: undefined, status: undefined, lastFile: undefined }))
const set = useDataflash.setState
const say = (text: string, tone: StatusTone = 'info') => set({ status: { text, tone } })
const jobIs = (part: Partial<Job>) => set((s) => (s.job ? { job: { ...s.job, ...part } } : s))
const listIs = (vehicle: VehicleKey, part: Partial<Listed>) => set((s) => ({ lists: { ...s.lists, [vehicle]: { ...(s.lists[vehicle] ?? { logs: [], ticked: new Set(), saved: new Map() }), ...part } } }))

const MB = 1024 * 1024
/** TP LogDownloadText */
export const countText = (n: number, noun: string): string => `${n} ${noun}${n === 1 ? '' : 's'}`
/**
 * "Downloading log 7 (2 of 3)  ·  3.0/30.0 MB  ·  384 KB/s  ·  1:12 left". `before`: how much was on the computer as it began,
 * from a download that was stopped, which says nothing of the speed.
 */
export function progressText(id: number, index: number, count: number, done: number, total: number, seconds: number, before = 0): string {
  const out = [`Downloading log ${id}${count > 1 ? ` (${index} of ${count})` : ''}`, `${(done / MB).toFixed(1)}/${(total / MB).toFixed(1)} MB`]
  const came = done - before
  if (seconds >= 1 && came > 0) {
    const rate = came / seconds
    out.push(rate >= MB ? `${(rate / MB).toFixed(1)} MB/s` : `${Math.round(rate / 1024)} KB/s`, `${durationText(((total - done) / rate) * 1000, true)} left`)
  }
  return out.join('  ·  ')
}
/** "2026-12-17  15:58", in the computer's time */
export function logDate(time: number | null): string {
  if (time === null) return 'No date'
  const d = new Date(time)
  const two = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}  ${two(d.getHours())}:${two(d.getMinutes())}`
}
const reason = (e: unknown) => (e instanceof Error ? e.message : String(e))

const armed = (vehicle: VehicleKey) => readField<boolean>('armed', vehicle) === true
/** The selected vehicle when its logs can be asked for; else it says why not. */
function ready(what: 'list' | 'download' | 'erase'): VehicleKey | undefined {
  if (useDataflash.getState().job) return undefined
  const vehicle = useVehicles.getState().selected
  if (vehicle === undefined) say(`Connect to the vehicle to ${what === 'erase' ? 'erase' : 'download'} its logs.`, 'warning')
  else if (armed(vehicle)) say(`Disarm the vehicle to ${what} its logs.`, 'warning')
  else return vehicle
  return undefined
}
const start = (kind: Job['kind'], vehicle: VehicleKey): AbortController => {
  const stop = new AbortController()
  set({ job: { kind, vehicle, stop, stopping: false, percent: kind === 'download' ? 0 : -1 } })
  return stop
}
export function stopJob(): void {
  const { job } = useDataflash.getState()
  if (!job || job.stopping) return
  jobIs({ stopping: true })
  say(job.kind === 'download' ? 'Stopping the download...' : 'Stopping...')
  job.stop.abort()
}

export async function listLogs(): Promise<void> {
  const vehicle = ready('list')
  if (vehicle === undefined) return
  const { signal } = start('list', vehicle)
  listIs(vehicle, { logs: [], ticked: new Set(), saved: new Map() })
  say('Getting the list of logs...')
  try {
    const logs = await link.call('dataflash.list', { vehicle }, { signal, onProgress: (p) => jobIs({ percent: p.percent }) })
    listIs(vehicle, { logs: logs.sort((a, b) => b.id - a.id) })
    say(logs.length === 0 ? 'There are no logs on the vehicle.' : 'Tick the logs to download, or download them all.')
  } catch (e) {
    if (signal.aborted) say('Stopped.')
    else say(`Couldn't get the list of logs: ${reason(e)}`, 'error')
  } finally {
    set({ job: undefined })
  }
}

export function tickLogs(vehicle: VehicleKey, ids: readonly number[], on: boolean): void {
  const { lists, job } = useDataflash.getState()
  const list = lists[vehicle]
  if (!list || job) return
  const ticked = new Set(list.ticked)
  for (const id of ids) if (on) ticked.add(id)
  else ticked.delete(id)
  listIs(vehicle, { ticked })
  const size = list.logs.reduce((n, l) => n + (ticked.has(l.id) ? l.size : 0), 0)
  say(ticked.size === 0 ? 'Tick the logs to download, or download them all.' : `${countText(ticked.size, 'log')} selected, ${sizeText(size)}`)
}

/** One after another; what came of one that was stopped is kept, and the next download of it goes on from there. */
export async function downloadLogs(logs: readonly VehicleLog[]): Promise<string[]> {
  const vehicle = ready('download')
  if (vehicle === undefined || logs.length === 0) return []
  const { signal } = start('download', vehicle)
  const total = logs.reduce((n, l) => n + l.size, 0)
  const began = Date.now()
  const files: string[] = []
  let finished = 0
  let had = 0
  let now = logs[0]!
  try {
    for (const [i, log] of logs.entries()) {
      signal.throwIfAborted()
      now = log
      let first = true
      const tell = (received: number) => {
        if (signal.aborted) return
        const done = finished + Math.min(received, log.size)
        jobIs({ percent: total ? (done * 100) / total : 0, log: log.id, logPercent: log.size ? Math.min(100, (received * 100) / log.size) : 0 })
        say(progressText(log.id, i + 1, logs.length, done, total, (Date.now() - began) / 1000, had))
      }
      tell(0)
      const file = await link.call('dataflash.download', { vehicle, id: log.id, size: log.size, time: log.time }, {
        signal, onProgress: (p: LogDownloadProgress) => {
          if (first && log.partial) had += Math.max(0, p.received - p.rate)
          first = false
          tell(p.received)
        },
      })
      files.push(file.path)
      finished += log.size
      const list = useDataflash.getState().lists[vehicle]
      if (list) {
        const ticked = new Set(list.ticked)
        ticked.delete(log.id)
        listIs(vehicle, { ticked, saved: new Map(list.saved).set(log.id, file.path), logs: list.logs.map((l) => (l.id === log.id ? { id: l.id, size: l.size, time: l.time } : l)) })
      }
      set({ lastFile: file.path })
    }
    say(`Downloaded ${countText(files.length, 'log')} to ${files.at(-1)!.replace(/[\\/][^\\/]*$/, '')}`, 'done')
  } catch (e) {
    const list = useDataflash.getState().lists[vehicle]
    if (list) listIs(vehicle, { logs: list.logs.map((l) => (l.id === now.id ? { ...l, partial: true } : l)) })
    if (signal.aborted) say(files.length > 0 ? `Stopped after ${files.length} of ${logs.length} logs.` : 'Download stopped. Downloading it again goes on from here.')
    else say(`Couldn't download log ${now.id}: ${reason(e).replace(/^Couldn't download log \d+: /, '')}${files.length > 0 ? ` (${files.length} of ${logs.length} downloaded)` : ''}`, 'error')
  } finally {
    set({ job: undefined })
  }
  return files
}

export async function eraseLogs(): Promise<void> {
  const vehicle = ready('erase')
  if (vehicle === undefined) return
  if (!(await confirm({ title: 'Erase All Logs', text: 'Erase every log on the vehicle? This can\'t be undone.', action: 'Erase All Logs', danger: true }))) return
  // it may have been armed or left while the question stood
  if (ready('erase') !== vehicle) return
  try {
    await link.call('dataflash.erase', { vehicle })
    listIs(vehicle, { logs: [], ticked: new Set(), saved: new Map() })
    say('The vehicle is erasing its logs, which takes 30 to 90 seconds.')
  } catch (e) {
    say(`Couldn't erase the logs: ${reason(e)}`, 'error')
  }
}

/** TP's Remote DataFlash Log: the vehicle sends its log as it flies, armed or not. */
export async function streamLog(): Promise<void> {
  const vehicle = useVehicles.getState().selected
  if (useDataflash.getState().job) return
  if (vehicle === undefined) return say('Connect to the vehicle to stream its log.', 'warning')
  const { signal } = start('stream', vehicle)
  say('Waiting for the vehicle to send its log')
  try {
    const file = await link.call('dataflash.stream', { vehicle }, { signal, onProgress: (p) => !signal.aborted && say(`${p.text}${p.rate ? `  ·  ${Math.round(p.rate / 1024)} KB/s` : ''}`) })
    set({ lastFile: file.path })
    say(`Saved ${sizeText(file.size)} to ${file.path}`, 'done')
  } catch (e) {
    say(reason(e), 'error')
  } finally {
    set({ job: undefined })
  }
}
/** The vehicle's last log, for "Download Dataflash log" after a flight. */
export async function downloadLast(): Promise<string | undefined> {
  await listLogs()
  const vehicle = useVehicles.getState().selected
  // the numbers start again once the vehicle has as many logs as it keeps
  const last = vehicle === undefined ? undefined : useDataflash.getState().lists[vehicle]?.logs.toSorted((a, b) => (b.time ?? 0) - (a.time ?? 0) || b.id - a.id)[0]
  return last && (await downloadLogs([last]))[0]
}
