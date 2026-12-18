/**
 * Writes parameters the vehicle doesn't list, by name. ArduPilot takes a PARAM_SET for any parameter it has storage for,
 * listed or not: any _ENABLE at 0 (OSD2_ENABLE, Q_ENABLE) only hides the rest of its group. One it has no storage for it
 * refuses, with PARAM_ERROR on newer firmware and silence on older: some are set up a loop after their enable, others at
 * the next boot. What one pass writes can bring others into being, so the passes repeat while they write something.
 * TP Utilities/ParamWriteByName.cs.
 */
import { MAV_PARAM_ERROR } from '../mavlink/generated/enums.ts'
import { compareOrdinal, sortEnables } from './names.ts'

export const MAX_PASSES = 5
const ATTEMPTS = 3
const ANSWER_WAIT_MS = 1500
/** Between sends, not to flood a slow link */
const SEND_GAP_MS = 20
/** Before a later pass, for what was enabled to be set up */
const PASS_PAUSE_MS = 500

export interface BatchResult {
  /** The vehicle answered with their value. */
  written: ReadonlySet<string>
  /** It has them but doesn't let them be set. */
  denied: ReadonlySet<string>
}
export interface WriteOutcome {
  written: string[]
  denied: string[]
  /** The vehicle still doesn't have them: they need a reboot, or aren't its parameters. */
  missing: string[]
  canceled: boolean
}

/** `writeBatch` writes one pass's values, in the order given; passes count from 1. */
export async function writeByName(values: ReadonlyMap<string, number>,
  writeBatch: (batch: [name: string, value: number][], pass: number) => BatchResult | Promise<BatchResult>, signal?: AbortSignal): Promise<WriteOutcome> {
  const left = new Map(values)
  const written: string[] = []
  const denied: string[] = []
  let canceled = false
  for (let pass = 1; pass <= MAX_PASSES && left.size > 0; pass++) {
    if (signal?.aborted) {
      canceled = true
      break
    }
    const result = await writeBatch(sortEnables(left.keys()).map((n) => [n, left.get(n)!]), pass)
    for (const n of result.denied) if (left.delete(n)) denied.push(n)
    const now = [...result.written].filter((n) => left.delete(n))
    written.push(...now)
    if (now.length === 0) break
  }
  return { written: written.sort(compareOrdinal), denied: denied.sort(compareOrdinal), missing: [...left.keys()].sort(compareOrdinal), canceled }
}

/** What a pass needs of the link to a vehicle. */
export interface ParamPort {
  /** PARAM_SET, the value as a float with the type REAL32 */
  set: (name: string, value: number) => void
  /** Each PARAM_VALUE and PARAM_ERROR of the vehicle's, with MAV_PARAM_ERROR for the latter; returns how to stop. */
  onAnswer: (answer: (name: string, error?: number) => void) => () => void
}
const sleep = (ms: number, signal?: AbortSignal): Promise<void> => new Promise((resolve) => {
  if (signal?.aborted) return resolve()
  const timer = setTimeout(done, ms)
  function done() {
    clearTimeout(timer)
    signal?.removeEventListener('abort', done)
    resolve()
  }
  signal?.addEventListener('abort', done)
})

/** One pass: each sent, then the answers waited for, and those without one sent again. For `writeByName`. */
export async function writeBatch(port: ParamPort, batch: readonly (readonly [name: string, value: number])[], pass: number, signal?: AbortSignal): Promise<BatchResult> {
  if (pass > 1) await sleep(PASS_PAUSE_MS, signal)
  const pending = new Map(batch)
  const written = new Set<string>()
  const denied = new Set<string>()
  const refused = new Set<string>()
  let answered = () => {}
  const stop = port.onAnswer((name, error) => {
    if (!pending.delete(name) && !refused.has(name) && !written.has(name)) return
    if (error === undefined) {
      if (!refused.has(name)) written.add(name)
    } else {
      // any other error, such as that it does not exist, leaves it missing
      written.delete(name)
      refused.add(name)
      if (error === MAV_PARAM_ERROR.PERMISSION_DENIED || error === MAV_PARAM_ERROR.READ_ONLY) denied.add(name)
    }
    if (pending.size === 0) answered()
  })
  try {
    for (let attempt = 0; attempt < ATTEMPTS && pending.size > 0 && !signal?.aborted; attempt++) {
      for (const [name, value] of [...pending]) {
        if (signal?.aborted) break
        port.set(name, value)
        await sleep(SEND_GAP_MS, signal)
      }
      if (pending.size > 0) await Promise.race([sleep(ANSWER_WAIT_MS, signal), new Promise<void>((resolve) => (answered = resolve))])
    }
  } finally {
    stop()
  }
  return { written, denied }
}
