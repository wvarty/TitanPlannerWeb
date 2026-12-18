/** The joystick's channels and buttons on the selected vehicle: TP MainV2.cs joysticksend, JoystickBase.cs clearRCOverride and ProcessButtonEvent. */
import { joystickMethods, type JoystickEnd } from '../api/joystick.ts'
import type { CommandResult } from '../api/link.ts'
import { CHANNELS, type JoyButton } from '../joystick/config.ts'
import { functionName } from '../joystick/functions.ts'
import { JoystickEngine } from '../joystick/engine.ts'
import { arm, doCommand, doCommandInt, setMode, triggerCamera, writeParam, type Link, type Vehicle } from '../link/index.ts'
import { MAV_CMD, MAV_FRAME, MAV_MOUNT_MODE } from '../mavlink/generated/enums.ts'
import type { MavMessages } from '../mavlink/generated/messages.ts'
import type { Feature, FeatureFactory, HostContext } from './feature.ts'

/** Without a reading for this long the window that reads the joystick has stopped. */
export const SILENT = 1000
/**
 * RC_CHANNELS_OVERRIDE, https://mavlink.io/en/messages/common.html#RC_CHANNELS_OVERRIDE: for channels 1 to 8, 0 gives the
 * channel back and 65535 leaves it; for 9 to 18, 0 and 65535 leave it and 65534 gives it back.
 */
const IGNORE = 65535, GIVE_BACK = 65534
/** MANUAL_CONTROL: an axis that is not there, https://mavlink.io/en/messages/common.html#MANUAL_CONTROL */
const NO_AXIS = 32767

type Override = Partial<MavMessages['RC_CHANNELS_OVERRIDE']>
const raw = (f: (n: number) => number): Override => Object.fromEntries(Array.from({ length: CHANNELS }, (_, i) => [`chan${i + 1}_raw`, f(i + 1)]))
const to = (v: Vehicle) => ({ target_system: v.sysid, target_component: v.compid })
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

export function manualControl(firmware: string, c: readonly (number | null)[]): Partial<MavMessages['MANUAL_CONTROL']> {
  const sub = firmware === 'ArduSub'
  const of = (n: number) => (c[n - 1] === IGNORE ? null : c[n - 1] ?? null)
  // ArduSub has no use for "not there" (ArduSub/joystick.cpp transform_manual_control_to_rc_override): it gets the middle
  const none = sub ? 0 : NO_AXIS
  // the throttle is 0 to 1000 everywhere but on a rover (handle_manual_control_axes of each vehicle); TP sends -1000 to 1000
  const z = of(3)
  const up = z === null ? (sub ? 500 : NO_AXIS) : firmware === 'ArduRover' ? z : Math.trunc((z + 1000) / 2)
  return { x: of(1) ?? none, y: of(2) ?? none, z: up, r: of(4) ?? none, buttons: 0 }
}

interface Run {
  engine: JoystickEngine
  rate: number
  read: number
  sent: number
  /** who has had channels from it, and which: they get them back */
  on: { link: Link; v: Vehicle; used: Set<number> } | undefined
  end(why: JoystickEnd['ended']): void
  over: Promise<JoystickEnd>
}

export const joystick: FeatureFactory<typeof joystickMethods> = (ctx) => {
  let run: Run | undefined
  /** they are being let go: what is read goes to them no more */
  const left = new WeakSet<Link>()

  /** TP clearRCOverride: several times, as any of them may be lost. */
  async function giveBack(on: Run['on']): Promise<void> {
    if (!on) return
    const { link, v, used } = on
    for (let n = 1; n <= CHANNELS; n++) Object.assign(v.state, { [`rcoverridech${n}`]: 0 })
    const released = { ...to(v), ...raw((n) => (n <= 8 ? 0 : used.has(n) ? GIVE_BACK : 0)) }
    for (let i = 0; i < 6 && link.isOpen; i++) {
      link.send('RC_CHANNELS_OVERRIDE', released, v)
      await wait(20)
    }
  }

  const feature: Feature<typeof joystickMethods> = {
    handlers: {
      'joystick.run': async ({ config, options, rate }, call) => {
        if (run) throw new Error('A joystick is enabled already')
        let end: Run['end'] = () => {}
        const ended = new Promise<JoystickEnd>((r) => (end = (why) => r({ ended: why })))
        const mine: Run = { engine: new JoystickEngine(config, options), rate, read: Date.now(), sent: 0, on: undefined, end, over: ended }
        run = mine
        const stop = () => end('stopped')
        if (call.signal.aborted) stop()
        call.signal.addEventListener('abort', stop, { once: true })
        const watch = setInterval(() => Date.now() - mine.read > SILENT && end('silent'), 100)
        mine.over = ended.then(async (r) => {
          clearInterval(watch)
          if (run === mine) run = undefined
          await giveBack(mine.on)
          return r
        })
        return mine.over
      },
      'joystick.change': ({ config, options, rate }) => {
        if (!run) return
        Object.assign(run.engine, { config, options })
        run.rate = rate
      },
      'joystick.reading': (reading) => {
        const r = run
        if (!r) return null
        r.read = Date.now()
        const at = ctx.selected()
        const open = at !== undefined && !left.has(at[0]) && at[0].isOpen && !at[0].playback && !at[0].readOnly
        if (r.on && r.on.v !== at?.[1]) {
          void giveBack(r.on)
          r.on = undefined
          r.sent = 0
        }
        const channels = r.engine.channels(reading, (name) => at?.[1].params.get(name)?.value)
        const pressed = r.engine.pressed(reading)
        if (!open) return { channels, sent: false }
        const [link, v] = at
        r.on ??= { link, v, used: new Set() }
        // at its rate, or a reading that is at most half a period early
        if (r.read - r.sent >= 500 / r.rate) {
          r.sent = r.read
          channels.forEach((c, i) => {
            if (c === null || c === IGNORE) return
            r.on!.used.add(i + 1)
            Object.assign(v.state, { [`rcoverridech${i + 1}`]: c })
          })
          if (r.engine.options.manual) link.send('MANUAL_CONTROL', { target: v.sysid, ...manualControl(v.firmware, channels) }, v)
          else link.send('RC_CHANNELS_OVERRIDE', { ...to(v), ...raw((n) => channels[n - 1] ?? (n <= 8 ? IGNORE : 0)) }, v)
        }
        for (const p of pressed) void act(ctx, link, v, p.slot, p.down)
        return { channels, sent: true }
      },
    },
    async leave(link) {
      left.add(link)
      if (run?.on?.link !== link) return
      const { on } = run
      run.on = undefined
      await giveBack(on)
    },
    async stop() {
      run?.end('stopped')
      await run?.over
    },
  }
  return feature
}

async function act(ctx: HostContext, link: Link, v: Vehicle, b: JoyButton, down: boolean): Promise<void> {
  // only a relay follows the button both ways; Custom 1 and 2 are the engine's
  if (b.function === 'Button_axis0' || b.function === 'Button_axis1' || (!down && b.function !== 'Do_Set_Relay')) return
  const action = b.function === 'ChangeMode' ? `Flight mode ${b.mode}` : functionName(b.function)
  const say = (ok: boolean, text: string) => ctx.emit('joystickButton', { vehicle: v.key, action, ok, text })
  try {
    const r = await carryOut(link, v, b, down)
    say(r.outcome === 'accepted' || r.outcome === 'sent', r.text)
  } catch (e) {
    say(false, e instanceof Error ? e.message : String(e))
  }
}

const has = (v: Vehicle, name: string) => v.params.get(name) !== undefined
async function write(link: Link, v: Vehicle, name: string, value: number): Promise<CommandResult> {
  await writeParam(link, v, name, value)
  return { outcome: 'accepted', text: `${name} = ${value}` }
}

async function carryOut(link: Link, v: Vehicle, b: JoyButton, down: boolean): Promise<CommandResult> {
  const { p1, p2, p3, p4 } = b
  switch (b.function) {
    case 'ChangeMode':
      if (!b.mode) throw new Error('No mode is set for this button')
      return setMode(link, v, b.mode)
    case 'Arm': return arm(link, v, true)
    case 'Disarm': return arm(link, v, false)
    case 'TakeOff': {
      const mode = await setMode(link, v, 'Guided')
      // TP goes on when the mode was refused
      if (mode.outcome === 'rejected') return { ...mode, text: `The vehicle refused Guided: ${mode.text}` }
      return doCommand(link, v, MAV_CMD.TAKEOFF, [0, 0, 0, 0, 0, 0, v.firmware === 'ArduCopter2' ? 2 : 20])
    }
    case 'Do_Set_Relay': return doCommand(link, v, MAV_CMD.DO_SET_RELAY, [p1, down ? 1 : 0])
    case 'Do_Repeat_Relay': return doCommand(link, v, MAV_CMD.DO_REPEAT_RELAY, [p1, p2, p3])
    case 'Do_Set_Servo': return doCommand(link, v, MAV_CMD.DO_SET_SERVO, [p1, p2])
    // the time is in seconds, https://mavlink.io/en/messages/common.html#MAV_CMD_DO_REPEAT_SERVO
    case 'Do_Repeat_Servo': return doCommand(link, v, MAV_CMD.DO_REPEAT_SERVO, [p1, p2, p3, p4])
    case 'Digicam_Control': return triggerCamera(link, v)
    // TP writes MNT_MODE, which ArduPilot no longer has; the modes of its MNT1_DEFLT_MODE are MAV_MOUNT_MODE's
    // (https://mavlink.io/en/messages/common.html#MAV_CMD_DO_MOUNT_CONFIGURE)
    case 'Mount_Mode': return has(v, 'MNT_MODE') ? write(link, v, 'MNT_MODE', p1) : doCommand(link, v, MAV_CMD.DO_MOUNT_CONFIGURE, [p1])
    case 'Toggle_Pan_Stab': {
      const now = v.params.get('MNT_STAB_PAN')
      if (!now) throw new Error('This vehicle has no MNT_STAB_PAN')
      return write(link, v, 'MNT_STAB_PAN', now.value > 0 ? 0 : 1)
    }
    case 'Gimbal_pnt_track': {
      const at = v.state.GimbalPoint
      if (!at) throw new Error('Where the gimbal looks is not known')
      return doCommandInt(link, v, { command: MAV_CMD.DO_SET_ROI, frame: MAV_FRAME.GLOBAL, params: [], x: Math.trunc(at.lat * 1e7), y: Math.trunc(at.lng * 1e7), z: at.alt })
    }
    case 'Mount_Control_0': return doCommand(link, v, MAV_CMD.DO_MOUNT_CONTROL, [0, 0, 0, 0, 0, 0, MAV_MOUNT_MODE.MAVLINK_TARGETING])
    case 'Button_axis0': case 'Button_axis1': return { outcome: 'sent', text: '' }
  }
}
