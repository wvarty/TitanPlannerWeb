import { isTouch } from '../../stores/form.ts'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { VehicleInfo } from '@tgcs/core/api/link.ts'
import { MAV_CMD } from '@tgcs/core/mavlink/generated/enums.ts'
import { Button, Card, confirm, NumberField, prompt, Select, showMessage, type ButtonProps } from '../../components/index.ts'
import { clearTrack } from '../../map/index.ts'
import { armOrDisarm, setMode } from '../../shell/commands.ts'
import { useModes } from '../../shell/modes.ts'
import { link, readField, useField, useItems, useParams, useSetting, useUnits } from '../../stores/index.ts'
import { pressAction } from '../../plugins/parts.tsx'
import { useAdded } from '../../plugins/store.ts'
import { actionLabel, actions, LOITER_RADIUS, MAX_SPEED, mountModes, radiusParam, speedLimits, speedRefused, startRadius, startSpeed, waypointChoices } from './actions.ts'
import { ALT_AMSL } from './alt-amsl.ts'
import { sendText } from './host.ts'
import { showWindow } from '../../windows/WindowHost.tsx'
import { resume } from './ResumeMission.tsx'
import { changeAltitude, commandLong, doAction, report } from './run.ts'

/** `v` is the vehicle when its link can take commands. */
interface For { v: VehicleInfo | undefined }

/**
 * A button of the Actions tab. It works until what it was pressed for is done, so that nothing is sent twice by a double click.
 * In the accent, as TP's are there (its theme's buttons), unless it warns; one that is on or off (a mode, Alt AMSL) is in it
 * only while it is on.
 */
export function Do({ run, why, tip, variant = 'accent', ...rest }: Omit<ButtonProps, 'onClick'> & { run: () => Promise<unknown>; why?: string | undefined }) {
  const [busy, setBusy] = useState(false)
  const button = <Button size="small" variant={variant} {...rest} tip={why ? undefined : tip} disabled={rest.disabled || busy || why !== undefined} onClick={() => {
    setBusy(true)
    void run().finally(() => setBusy(false))
  }} />
  // one that is off takes no pointer, so what is around it says why
  return why ? <span className="why" data-tip={why} aria-description={why}>{button}</span> : button
}
const Line = ({ children }: { children: ReactNode }) => <div className="line">{children}</div>

// TP BUT_quickmanual_Click: the others have no Loiter
const loiters = ['ArduPlane', 'Ateryx', 'ArduRover', 'ArduCopter2']
function Quick({ v }: For) {
  const mode = useField('mode', '')
  const quick = (name: string, tip: string, why?: string) => {
    const on = v !== undefined && mode.toLowerCase() === name.toLowerCase()
    // one of a few that are on or off: in the accent only while it is the one
    return <Do variant={on ? 'accent' : 'default'} aria-pressed={on} disabled={!v} tip={tip} why={why} run={async () => v && setMode(v.key, name)}>{name}</Do>
  }
  return (
    <>
      {quick('Auto', 'Fly the mission')}
      {quick('Loiter', 'Stay here; a plane circles', v && !loiters.includes(v.firmware) ? 'This vehicle has no Loiter mode' : undefined)}
      {quick('RTL', 'Return to launch')}
    </>
  )
}
export const QuickModes = ({ v }: For) => <Card title="Flight"><Line><Quick v={v} /></Line></Card>
export function Flight({ v }: For) {
  const armed = useField('armed', false)
  const mode = useField('mode', '')
  const arm = async () => {
    if (!v) return
    // the toolbar's button disarms at once; this one, among others, asks
    if (!isTouch() && readField<boolean>('armed', v.key) && !(await confirm({ title: 'Disarm', text: 'Are you sure you want to Disarm', action: 'Disarm', danger: true }))) return
    await armOrDisarm(v.key)
  }
  return (
    <Card title="Flight">
      <Line>
        <Do variant={v && armed ? 'danger-text' : 'accent'} disabled={!v} tip="Arm the vehicle, or disarm it" run={arm}>{v && armed ? 'Disarm' : 'Arm'}</Do>
        <Quick v={v} />
      </Line>
      {v ? <Modes v={v} mode={mode} /> : <Line><Select small label="Mode" value={undefined} options={[]} disabled /><Do disabled run={async () => undefined}>Set Mode</Do></Line>}
    </Card>
  )
}
function Modes({ v, mode }: { v: VehicleInfo; mode: string }) {
  const modes = useModes(v)
  const [picked, setPicked] = useState<string>()
  const value = picked ?? modes.find((m) => m.name.toLowerCase() === mode.toLowerCase())?.name
  return (
    <Line>
      <Select small label="Mode" value={value} onChange={setPicked} placeholder="Mode" options={modes.map((m) => ({ value: m.name, label: m.name }))} />
      <Do disabled={value === undefined} tip="Change to the mode beside it" run={async () => value !== undefined && setMode(v.key, value)}>Set Mode</Do>
    </Line>
  )
}

export function Mission({ v, lands }: For & { lands: boolean }) {
  const items = useItems(0)
  const choices = waypointChoices(items.length ? items.at(-1)!.seq + 1 : 1)
  const [picked, setPicked] = useState(0)
  const seq = picked < choices.length ? picked : 0
  return (
    <Card title="Mission">
      <Line>
        <Select small label="Waypoint" value={seq} onChange={setPicked} options={choices} />
        <Do disabled={!v} tip="Fly the mission from the waypoint beside it" run={async () => v && report('Set Waypoint', () => link.call('vehicle.setWPCurrent', { vehicle: v.key, seq }))}>Set Waypoint</Do>
      </Line>
      <Line>
        <Do disabled={!v} tip="Fly the mission from its beginning" run={async () => v && report('Restart', () => link.call('vehicle.setWPCurrent', { vehicle: v.key, seq: 0 }))}>Restart</Do>
        <Do disabled={!v} tip="Fly on from where the mission was broken off. The rest of it is written to the vehicle, and a copter arms and takes off." run={async () => v && resume(v)}>Resume</Do>
        {lands && <Do disabled={!v} tip="Break off the landing and go around" run={async () => v && report('Abort Landing', () => commandLong(v.key, MAV_CMD.DO_GO_AROUND, []))}>Abort Landing</Do>}
      </Line>
    </Card>
  )
}

/** A number, and the button that has the vehicle take it. */
function Change({ name, tip, v, value, onValue, ...field }: For & {
  name: string; tip: string; value: number; onValue(n: number): void; unit: string; min: number; max: number; step?: number; decimals: number; onSet?: never; run(): Promise<unknown>
}) {
  const { run, ...number } = field
  const line = useRef<HTMLDivElement>(null)
  // what is typed and can't be used goes back to the number before as the button is pressed, which must not be what is sent
  const refused = useRef(false)
  return (
    <div className="line" ref={line} onPointerDownCapture={() => {
      refused.current = line.current?.querySelector('[aria-invalid=true]') != null
    }}>
      <Do disabled={!v} tip={tip} run={async () => {
        if (refused.current) await showMessage(name, `This is not a number from ${number.min} to ${number.max}. Nothing was sent.`)
        else await run()
        refused.current = false
      }}>{name}</Do>
      <NumberField {...number} value={value} onChange={onValue} onCard small aria-label={name.replace('Set ', '')} data-tip={tip} />
    </div>
  )
}
const round = (n: number, places: number) => Number(n.toFixed(places))
export function Changes({ v, circles }: For & { circles: boolean }) {
  const units = useUnits()
  const params = useParams()
  const param = (name: string) => params.get(name)?.value
  // kept in the unit they were typed in; another unit starts over, rather than turn 100 m into 100 ft
  const [speed, setSpeed] = useState<{ unit: string; value: number }>()
  const [alt, setAlt] = useState<{ unit: string; value: number }>()
  const [radius, setRadius] = useState<{ unit: string; value: number }>()
  const of = (typed: { unit: string; value: number } | undefined, unit: string) => (typed?.unit === unit ? typed.value : undefined)
  // a plane's own limits, to the tenths inside them: it refuses one just outside
  const limits = speedLimits(v?.firmware ?? '', param)
  const least = limits ? Math.ceil(limits.min * units.speed.multiplier * 10 - 1e-4) / 10 : 0
  const most = limits ? Math.floor(limits.max * units.speed.multiplier * 10 + 1e-4) / 10 : round(MAX_SPEED * units.speed.multiplier, 1)
  const speedNow = of(speed, units.speed.name) ?? Math.max(least, Math.min(most, round(startSpeed(v?.firmware ?? '', param) * units.speed.multiplier, 1)))
  const altNow = of(alt, units.alt.name) ?? 100
  const kept = startRadius(param), vehicle = v?.key, name = radiusParam(param)
  // as the vehicle has it now, asked each time the tab shows; without an answer what was heard last stays. TP FlightData.cs ReadLoiterRadius
  useEffect(() => {
    if (!circles || vehicle === undefined || name === undefined) return
    link.call('params.read', { vehicle, name }).catch(() => undefined)
    return () => setRadius(undefined)
  }, [circles, vehicle, name])
  const radiusNow = of(radius, units.dist.name) ?? round((kept ?? LOITER_RADIUS) * units.dist.multiplier, 0)
  return (
    <Card title="Speed and Altitude">
      <Change
        name="Set Speed" tip="Fly at this speed, until the mission or another mode changes it" v={v} value={speedNow} onValue={(value) => setSpeed({ unit: units.speed.name, value })}
        unit={units.speed.name} min={least} max={most} decimals={1}
        run={async () => v && report('Set Speed', () => commandLong(v.key, MAV_CMD.DO_CHANGE_SPEED, [0, speedNow / units.speed.multiplier, 0, 0, 0, 0, 0]),
          () => speedRefused(v.firmware, readField<string>('mode', v.key) ?? '', param, units.speed))}
      />
      <Change
        name="Set Altitude" tip={v?.firmware === 'ArduCopter2' ? 'Stop here and fly at this height above home. Only in Guided.' : 'Fly at this height above home'} v={v} value={altNow} onValue={(value) => setAlt({ unit: units.alt.name, value })}
        unit={units.alt.name} min={0} max={10000} step={10} decimals={0} run={async () => v && changeAltitude(v, Math.trunc(altNow) / units.alt.multiplier)}
      />
      {circles && (
        <Change
          name="Set Loiter Radius" tip="How wide it circles, which it keeps from now on. Below zero is counterclockwise." v={v} value={radiusNow} onValue={(value) => setRadius({ unit: units.dist.name, value })}
          unit={units.dist.name} min={-10000} max={10000} step={10} decimals={0}
          run={async () => v && setParam('Set Loiter Radius', v, name ?? 'WP_LOITER_RAD', Math.trunc(radiusNow) / units.dist.multiplier)}
        />
      )}
    </Card>
  )
}
const setParam = (title: string, v: VehicleInfo, name: string, value: number) => report(title, async () => {
  const [r] = await link.call('params.write', { vehicle: v.key, values: [{ name, value }] })
  return r?.ok ? { outcome: 'accepted', text: name } : { outcome: 'rejected', text: r?.error ?? `${name} was not written` }
})

export function More({ v, mount }: For & { mount: boolean }) {
  const params = useParams()
  const [picked, setAction] = useState(actions[0]!.id)
  const plugged = useAdded('action')
  // one whose plugin was turned off is not there any more
  const action = actions.some((a) => a.id === picked) || plugged.some((p) => `${p.plugin}:${p.key}` === picked) ? picked : actions[0]!.id
  const [mode, setMount] = useState(0)
  const [amsl, setAmsl] = useSetting(ALT_AMSL, false)
  const message = async () => {
    if (!v) return
    const text = await prompt({ title: 'Enter Message', label: 'Enter Message to be logged', action: 'Send' })
    if (text !== null) await report('Message', () => sendText(v.key, 5, text))
  }
  const reboot = async () => {
    if (v && (await confirm({ title: 'Reboot', text: 'Are you sure you want to reboot the autopilot?', action: 'Reboot', danger: true })))
      await report('Reboot', () => link.call('vehicle.reboot', { vehicle: v.key, bootloader: false }))
  }
  return (
    <Card title="More">
      <Line>
        <span style={{ flex: '2.2 1 0', display: 'flex' }}><Select small label="Action" width="100%" value={action} onChange={setAction} options={[...actions.map((a) => ({ value: a.id, label: actionLabel(a.id) })), ...plugged.map((p) => ({ value: `${p.plugin}:${p.key}`, label: p.key }))]} /></span>
        <Do disabled={!v} tip="Do the action beside it" run={async () => {
          const own = plugged.find((p) => `${p.plugin}:${p.key}` === action)
          if (own) pressAction(own)
          else if (v) await doAction(v, actions.find((a) => a.id === action) ?? actions[0]!)
        }}>Do Action</Do>
      </Line>
      {mount && (
        <Line>
          <Select small label="Gimbal mode" value={mode} onChange={setMount} options={mountModes} />
          <Do disabled={!v} tip="Change to the gimbal mode beside it" run={async () => v && (params.has('MNT_MODE')
            ? setParam('Set Mount', v, 'MNT_MODE', mode) : report('Set Mount', () => commandLong(v.key, MAV_CMD.DO_MOUNT_CONTROL, [0, 0, 0, 0, 0, 0, mode])))}
          >
            Set Mount
          </Do>
        </Line>
      )}
      <Line>
        <Do tip="What the gyros, accelerometers and radio read" run={async () => showWindow('rawsensors')}>Raw Sensors</Do>
        <Do tip="Set up a joystick, and fly with it" run={async () => showWindow('joystick')}>Joystick</Do>
        <Do disabled={!v} tip="Send a message to be kept in the vehicle's log" run={message}>Message</Do>
      </Line>
      <Line>
        <Do tip="Clear the path flown from the map" run={async () => clearTrack()}>Clear Track</Do>
        <Do
          tip="Show the height above sea level in place of above home" aria-pressed={amsl} variant={amsl ? 'accent' : 'default'}
          run={async () => setAmsl(!amsl)}
        >
          Alt AMSL
        </Do>
        <Do variant="danger-text" disabled={!v} tip="Restart the autopilot" run={reboot}>Reboot</Do>
      </Line>
    </Card>
  )
}
