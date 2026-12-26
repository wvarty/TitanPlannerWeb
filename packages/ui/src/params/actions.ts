/**
 * What the buttons of the parameter pages do. Each is for the vehicle it was pressed for, whichever is selected by the time
 * it is through, is sent once, and says what the vehicle answered. TP GCSViews/ConfigurationView/ConfigRawParams.cs.
 */
import type { CommandResult, Progress, VehicleInfo, VehicleKey } from '@tgcs/core/api/link.ts'
import { MAV_AUTOPILOT, MAV_CMD, MAV_RESULT } from '@tgcs/core/mavlink/generated/enums.ts'
import { compareParams, hasIssues, readParamFile, sameParamValue } from '@tgcs/core/params/files.ts'
import type { Param } from '@tgcs/core/params/param.ts'
import { confirm, showError, showMessage, toast } from '../components/index.ts'
import { desktop, link, readField, useVehicles, vehicleName } from '../stores/index.ts'
import { pickDifferences } from './CompareDialog.tsx'
import { metadataFor } from './meta.ts'
import { isCancel, withProgress } from './progress.tsx'
import { loadReport, writeReport, type Written } from './report.ts'
import { showReport } from './ReportDialog.tsx'
import { isOnline, type OpenTable } from './tables.ts'
import { sayWritten } from './write.ts'

const NOT_CONNECTED = 'You are not connected'
const isArmed = (v: VehicleInfo) => readField<boolean>('armed', v.key) === true
/**
 * A TitanLRS radio's settings can drop the link they are written over (packet rate, band, link mode): with a vehicle on
 * that link armed, it is asked first. Not TP's (spec/docs/11-decisions-needed.md, F-29).
 */
async function radioMayDrop(radio: VehicleInfo): Promise<boolean> {
  if (!radio.radio) return true
  const armed = Object.values(useVehicles.getState().vehicles).filter((v) => v.linkId === radio.linkId && isArmed(v))
  if (armed.length === 0) return true
  return confirm({
    title: 'Write Params', danger: true, action: 'Write',
    text: `${armed.map(vehicleName).join(', ')} on this link ${armed.length > 1 ? 'are' : 'is'} armed. Writing the TitanLRS ${radio.radio}'s parameters can drop the link.`,
  })
}
const online = (v: VehicleInfo | undefined): v is VehicleInfo => {
  if (isOnline(v)) return true
  void showMessage('Error', NOT_CONNECTED)
  return false
}
const took = (r: CommandResult) => r.outcome === 'accepted' || r.outcome === 'sent'

// ---- files

const FILTERS = [{ name: 'Parameter File', extensions: ['param', 'parm'] }, { name: 'All Files', extensions: ['*'] }]
/** A .param or .parm file of the user's choice; null when none was chosen, or it can't be read. */
export async function openParamFile(title: string): Promise<{ name: string; values: Map<string, number> } | null> {
  try {
    const file = await desktop.call('file.open', { title, filters: FILTERS })
    return file && parse(file.name, file.text)
  } catch (e) {
    await showError(title, e)
    return null
  }
}
async function parse(name: string, text: string): Promise<{ name: string; values: Map<string, number> } | null> {
  try {
    const values = readParamFile(text)
    if (values.size > 0) return { name, values }
    await showMessage('Load', `${name} has no parameters in it.`)
  } catch (e) {
    await showError(`${name} can't be read`, e)
  }
  return null
}
export async function saveParamFile(name: string, text: string): Promise<void> {
  try {
    const saved = await desktop.call('file.save', { title: 'Save', name, filters: [{ name: 'Param List', extensions: ['param', 'parm'] }], text })
    if (saved) toast({ tone: 'success', title: 'Parameters saved', text: saved.path })
  } catch (e) {
    await showError('Save', e)
  }
}

/** Puts a file's values in the table for Write Params to send. With no vehicle they are the table. */
export async function loadIntoTable(t: OpenTable, vehicle: VehicleInfo | undefined, dropped?: File): Promise<void> {
  const file = dropped ? await parse(dropped.name, await dropped.text()) : await openParamFile('Load')
  if (!file) return
  if (!vehicle) {
    for (const [name, value] of file.values) t.list.set({ type: 9, ...t.list.get(name), name, value })
    t.table.revert()
    return
  }
  const sorted = t.table.sortFile(file.values)
  if (!hasIssues(sorted)) {
    t.table.applyFile(sorted)
    const n = sorted.load.length
    toast({ title: 'Load', text: n === 0 ? `Nothing in ${file.name} differs.` : `${n} change${n === 1 ? '' : 's'} from ${file.name} ${n === 1 ? 'is' : 'are'} ready to write.` })
    return
  }
  const byName = vehicle.autopilot === MAV_AUTOPILOT.ARDUPILOTMEGA && isOnline(vehicle)
  const { message, sections } = loadReport(sorted, file.name, byName)
  const answer = await showReport('Load', message, sections)
  const [skipCalibration = true, loadOutOfRange = true, writeMissing = true] = answer?.chosen ?? []
  t.table.applyFile(sorted, answer && { skipCalibration, loadOutOfRange, writeMissing, byName })
}

/** A file beside the vehicle's values: the ones left ticked become changes in the table. */
export async function compareWithTable(t: OpenTable): Promise<void> {
  const file = await openParamFile('Compare')
  if (!file) return
  const chosen = await pickDifferences(file.name, t.list.size, compareParams(t.list, file.values))
  if (!chosen) return
  const readOnly: string[] = []
  const outside: typeof chosen = []
  for (const d of chosen) {
    const r = t.table.set(d.name, d.newValue)
    if (r === 'read-only') readOnly.push(d.name)
    else if (r === 'out of range') outside.push(d)
  }
  if (readOnly.length > 0) await showMessage('ReadOnly', `${readOnly.join(', ')} ${readOnly.length === 1 ? 'is' : 'are'} marked as ReadOnly, and will not be changed`)
  const text = outside.length === 1 ? `${outside[0]!.name} value is out of range. Do you want to continue?` : `${outside.map((d) => d.name).join(', ')} values are out of range. Do you want to continue?`
  if (outside.length > 0 && (await confirm({ title: 'Out of range', text, action: 'Yes', cancel: 'No' }))) for (const d of outside) t.table.set(d.name, d.newValue, true)
}
/** For a page without a table of its own (Initial Params, defaults): the ones left ticked are written at once. False when nothing was. */
export async function compareAndWrite(vehicle: VehicleInfo, params: ReadonlyMap<string, Param>, name: string, values: ReadonlyMap<string, number>): Promise<boolean> {
  if (!online(vehicle)) return false
  const chosen = await pickDifferences(name, params.size, compareParams(params.values(), values))
  if (!chosen || chosen.length === 0) return false
  const w = await sendAll(vehicle, chosen.map((d) => [d.name, d.newValue]))
  await say(vehicle, w)
  return w.failed.length === 0 && !w.canceled
}

// ---- writing

type Values = readonly (readonly [name: string, value: number])[]
/** One at a time, in order. One that is not taken doesn't stop the rest; Cancel and a lost link do. */
async function send(vehicle: VehicleKey, values: Values, w: Written, signal: AbortSignal, progress: (p: Progress) => void, each?: (name: string, ok: boolean) => void): Promise<void> {
  for (const [i, [name, value]] of values.entries()) {
    if (signal.aborted) w.canceled = true
    if (w.canceled) return
    progress({ percent: (100 * i) / values.length, text: `Writing ${name} (${i + 1} of ${values.length})` })
    const [r] = await link.call('params.write', { vehicle, values: [{ name, value }] }).catch((e: unknown) => [{ name, ok: false, value: undefined, error: e instanceof Error ? e.message : String(e) }])
    if (r?.ok) {
      sayWritten(`${name} = ${Number(Math.fround(r.value ?? value).toPrecision(7))}`)
      if (r.value !== undefined && !sameParamValue(r.value, value)) w.kept.push({ name, value, now: r.value })
    } else w.failed.push({ name, value, error: r?.error ?? 'The link closed' })
    each?.(name, r?.ok ?? false)
  }
}
const nothingYet = (vehicle: VehicleInfo): Written => ({ failed: [], kept: [], byName: undefined, canceled: false, reboot: false, armed: isArmed(vehicle), countChanged: false })
async function finish(vehicle: VehicleInfo, w: Written, taken: Iterable<string>): Promise<void> {
  const meta = metadataFor(vehicle.firmware, vehicle.versionString)
  w.reboot = [...taken].some((n) => meta.get(n, vehicle.firmware)?.rebootRequired)
  w.armed = isArmed(vehicle)
  const counts = await link.call('params.counts', { vehicle: vehicle.key }).catch(() => undefined)
  w.countChanged = counts !== undefined && counts.reported !== counts.received
}
async function sendAll(vehicle: VehicleInfo, values: Values): Promise<Written> {
  const w = nothingYet(vehicle)
  const taken: string[] = []
  await withProgress('Write Params', (signal, progress) => send(vehicle.key, values, w, signal, progress, (n, ok) => ok && taken.push(n)))
  await finish(vehicle, w, taken)
  return w
}
/** What became of it, when there is anything to say; then the list again, where it no longer is what the vehicle has. */
async function say(vehicle: VehicleInfo, w: Written): Promise<void> {
  const report = writeReport(w)
  const answer = report && (await showReport('Write Params', report.message, report.sections, report.offerReboot ? 'Reboot' : undefined))
  if (answer?.second) await reboot(vehicle)
  else if (w.countChanged && !w.armed && isOnline(vehicle)) await download(vehicle)
}

/** TP BUT_writePIDS_Click: the enables first, then what the vehicle doesn't list, by name, and the system ID at the very end. */
export async function writeTable(t: OpenTable, vehicle: VehicleInfo | undefined): Promise<void> {
  if (t.writing || !online(vehicle)) return
  const plan = t.table.writePlan
  if (plan.first.length + plan.byName.size + plan.systemIds.length === 0) return
  if (!(await radioMayDrop(vehicle))) return
  const w = nothingYet(vehicle)
  const taken: string[] = []
  const each = (name: string, ok: boolean) => {
    if (ok) taken.push(name)
    t.table.written(name, ok)
  }
  t.setWriting(true)
  try {
    await withProgress('Write Params', async (signal, progress) => {
      await send(vehicle.key, plan.first, w, signal, progress, each)
      if (plan.byName.size > 0 && !w.canceled && isOnline(vehicle)) {
        try {
          const byName = await link.call('params.writeByName', { vehicle: vehicle.key, values: [...plan.byName].map(([name, value]) => ({ name, value })) }, { signal, onProgress: progress })
          w.byName = { ...byName, values: plan.byName }
          taken.push(...byName.written)
        } catch {
          // it failed before an answer: none of them were written
          w.byName = { written: [], denied: [], missing: [...plan.byName.keys()].sort(), canceled: false, values: plan.byName }
        }
        t.table.writtenByName()
      }
      await send(vehicle.key, plan.systemIds, w, signal, progress, each)
    })
    await finish(vehicle, w, taken)
  } finally {
    t.setWriting(false)
  }
  if (isOnline(vehicle)) await say(vehicle, w)
  else await showMessage('Error', `${NOT_CONNECTED}\n${w.failed.map((f) => f.name).join(', ')} ${w.failed.length === 1 ? 'was' : 'were'} not written`)
}

// ---- the vehicle

async function download(vehicle: VehicleInfo): Promise<boolean> {
  try {
    const list = await withProgress('Getting parameters', (signal, onProgress) => link.call('params.refresh', { vehicle: vehicle.key }, { signal, onProgress }))
    toast({ tone: 'success', title: `${list.length.toLocaleString('en')} parameters received` })
    return true
  } catch (e) {
    if (!isCancel(e)) await showError('Error receiving list', e)
    return false
  }
}
/** Gets every parameter again. Asks first in flight, as TP does, and where that would throw changes away. False when it was not done. */
export async function refreshParams(vehicle: VehicleInfo | undefined, t?: OpenTable): Promise<boolean> {
  if (!online(vehicle)) return false
  const text = 'Are you sure you want to do this while connected?\nIt will update the parameter list from the board and discard any changes you have made.'
  if (isArmed(vehicle)) {
    if (!(await confirm({ title: 'Refresh Params', text, action: 'OK', showAgain: 'Refresh Params' }))) return false
  } else if (t && pending(t) > 0 && !(await confirm({ title: 'Refresh Params', text: 'It will update the parameter list from the board and discard any changes you have made.', action: 'Refresh' }))) return false
  if (!(await download(vehicle))) return false
  t?.table.revert()
  return true
}
/** Changes in a table that Write Params would send. */
export const pending = (t: OpenTable): number => t.table.changes.size + t.table.writePlan.byName.size

/** TP's Commit Params and Ctrl+Y: MAV_CMD_PREFLIGHT_STORAGE. */
export async function commitParams(vehicle: VehicleInfo | undefined): Promise<void> {
  if (!online(vehicle)) return
  try {
    const r = await link.call('vehicle.command', { vehicle: vehicle.key, command: MAV_CMD.PREFLIGHT_STORAGE, params: [1], requireAck: true })
    if (took(r)) toast({ tone: 'success', title: 'Parameters committed to non-volatile memory' })
    // ArduPilot saves each as it is written, and turns this down (GCS_Common.cpp): TP says it is done without looking
    else if (r.result === MAV_RESULT.DENIED && /^Ardu/.test(vehicle.firmware)) await showMessage('Commit Params', 'The vehicle has nothing to do for this: it stores each parameter as it is written.')
    else await showMessage('Error', `The vehicle did not store its parameters: ${r.text}`)
  } catch (e) {
    await showError('Commit Params', e)
  }
}
async function reboot(vehicle: VehicleInfo): Promise<boolean> {
  try {
    const r = await link.call('vehicle.reboot', { vehicle: vehicle.key, bootloader: false })
    if (took(r)) return true
    await showMessage('Error', `The autopilot did not reboot: ${r.text}`)
  } catch (e) {
    await showError('The autopilot did not reboot', e)
  }
  return false
}
export async function askReboot(vehicle: VehicleInfo | undefined): Promise<void> {
  if (!online(vehicle)) return
  const text = `Are you sure you want to reboot the autopilot?${isArmed(vehicle) ? '\nThe vehicle is armed.' : ''}`
  if (await confirm({ title: 'Reboot', text, action: 'Reboot', danger: isArmed(vehicle) })) {
    if (await reboot(vehicle)) toast({ title: 'The autopilot is rebooting' })
  }
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
/** Every parameter back to its default: the version of their storage set to 0, which has the autopilot wipe it as it starts. */
export async function resetToDefault(vehicle: VehicleInfo | undefined, params: ReadonlyMap<string, Param>): Promise<void> {
  if (!online(vehicle)) return
  if (isArmed(vehicle)) return showMessage('Reset params', 'Disarm the vehicle first.')
  const name = ['FORMAT_VERSION', 'SYSID_SW_MREV'].find((n) => params.has(n))
  if (name === undefined) return showMessage('Reset params', 'This vehicle has neither FORMAT_VERSION nor SYSID_SW_MREV, so it can\'t be reset this way.')
  if (!(await confirm({ title: 'Reset params', text: 'This will reset all params to their default value\nAre you sure?', action: 'Reset', danger: true }))) return
  if (isArmed(vehicle)) return showMessage('Reset params', 'Disarm the vehicle first.')
  const w = nothingYet(vehicle)
  await send(vehicle.key, [[name, 0]], w, new AbortController().signal, () => undefined)
  if (w.failed[0]) return showMessage('Reset params', `Nothing was reset: ${name} was not written.\n${w.failed[0].error}`)
  await wait(1000)
  if (!(await reboot(vehicle))) return showMessage('Reset params', 'The parameters are reset the next time the autopilot starts. Reboot it, then connect again.')
  await link.call('link.disconnect', { linkId: vehicle.linkId }).catch(console.error)
  await showMessage('Reset params', 'Your board is now rebooting, You will be required to reconnect to the autopilot.')
}
