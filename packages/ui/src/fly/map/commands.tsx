import { useState } from 'react'
import type { CommandResult, VehicleInfo } from '@tgcs/core/api/link.ts'
import { MAV_CMD, MAV_FRAME } from '@tgcs/core/mavlink/generated/enums.ts'
import { Button, confirm, Dialog, Field, Pad, prompt, Segmented, Select, showError, showMessage, Slide } from '../../components/index.ts'
import { Popover } from '../../components/Popover.tsx'
import { ask } from '../../components/dialogs.tsx'
import { link, readField, readSetting, readUnits, services, useLinks, useVehicles, writeSetting } from '../../stores/index.ts'
import type { LngLat } from '../../map/MapView.tsx'
import { parseCoords } from './coords.ts'
import { isTouch } from '../../stores/form.ts'
import { askSlide, useTouchState } from '../../shell/touch/state.ts'
import { navigate } from '../../shell/navigation.ts'

const REL = MAV_FRAME.GLOBAL_RELATIVE_ALT
const failed = (r: CommandResult) => r.outcome === 'rejected' || r.outcome === 'timeout'
/** COMMAND_INT carries a position as whole 1e-7 degrees */
const e7 = (degrees: number) => Math.trunc(degrees * 1e7)
const number = (text: string) => (text.trim() !== '' && Number.isFinite(Number(text)) ? undefined : 'This must be a number')

/** The vehicle the map commands, if its link can take them; otherwise says why not. */
async function target(): Promise<VehicleInfo | undefined> {
  const { selected, vehicles } = useVehicles.getState()
  const v = selected === undefined ? undefined : vehicles[selected]
  if (v && useLinks.getState().links[v.linkId]?.state === 'open') return v
  await showMessage('Not connected', 'Please connect first.')
  return undefined
}
/** Runs a command; what the vehicle or the link says against it goes in a window. */
async function run(title: string, command: () => Promise<CommandResult | void>): Promise<boolean> {
  try {
    const r = await command()
    if (!r || !failed(r)) return true
    await showMessage(title, r.text)
  } catch (e) {
    await showError(title, e)
  }
  return false
}

interface GuidedAlt { /** meters */ alt: number; frame: number }
/**
 * The altitude chosen for each vehicle, until it is sent somewhere with another: TP's MAV.GuidedMode.z, which Fly To Here
 * Alt sets and any guided target replaces.
 */
const chosen = new Map<string, GuidedAlt & { over: VehicleInfo['guided'] }>()
export function guidedAlt(v: VehicleInfo): GuidedAlt | undefined {
  const c = chosen.get(v.key)
  const same = c && c.over?.alt === v.guided?.alt && c.over?.lat === v.guided?.lat && c.over?.lng === v.guided?.lng && c.over?.frame === v.guided?.frame
  if (c && same) return c
  return v.guided && v.guided.alt !== 0 ? { alt: v.guided.alt, frame: v.guided.frame } : undefined
}

/** A place on the screen: where the press was that asks for something. */
export interface Point { x: number; y: number }
/** the last press anywhere, for what is asked for from a menu of something else */
let pressed: Point | undefined
if (typeof window !== 'undefined') window.addEventListener('pointerdown', (e) => { pressed = { x: e.clientX, y: e.clientY } }, true)

/**
 * TP's Enter Guided Mode Alt (InputBox, with the frame beside it). By the maintainer it is small and where the press was, and
 * not a window in the middle of the screen: one line, the frame a list, gone with Escape or a press beside it.
 */
function AltDialog({ value, frame, unit, at, onAnswer }: { value: string; frame: number; unit: string; at?: Point | undefined; onAnswer(a: { alt: string; frame: number } | null): void }) {
  const [alt, setAlt] = useState(value)
  const [f, setFrame] = useState(frame)
  const error = /^\s*-?\d+\s*$/.test(alt) ? undefined : 'This must be a whole number'
  const ok = () => { if (!error) onAnswer({ alt: alt.trim(), frame: f }) }
  if (isTouch()) return <AltPad value={value} frame={frame} unit={unit} onAnswer={onAnswer} />
  return (
    <Popover anchor={at ?? { x: window.innerWidth / 2, y: window.innerHeight / 2 }} onClose={() => onAnswer(null)} role="dialog" label="Enter Guided Mode Alt" className="menu" style={{ padding: 8, minWidth: 0 }}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' || !(e.target instanceof HTMLInputElement)) return
        e.preventDefault()
        ok()
      }}>
      <div className="fx g6">
        <Select label="Altitude frame" value={f} onChange={setFrame} width={112} small
          options={[{ value: MAV_FRAME.GLOBAL as number, label: 'Absolute' }, { value: REL as number, label: 'Relative' }, { value: MAV_FRAME.GLOBAL_TERRAIN_ALT as number, label: 'Terrain' }]} />
        <Field value={alt} onChange={setAlt} end={unit} error={error} aria-label="Altitude" width={96} small data-autofocus />
        <Button size="small" variant="primary" disabled={error !== undefined} onClick={ok}>OK</Button>
      </div>
    </Popover>
  )
}

const altFrames = [{ value: REL as number, label: 'Above home' }, { value: MAV_FRAME.GLOBAL as number, label: 'Absolute' }, { value: MAV_FRAME.GLOBAL_TERRAIN_ALT as number, label: 'Terrain' }]
/** The same on touch: number keys, and a slide. */
function AltPad({ value, frame, unit, onAnswer }: Parameters<typeof AltDialog>[0]) {
  const [alt, setAlt] = useState(value), [f, setFrame] = useState(frame), [fresh, setFresh] = useState(true)
  return (
    <Dialog title="Set altitude" subtitle={<span className="pad-number">{alt || '0'} <small>{unit}</small></span>} onClose={() => onAnswer(null)}
      footer={<Slide disabled={!/^-?\d+$/.test(alt)} onSent={() => onAnswer({ alt, frame: f })}>Slide to set</Slide>}>
      <Segmented label="Altitude frame" value={f} onChange={setFrame} look="card" options={altFrames} />
      <Pad text={alt} fresh={fresh} minus onChange={(t) => { setAlt(t); setFresh(false) }} />
    </Dialog>
  )
}

/** Set altitude. TP flyToHereAltToolStripMenuItem_Click: asks for it, where the press was, and sends a vehicle already in Guided to it. */
export async function flyToHereAlt(from: Point | undefined = pressed): Promise<GuidedAlt | undefined> {
  const v = await target()
  if (!v) return undefined
  const { alt: unit } = readUnits()
  const text = readSetting('guided_alt', ((v.firmware === 'ArduCopter2' ? 10 : 100) * unit.multiplier).toFixed(0))
  const answer = await ask<{ alt: string; frame: number } | null>((done) =>
    <AltDialog value={text} frame={readSetting('guided_alt_frame', REL as number)} unit={unit.name} at={from} onAnswer={done} />)
  if (!answer) return undefined
  writeSetting('guided_alt', answer.alt)
  writeSetting('guided_alt_frame', answer.frame)
  // the newest: it may have been sent somewhere while the window was open
  const now = useVehicles.getState().vehicles[v.key] ?? v
  const alt = Number(answer.alt) / unit.multiplier
  const next = { alt, frame: answer.frame, over: now.guided }
  chosen.set(v.key, next)
  if (alt !== 0 && readField<string>('mode', v.key) === 'Guided' && now.guided && (now.guided.lat !== 0 || now.guided.lng !== 0))
    await run('Set altitude', () => link.call('vehicle.guided', { vehicle: v.key, lat: now.guided!.lat, lng: now.guided!.lng, alt, frame: answer.frame }))
  return next
}

/** Go here. TP goHereToolStripMenuItem_Click: asks for the altitude first if there is none yet, where the press was. */
export async function flyToHere(at: LngLat, from: Point | undefined = pressed): Promise<void> {
  const v = await target()
  if (!v) return
  if (isTouch()) return begin(v, at)
  const to = guidedAlt(v) ?? (await flyToHereAlt(from))
  if (!to || to.alt === 0) return
  await run('Go here', () => link.call('vehicle.guided', { vehicle: v.key, lat: at.lat, lng: at.lng, alt: to.alt, frame: to.frame }))
}

/** On touch nothing goes there yet: the point is shown with the altitude, to be moved, and a slide sends it. */
function begin(v: VehicleInfo, at: LngLat): void {
  const known = guidedAlt(v), unit = readUnits().alt
  // flying, it starts with the altitude it is at: one kept from another day would send it down
  const now = readField<number>('alt', v.key) ?? 0, flies = readField<boolean>('armed', v.key) === true && now > 2
  const alt = known?.alt ?? (flies ? Math.round(now * unit.multiplier) : Number(readSetting('guided_alt', ''))) / unit.multiplier
  navigate('fly')
  useTouchState.setState({ ring: undefined, up: false, going: { at, alt: alt || (v.firmware === 'ArduCopter2' ? 10 : 100), frame: known?.frame ?? (flies ? REL : readSetting('guided_alt_frame', REL as number)) } })
}
/** What the slide of Go here sends. */
export async function sendTo(vehicle: string, at: LngLat, alt: number, frame: number): Promise<boolean> {
  return run('Go here', () => link.call('vehicle.guided', { vehicle, lat: at.lat, lng: at.lng, alt, frame }))
}

/** Go to coords: 'lat;long;alt' in the planner's unit, or 'lat;long' at the altitude of the last Fly To. */
export async function flyToCoords(): Promise<void> {
  const v = await target()
  if (!v) return
  const text = await prompt({
    title: 'Enter Fly To Coords', label: "Please enter the coords 'lat;long;alt' or 'lat;long'", action: 'Fly To',
    check: (t) => (parseCoords(t) ? undefined : 'These are not coordinates'),
  })
  const p = text === null ? undefined : parseCoords(text)
  if (!p) return
  const known = guidedAlt(v)
  const to = p.alt === undefined ? known ?? (await flyToHereAlt())
    : { alt: p.alt / readUnits().alt.multiplier, frame: known?.frame ?? readSetting('guided_alt_frame', REL as number) }
  if (!to || to.alt === 0) return
  if (isTouch()) {
    navigate('fly')
    return useTouchState.setState({ going: { at: p, alt: to.alt, frame: to.frame } })
  }
  await run('Go to coords', () => link.call('vehicle.guided', { vehicle: v.key, lat: p.lat, lng: p.lng, alt: to.alt, frame: to.frame }))
}

/** Takeoff: Guided, then MAV_CMD_NAV_TAKEOFF. TP takeOffToolStripMenuItem_Click, which takes meters whatever the unit. */
export async function takeoff(): Promise<void> {
  const v = await target()
  if (!v) return
  const text = await prompt({ title: 'Enter Alt', label: 'Enter Takeoff Alt (m)', value: readSetting('takeoff_alt', '5'), action: 'Takeoff', check: number })
  if (text === null) return
  writeSetting('takeoff_alt', String(Number(text)))
  if (!(await run('Takeoff', () => link.call('vehicle.setMode', { vehicle: v.key, mode: 'GUIDED' })))) return
  await run('Takeoff', () => link.call('vehicle.command', { vehicle: v.key, command: MAV_CMD.TAKEOFF, params: [0, 0, 0, 0, 0, 0, Number(text)], requireAck: true }))
}

/** Makes a waypoint the current one and switches to Auto, once confirmed. TP GoToWaypoint. */
export async function goToWaypoint(seq: number): Promise<void> {
  const v = await target()
  if (!v) return
  const yes = isTouch() ? await askSlide(`Slide to waypoint ${seq}`) : await confirm({
    title: 'Go to Waypoint', text: `Go to waypoint ${seq}?\n\nIt becomes the current waypoint and the vehicle switches to Auto.`,
    action: 'Go to Waypoint', showAgain: 'Map2DClickWaypointGoThere',
  })
  if (!yes) return
  if (await run('Go to Waypoint', () => link.call('vehicle.setWPCurrent', { vehicle: v.key, seq })))
    await run('Go to Waypoint', () => link.call('vehicle.setMode', { vehicle: v.key, mode: 'AUTO' }))
}

const roi = (title: string, v: VehicleInfo, at: LngLat, alt: number, frame: number) =>
  run(title, () => link.call('vehicle.commandInt', { vehicle: v.key, command: MAV_CMD.DO_SET_ROI, frame, params: [0, 0, 0, 0], x: e7(at.lat), y: e7(at.lng), z: alt }))

/** Point here: asks the target's height above home. */
export async function pointCameraHere(at: LngLat): Promise<void> {
  const v = await target()
  if (!v) return
  const { alt: unit } = readUnits()
  const text = await prompt({ title: 'Enter Alt', label: `Enter Target Alt (Relative to home), ${unit.name}`, value: '0', action: 'Point here', check: number })
  if (text !== null) await roi('Point here', v, at, Number(text) / unit.multiplier, REL)
}
/** Point At Coords: 'lat;long;alt(abs)', or 'lat;long' on the ground. */
export async function pointCameraAtCoords(): Promise<void> {
  const v = await target()
  if (!v) return
  const text = await prompt({
    title: 'Enter Coords', label: "Please enter the coords 'lat;long;alt(abs)' or 'lat;long'", action: 'Point at coords',
    check: (t) => (parseCoords(t) ? undefined : 'These are not coordinates'),
  })
  const p = text === null ? undefined : parseCoords(text)
  if (!p) return
  const alt = p.alt === undefined ? await groundAt(p) : p.alt / readUnits().alt.multiplier
  if (alt !== undefined) await roi('Point at coords', v, p, alt, MAV_FRAME.GLOBAL)
}
export async function triggerCamera(): Promise<void> {
  const v = await target()
  if (v) await run('Trigger now', () => link.call('vehicle.triggerCamera', { vehicle: v.key }))
}

/** The ground's height in meters above sea level; says so where there is none. */
async function groundAt(at: LngLat): Promise<number | undefined> {
  const [alt] = await services.call('elevation.at', { points: [{ lat: at.lat, lng: at.lng }] }).catch((e: unknown) => {
    console.error('No elevation', e)
    return [null]
  })
  if (typeof alt === 'number') return alt
  await showMessage('Error', 'No SRTM data for this area')
  return undefined
}
/** Set Home Here. TP setHomeHereToolStripMenuItem_Click. */
export async function setHomeHere(at: LngLat): Promise<void> {
  const v = await target()
  if (!v) return
  const alt = await groundAt(at)
  if (alt === undefined) return
  if (!(await confirm({ title: 'Are you sure?', text: 'This will reset the onboard home position (effects RTL etc). Are you Sure?', action: 'Set home here', danger: true }))) return
  const done = await run('Set home here', () =>
    link.call('vehicle.commandInt', { vehicle: v.key, command: MAV_CMD.DO_SET_HOME, frame: MAV_FRAME.GLOBAL, params: [0, 0, 0, 0], x: e7(at.lat), y: e7(at.lng), z: alt }))
  if (done) await run('Set home here', async () => { await link.call('vehicle.getHome', { vehicle: v.key }) })
}
/** Set EKF origin here. Nothing answers it: the vehicle's messages say what came of it. */
export async function setOriginHere(at: LngLat): Promise<void> {
  const v = await target()
  const alt = v && (await groundAt(at))
  if (v && alt !== undefined) await run('Set EKF origin here', () => link.call('vehicle.setOrigin', { vehicle: v.key, lat: at.lat, lng: at.lng, alt }))
}
export async function jumpToTag(): Promise<void> {
  const v = await target()
  if (!v) return
  const text = await prompt({
    title: 'Jump to Tag', label: 'Tag Id', action: 'Jump to tag',
    check: (t) => (/^\s*\d+\s*$/.test(t) && Number(t) <= 65535 ? undefined : 'Invalid Tag. Must be a number from 0 to 65535'),
  })
  if (text !== null) await run('Jump to tag', () => link.call('vehicle.command', { vehicle: v.key, command: MAV_CMD.DO_JUMP_TAG, params: [Number(text)], requireAck: true }))
}
