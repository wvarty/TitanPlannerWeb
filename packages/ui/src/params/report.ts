/** What Write Params and Load say in their one window. TP ConfigRawParams.cs BUT_writePIDS_Click, Utilities/ParamFileLoad.cs. */
import { formatParam, reportSections, type SortedFile } from '@tgcs/core/params/files.ts'
import type { WriteOutcome } from '@tgcs/core/params/write-by-name.ts'

export interface Section {
  title: string
  columns: readonly string[]
  rows: readonly (readonly string[])[]
  note?: string
  /** a tick under the title, on at first */
  choice?: string
}
export interface Written {
  /** what each was, and why it was not taken */
  failed: { name: string; value: number; error: string }[]
  /** taken, but with another value than was sent */
  kept: { name: string; value: number; now: number }[]
  /** the ones the vehicle doesn't list; undefined when there were none */
  byName: (WriteOutcome & { values: ReadonlyMap<string, number> }) | undefined
  /** canceled before it was through */
  canceled: boolean
  /** one that was taken only counts after a reboot */
  reboot: boolean
  armed: boolean
  /** the vehicle has more or fewer parameters than are listed */
  countChanged: boolean
}
export interface Report { message: string; sections: Section[]; offerReboot: boolean }

const noAnswer = (error: string) => /^(No answer|Timeout)/.test(error)
/** Undefined when there is nothing to say: everything was taken, and nothing has to follow. */
export function writeReport(w: Written): Report | undefined {
  const sections: Section[] = []
  if (w.failed.length > 0) {
    const silent = w.failed.every((f) => noAnswer(f.error))
    sections.push(silent
      ? { title: 'Not written', columns: ['Parameter', 'Value'], rows: w.failed.map((f) => [f.name, formatParam(f.value)]), note: 'No answer from the vehicle.' }
      : { title: 'Not written', columns: ['Parameter', 'Value', 'Why'], rows: w.failed.map((f) => [f.name, formatParam(f.value), noAnswer(f.error) ? 'No answer from the vehicle.' : f.error]) })
  }
  if (w.kept.length > 0) sections.push({ title: 'The vehicle made it another value', columns: ['Parameter', 'Sent', 'Vehicle'], rows: w.kept.map((k) => [k.name, formatParam(k.value), formatParam(k.now)]) })
  const { byName } = w
  if (byName) {
    const section = (title: string, names: readonly string[], note?: string): Section => ({
      title, columns: ['Parameter', 'Value'], rows: names.map((n) => [n, formatParam(byName.values.get(n) ?? NaN)]), ...(note !== undefined && { note }),
    })
    sections.push(section('Written by name', byName.written), section('Refused (read-only)', byName.denied),
      section('Not on the vehicle', byName.missing, byName.canceled ? 'Canceled.' : 'These need a reboot: reboot, then load and write the file again.'))
  }
  const message = [
    w.canceled && 'Canceled. What was not written is still marked as changed.',
    w.reboot && 'Reboot to apply some of the changes.',
    w.countChanged && (w.armed ? 'Some parameters won\'t show until the list is refreshed.' : 'The parameter list will be refreshed.'),
  ].filter(Boolean).join(' ')
  const full = sections.filter((s) => s.rows.length > 0)
  if (message === '' && full.length === 0) return undefined
  return { message, sections: full, offerReboot: !w.armed && (w.reboot || (byName !== undefined && !byName.canceled && byName.missing.length > 0)) }
}

/** What a file has that isn't simply a change, each kind with the question it leaves. `byName`: the vehicle takes one it doesn't list. */
export function loadReport(sorted: SortedFile, file: string, byName: boolean): { message: string; sections: [calibration: Section, outOfRange: Section, missing: Section] } {
  const [calibration, outOfRange, missing] = reportSections(sorted)
  const n = sorted.load.length
  return {
    message: `${n} change${n === 1 ? '' : 's'} from ${file} ${n === 1 ? 'is' : 'are'} ready to write.`,
    sections: [
      { ...calibration, choice: 'Skip, keep the vehicle\'s calibration' },
      { ...outOfRange, choice: 'Load anyway' },
      { ...missing, ...(byName ? { choice: 'Write them by name' } : { note: 'Not loaded.' }) },
    ],
  }
}
