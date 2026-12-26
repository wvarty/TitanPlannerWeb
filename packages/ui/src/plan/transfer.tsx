/** Read and Write. TP FlightPlanner.cs BUT_read_Click, BUT_write_Click, saveWPs; Controls/MissionTransferDialog.cs. */
import { useEffect, useState } from 'react'
import type { TransferMethod, TransferProgress } from '@tgcs/core/api/plan.ts'
import type { MissionItem, MissionType } from '@tgcs/core/mission/item.ts'
import type { PlanProblem } from '@tgcs/core/mission/editor.ts'
import { confirm, ProgressDialog, showError, showMessage, toast } from '../components/index.ts'
import { ask } from '../components/dialogs.tsx'
import { link, readParam, readSetting, useLinks, writeSetting } from '../stores/index.ts'
import { editor, plan, usePlanScreen } from './context.ts'
import { setPlanSettings } from './state.ts'
import { nameOfPlan } from './table-cells.ts'

// ---- the choice ----

/** Which way Write goes. Fast is for missions only; MAVFTP is TP's setting UseMissionMAVFTP, for both ways. */
export const transferMethod = (type: MissionType): TransferMethod =>
  readSetting('UseMissionMAVFTP', false) ? 'MAVFTP' : type === 0 && readSetting('plan_write_fast', false) ? 'Fast' : 'Standard'
export function chooseMethod(method: TransferMethod): void {
  writeSetting('UseMissionMAVFTP', method === 'MAVFTP')
  writeSetting('plan_write_fast', method === 'Fast')
}

// ---- the window ----

const NOUN = ['Waypoints', 'Fence points', 'Rally points'] as const
type Run = (options: { signal: AbortSignal; onProgress(p: TransferProgress): void }) => Promise<void>
function Transfer({ verb, type, linkName, run, onDone }: { verb: 'Write' | 'Read'; type: MissionType; linkName: string; run: Run; onDone(e?: unknown): void }) {
  const [abort] = useState(() => new AbortController())
  const [now, setNow] = useState<TransferProgress>()
  const [canceling, setCanceling] = useState(false)
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    const started = performance.now()
    const timer = setInterval(() => setSeconds((performance.now() - started) / 1000), 250)
    return () => clearInterval(timer)
  }, [])
  useEffect(() => {
    run({ signal: abort.signal, onProgress: setNow }).then(() => onDone(), (e: unknown) => onDone(abort.signal.aborted ? undefined : e ?? new Error('It failed')))
    // once: the window is the transfer
  }, [])  
  const cancel = () => {
    setCanceling(true)
    abort.abort()
  }
  return (
    <ProgressDialog title={verb} subtitle={`${verb === 'Write' ? 'Writing' : 'Reading'} the ${nameOfPlan(type)}`} percent={now?.percent ?? -1} text={canceling ? 'Canceling…' : now?.text ?? ''} onCancel={cancel}
      facts={[
        ...(now?.total ? [{ name: NOUN[type], value: `${now.done} / ${now.total}` }] : []),
        ...(now ? [{ name: 'Method', value: now.method }] : []), { name: 'Link', value: linkName }, { name: 'Time', value: `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}` },
      ]} />
  )
}
/** True when it went through; what the vehicle said against it is shown. */
async function transfer(verb: 'Write' | 'Read', type: MissionType, run: Run): Promise<boolean> {
  const { vehicle } = plan()
  if (!vehicle) return false
  const linkName = useLinks.getState().links[vehicle.linkId]?.label ?? vehicle.linkId
  let finished = false
  const error = await ask<unknown>((done) => <Transfer verb={verb} type={type} linkName={linkName} onDone={done} run={async (o) => {
    await run(o)
    finished = !o.signal.aborted
  }} />)
  if (error) await showError(verb === 'Write' ? `The ${nameOfPlan(type)} could not be written` : `The ${nameOfPlan(type)} could not be read`, error)
  return finished
}
const noVehicle = () => showMessage('Not connected', 'Please connect first')
let busy = false
const once = (fn: () => Promise<void>) => async (): Promise<void> => {
  if (busy) return
  busy = true
  try {
    await fn()
  } finally {
    busy = false
  }
}

// ---- read ----

export const readPlan = once(async () => {
  const { vehicle, type } = plan()
  if (!vehicle) return noVehicle()
  if (editor.rows.length && !await confirm({ title: 'Read', text: 'This will clear your existing points, Continue?', action: 'OK' })) return
  let items: MissionItem[] = []
  if (!await transfer('Read', type, async (o) => { items = await link.call('plan.read', { vehicle: vehicle.key, type, ftp: readSetting('UseMissionMAVFTP', false) }, o) })) return
  takeItems(type, items)
})
/** The vehicle's plan as the one shown. A mission comes with home first. */
export function takeItems(type: MissionType, items: readonly MissionItem[]): void {
  const home = type === 0 ? items[0] : undefined
  editor.group(() => {
    editor.setVehicleItems(type, type === 0 ? items.slice(1) : items, true)
    if (home && home.lat !== 0 && home.lng !== 0) editor.setHome({ lat: home.lat, lng: home.lng, alt: home.alt })
  })
  usePlanScreen.setState({ group: new Set(), row: undefined })
}

// ---- write ----

const ZERO_PLANE = (n: number) => `WP# ${n} has zero altitude. If you actually want zero altitude, change it to 0.01 instead for predictable behavior.

On ArduPlane, zero altitudes may interpreted in two different ways: actual zero altitude, or keep current altitude. WAYPOINT commands will generally honor a zero altitude and LOITER commands will generally interpret it as "use current altitude", but only if the altitude frame is "relative". There may be more exceptions and this could change in future versions.

ONLY SET TO ZERO IF YOU REALLY UNDERSTAND EXACTLY WHAT IS GOING TO HAPPEN IN YOUR CASE (use a simulator to be sure).`
const ZERO_COPTER = (n: number) => `WP# ${n} has zero altitude, this means no altitude change! If you want zero altitude, change it to 0.01. Do you want to continue or cancel wp upload?`
interface Ask { message(title: string, text: string): Promise<void>; question(o: { title: string; text: string; action: string; cancel: string; showAgain?: string }): Promise<boolean> }
/** Goes through what is wrong with a plan. True when it may be written. */
export async function passes(problems: readonly PlanProblem[], type: MissionType, isPlane: boolean, { message, question }: Ask, toRelative: () => void): Promise<boolean> {
  for (const p of problems) {
    if (p.kind === 'no home' && type === 0) {
      await message('Write', 'Your home location is invalid')
      return false
    }
    if (p.kind === 'absolute' && !await question({ title: 'Alt Mode', text: 'Absolute Alt is selected are you sure?', action: 'Yes', cancel: 'No' })) toRelative()
    if (type !== 0) continue
    if (p.kind === 'low') {
      await message('Write', `Low alt on WP#${p.number}\nPlease reduce the alt warning, or increase the altitude`)
      return false
    }
    if (p.kind === 'zero altitude' && !await question({ title: 'Zero Altitude Warning', text: (isPlane ? ZERO_PLANE : ZERO_COPTER)(p.number), action: 'OK', cancel: 'Cancel', showAgain: isPlane ? 'Zero Altitude Warning Plane' : 'Zero Altitude Warning' })) return false
  }
  return true
}
/** The parameters the bar's radii go to: those of them the vehicle has. TP saveWPs, "Setting params". */
export function radiusParams(has: (name: string) => boolean, wpRadius: number, loiterRadius: number): { name: string; value: number }[] {
  const all = [['WP_RADIUS', wpRadius], ['WP_RADIUS_M', wpRadius], ['WPNAV_RADIUS', wpRadius * 100], [has('LOITER_RAD') ? 'LOITER_RAD' : 'WP_LOITER_RAD', loiterRadius]] as const
  return all.filter(([name]) => has(name)).map(([name, value]) => ({ name, value }))
}

export const writePlan = (method?: TransferMethod): Promise<void> => once(async () => {
  const { vehicle, type, settings, vehicleClass } = plan()
  if (!vehicle) return noVehicle()
  const way = method ?? transferMethod(type)
  if (way === 'Fast' && type !== 0) return showMessage('Write Fast', 'Only available for missions')
  if (!await passes(editor.problems(settings.altWarning), type, vehicleClass === 'Plane', { message: showMessage, question: confirm }, () => setPlanSettings({ altMode: 3 }))) return
  // what is written is what was there when it was asked for, whatever is done to the plan meanwhile
  const items = type === 1 ? editor.items(1).map((i) => ({ ...i, frame: 0 })) : [...(type === 0 ? [editor.homeItem] : []), ...editor.items(type)]
  const { key } = vehicle
  const done = await transfer('Write', type, async (o) => {
    await link.call('plan.write', { vehicle: key, type, items, method: way }, o)
    if (o.signal.aborted) return
    // the home the vehicle goes by now; one it doesn't know yet is no failure of the mission's
    await link.call('vehicle.getHome', { vehicle: key }, { signal: o.signal }).catch(() => undefined)
  })
  if (!done) return
  if (type === 0) {
    const values = radiusParams((n) => readParam(n, key) !== undefined, settings.wpRadius, settings.loiterRadius)
      // one that is there already isn't sent again
      .filter((v) => Math.abs((readParam(v.name, key)?.value ?? NaN) - Math.fround(v.value)) > 0.005)
    if (values.length) {
      try {
        const failed = (await link.call('params.write', { vehicle: key, values })).filter((r) => !r.ok)
        if (failed.length) await showMessage('Write', `The ${nameOfPlan(type)} was written, but the vehicle did not take ${failed.map((f) => f.name).join(', ')}.`)
      } catch (e) {
        await showError('The radii were not set', e)
      }
    }
  }
  toast({ tone: 'success', title: `The ${nameOfPlan(type)} ${type === 2 ? 'were' : 'was'} written` })
})()

/** Ctrl+M: the app takes the plan as what the vehicle has, and sends nothing. TP: "what the vehicle holds isn't known". */
export async function takePlan(): Promise<void> {
  const { vehicle, type } = plan()
  if (!vehicle) return noVehicle()
  await link.call('plan.take', { vehicle: vehicle.key, type, items: [...(type === 0 ? [editor.homeItem] : []), ...editor.items(type)] }).catch((e: unknown) => showError('Plan', e))
}
