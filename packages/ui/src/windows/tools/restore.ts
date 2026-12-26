/**
 * Writes a parameter file to a vehicle: what enables a feature first, so that its parameters are there to be set. TP
 * temp.cs but_paramrestore_Click.
 */
import { formatParam, sameParamValue } from '@tgcs/core/params/files.ts'

export interface RestorePort {
  /** what the vehicle is known to have */
  value(name: string): number | undefined
  /** asks the vehicle; undefined when it has none of the name */
  read(name: string): Promise<number | undefined>
  /** why it wasn't written; undefined when it was */
  write(name: string, value: number): Promise<string | undefined>
}
export interface Restored { set: number; already: number; failed: string[]; canceled: boolean }

export async function restoreParams(values: ReadonlyMap<string, number>, port: RestorePort, progress: (percent: number, text: string) => void, signal: AbortSignal): Promise<Restored> {
  const out: Restored = { set: 0, already: 0, failed: [], canceled: false }
  const enables = [...values].filter(([name]) => name.toLowerCase().includes('enable'))
  const rest = [...values].filter(([name]) => !name.toLowerCase().includes('enable'))
  const all = [...enables, ...rest]
  for (const [i, [name, value]] of all.entries()) {
    if (signal.aborted) return { ...out, canceled: true }
    progress((i * 100) / all.length, `Set ${name}`)
    try {
      const now = port.value(name) ?? await port.read(name)
      if (now === undefined) {
        out.failed.push(`${name}: the vehicle doesn't have it`)
        continue
      }
      if (sameParamValue(now, value)) {
        out.already++
        continue
      }
      // a sensor's ID is taken as a change only from 0
      const refused = (name.toLowerCase().includes('_id') && value !== 0 ? await port.write(name, 0) : undefined) ?? await port.write(name, value)
      if (refused === undefined) out.set++
      else out.failed.push(`${name} = ${formatParam(value)}: ${refused}`)
    } catch (e) {
      out.failed.push(`${name}: ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  return out
}
export const restoredText = ({ set, already, failed, canceled }: Restored): string =>
  [canceled ? 'Canceled.' : undefined, `Set ${set} params`, `Already Set ${already} params`, failed.length ? `Failed to set ${failed.length}:\n${failed.join('\n')}` : undefined].filter(Boolean).join('\n')
