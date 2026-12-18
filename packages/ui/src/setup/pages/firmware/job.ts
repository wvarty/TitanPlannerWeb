/** The board that is being worked on. It is kept here because the work goes on when the page is left. */
import type { BoardSeen, InstallProgress } from '@tpn/core/api/services-firmware.ts'
import type { Progress } from '@tpn/core/api/link.ts'
import { create } from 'zustand'
import { useBlocked } from '../../../connection/block.ts'
import { services } from '../../../stores/index.ts'

export interface Job {
  /** "CubeOrange on COM7" */
  board: string
  /** "Copter 4.7.3 Official" */
  what: string
  progress: (Progress | InstallProgress)[]
  state: 'running' | 'done' | 'failed'
  /** how it ended */
  result?: string
  cancel?: (() => void) | undefined
}
export const useJob = create<{ job: Job | undefined }>(() => ({ job: undefined }))
const change = (j: Partial<Job>) => useJob.setState((s) => (s.job ? { job: { ...s.job, ...j } } : s))

/** Boards that were plugged in while the page is open, and answered as a bootloader. */
export const useSeen = create<{ boards: BoardSeen[]; /** a device came or went */ changes: number }>(() => ({ boards: [], changes: 0 }))

/** The page is open, or a board is written to: no link may take its port. TP turns its USB auto-connect off on this page. */
let pageOpen = false
function block(): void {
  const on = pageOpen || running()
  if (on !== useBlocked.getState().on) useBlocked.setState({ on })
}
export function setPageOpen(open: boolean): void {
  pageOpen = open
  block()
}

/** From the erasing on, stopping would leave the board without firmware. */
export const canCancel = (p: readonly (Progress | InstallProgress)[]): boolean => !p.some((x) => 'step' in x && ['erase', 'write', 'verify'].includes(x.step))

export const running = (): boolean => useJob.getState().job?.state === 'running'
/** Does one thing to a board and shows how it goes. Undefined when it failed, with the reason on the page. */
export async function run<T>(board: string, what: string, work: (signal: AbortSignal, progress: (p: Progress | InstallProgress) => void) => Promise<T>, done: (r: T) => string): Promise<T | undefined> {
  if (running()) return undefined
  const stop = new AbortController()
  useJob.setState({ job: { board, what, progress: [], state: 'running', cancel: () => stop.abort() } })
  block()
  try {
    const r = await work(stop.signal, (p) => {
      const { job } = useJob.getState()
      if (!job) return
      const last = job.progress.at(-1)
      // one entry for each step, as it was last
      const same = last && ('step' in last ? last.step : last.text) === ('step' in p ? p.step : p.text)
      const progress = [...(same ? job.progress.slice(0, -1) : job.progress), p]
      change({ progress, ...(!canCancel(progress) && { cancel: undefined }) })
    })
    change({ state: 'done', result: done(r), cancel: undefined })
    return r
  } catch (e) {
    change({ state: 'failed', result: stop.signal.aborted ? 'Canceled. Nothing on the board was changed.' : e instanceof Error ? e.message : String(e), cancel: undefined })
    return undefined
  } finally {
    block()
  }
}

/** Until the returned function is called. Boards that were there before are not spoken to. */
export function watchBoards(): () => void {
  const stop = new AbortController()
  services.call('firmware.watch', {}, {
    signal: stop.signal,
    onProgress: (e) => useSeen.setState((s) => ({
      changes: s.changes + 1,
      boards: 'info' in e ? [...s.boards.filter((b) => b.path !== e.path), e] : 'gone' in e ? s.boards.filter((b) => b.path !== e.gone) : s.boards,
    })),
  }).catch(() => undefined)
  return () => {
    stop.abort()
    useSeen.setState({ boards: [] })
  }
}
