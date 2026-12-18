/** Serves core/src/api/calibration.ts. Everything here is sent once, for a press; nothing is sent because a page was opened. */
import type { CommandResult } from '../api/link.ts'
import type { calibrationMethods, DriveEnd, Transponder } from '../api/calibration.ts'
import { CancelledError, LinkError, TimeoutError, writeParam, type Link, type Vehicle } from '../link/index.ts'
import { MAV_CMD, MAV_DATA_STREAM, MAV_RESULT } from '../mavlink/generated/enums.ts'
import { MSG_ID } from '../mavlink/generated/messages.ts'
import { AccelCalibration, type AccelEnd } from '../setup/accel-cal.ts'
import { CompassTracker } from '../setup/compass-cal.ts'
import { functionOf } from '../setup/motors.ts'
import { pathAt } from '../setup/servo-row.ts'
import type { FeatureFactory, HostContext } from './feature.ts'
import { LiveCompass } from './live-compass.ts'

const sleep = (ms: number, signal?: AbortSignal) => new Promise<void>((done) => {
  if (signal?.aborted) return done()
  const t = setTimeout(done, ms)
  signal?.addEventListener('abort', () => {
    clearTimeout(t)
    done()
  }, { once: true })
})
const resultName = (r: number): string => Object.entries(MAV_RESULT).find(([, v]) => v === r)?.[0] ?? `result ${r}`

/** A command sent once, and its answer. `still`: whether it is wanted when its turn comes. */
async function once(link: Link, v: Vehicle, command: number, p: readonly number[], timeout = 3000, still = () => true): Promise<CommandResult> {
  if (!link.isOpen || link.playback) throw new LinkError('Not connected')
  if (link.readOnly) throw new LinkError('This link is read only')
  return link.exclusive(`${v.key}:cmd:${command}`, () => !still() ? Promise.resolve<CommandResult>({ outcome: 'rejected', text: 'Stopped' }) : link.request<CommandResult>({
    what: Object.entries(MAV_CMD).find(([, c]) => c === command)?.[0] ?? `command ${command}`, timeout, retries: 0,
    send: () => link.command(v, command, p),
    expect: (done, again) => [link.subscribe('COMMAND_ACK', v, (ack) => {
      if (ack.command !== command) return
      if (ack.result === MAV_RESULT.IN_PROGRESS) again(false, 0)
      else done({ outcome: ack.result === MAV_RESULT.ACCEPTED ? 'accepted' : 'rejected', result: ack.result, text: resultName(ack.result) })
    })],
  })).catch((e: unknown): CommandResult => {
    if (e instanceof TimeoutError) return { outcome: 'timeout', text: e.message }
    throw e
  })
}
/** Why it refused: the vehicle says so in a message of its own, which comes about with its answer. */
async function withReason(link: Link, v: Vehicle, r: Promise<CommandResult>, is: (text: string) => boolean): Promise<CommandResult> {
  const said: string[] = []
  const off = link.onMessage((m) => void (m.vehicle === v.key && is(m.text) && said.push(m.text)))
  try {
    const result = await r
    if (result.outcome !== 'rejected') return result
    for (let i = 0; i < 10 && said.length === 0; i++) await sleep(100)
    return said.length > 0 ? { ...result, text: said[0]! } : result
  } finally {
    off()
  }
}
const aboutMotors = (s: string) => /motor/i.test(s) && !/^starting/i.test(s)
const aboutCompass = (s: string) => /compass/i.test(s) && !s.startsWith('PreArm') && !s.endsWith('failed to start')

type Driven = { path: [number, number][]; rest?: number | undefined; since: number; sent?: number; sentAt: number; heard: boolean }
/** a pulse that is held is sent again this often, in case one is lost; ms */
const RESEND = 1000, STEP = 50

class Drive {
  readonly outputs = new Map<number, Driven>()
  readonly #borrowed = new Map<number, number>()
  readonly abort = new AbortController()
  readonly over: Promise<DriveEnd>
  readonly link: Link
  readonly #v: Vehicle
  constructor(link: Link, v: Vehicle, outputs: readonly { servo: number; path: [number, number][]; rest?: number | undefined }[]) {
    this.link = link
    this.#v = v
    for (const o of outputs) this.outputs.set(o.servo, { ...o, since: 0, sentAt: 0, heard: false })
    this.over = this.#run()
  }
  replace(servo: number, path: [number, number][], rest: number | undefined): void {
    const o = this.outputs.get(servo)!
    Object.assign(o, { path, rest, since: this.link.clock() })
  }
  #armed(): boolean {
    return this.#v.state.armed === true
  }
  async #run(): Promise<DriveEnd> {
    const link = this.link, v = this.#v
    let how: DriveEnd['how'] = 'done', error: string | undefined
    try {
      for (const servo of this.outputs.keys()) {
        const f = functionOf(v.params, servo)
        if (f === 0) continue
        // noted before it is borrowed, so that it is set back even if borrowing it is cut short
        this.#borrowed.set(servo, f)
        await writeParam(link, v, `SERVO${servo}_FUNCTION`, 0)
        if (this.abort.signal.aborted) break
      }
      for (const o of this.outputs.values()) o.since = link.clock()
      while (!this.abort.signal.aborted) {
        if (this.#armed()) {
          how = 'armed'
          break
        }
        const now = link.clock()
        let going = false
        for (const [servo, o] of this.outputs) {
          const pwm = pathAt(o.path, now - o.since)
          if (pwm === undefined) continue
          going = true
          if (pwm === o.sent && now - o.sentAt < RESEND) continue
          o.sent = pwm
          o.sentAt = now
          if (o.heard) {
            link.command(v, MAV_CMD.DO_SET_SERVO, [servo, pwm])
            continue
          }
          // the first is acknowledged, to find out that the autopilot takes it
          const r = await once(link, v, MAV_CMD.DO_SET_SERVO, [servo, pwm])
          if (r.outcome === 'timeout') throw new Error("the vehicle doesn't answer")
          if (r.outcome !== 'accepted') throw new Error(`the autopilot refused to drive Servo ${servo}`)
          o.heard = true
          o.since += link.clock() - now
        }
        if (!going) break
        await sleep(STEP, this.abort.signal)
      }
      if (this.abort.signal.aborted) how = 'stopped'
    } catch (e) {
      how = 'failed'
      error = e instanceof Error ? e.message : String(e)
    }
    return { how, error, left: await this.#setBack() }
  }
  async #setBack(): Promise<[number, number][]> {
    for (const [servo, o] of this.outputs)
      // first, in case the function doesn't go back
      if (o.rest !== undefined && o.sent !== undefined && !this.#armed()) this.link.command(this.#v, MAV_CMD.DO_SET_SERVO, [servo, o.rest])
    const left: [number, number][] = []
    for (const [servo, f] of this.#borrowed)
      await writeParam(this.link, this.#v, `SERVO${servo}_FUNCTION`, f, true).catch(() => void left.push([servo, f]))
    return left
  }
}

export const calibration: FeatureFactory<typeof calibrationMethods> = (ctx: HostContext) => {
  const accel = new Map<string, { cal: AccelCalibration; confirm(): void }>()
  const trackers = new WeakMap<Vehicle, CompassTracker>()
  const drives = new Map<string, Drive>()
  const live = new Map<string, () => void>()
  const told = new WeakMap<Vehicle, string>()
  /** ms since it started */
  const upFor = new WeakMap<Vehicle, number>()
  /** by vehicle: how often its motors were stopped, and how many tests wait for an answer */
  const stops = new Map<string, number>(), asking = new Map<string, number>()
  /** the motors that still spin, as far as is known: until when, and the highest */
  const spinning = new Map<string, { link: Link; v: Vehicle; until: number; motors: number }>()
  /** Nobody is left to wait for the answer. */
  const stopMotors = async (which: (link: Link) => boolean = () => true) => {
    const all = [...spinning].filter(([, s]) => which(s.link) && s.until > s.link.clock())
    for (const [key] of all) {
      spinning.delete(key)
      stops.set(key, (stops.get(key) ?? 0) + 1)
    }
    for (let i = 0; i < 3 && all.length > 0; i++) {
      if (i > 0) await sleep(50)
      for (const [, { link, v, motors }] of all) for (let m = 1; m <= motors; m++) link.command(v, MAV_CMD.DO_MOTOR_TEST, [m, 0, 0, 0, 0])
    }
  }
  const watched = new WeakSet<AbortSignal>()
  const stopDrives = async (which: (link: Link) => boolean = () => true) => {
    const mine = [...drives.values()].filter((d) => which(d.link))
    for (const d of mine) d.abort.abort()
    await Promise.all(mine.map((d) => d.over))
  }

  const orderOf = (v: Vehicle) => [1, 2, 3].map((n) => Math.round(v.params.get(`COMPASS_PRIO${n}_ID`)?.value ?? 0))
  const tracker = (v: Vehicle) => {
    let t = trackers.get(v)
    if (!t) trackers.set(v, (t = new CompassTracker()))
    return t
  }
  const tell = (v: Vehicle) => ctx.emit('compassCal', { key: v.key, state: tracker(v).state })
  ctx.onLink((link) => {
    if (link.playback) return
    return link.onFrame(({ frame, vehicle: v }) => {
      const now = link.clock()
      if (frame.is('SYSTEM_TIME') || frame.is('ATTITUDE')) {
        const { time_boot_ms: at } = frame.data, was = upFor.get(v) ?? 0
        upFor.set(v, at)
        // it counts from its start, and packets can overtake one another
        if (at + 5000 < was) {
          tracker(v).rebooted(now)
          if (tracker(v).state.started) tracker(v).state.started = orderOf(v)
          tell(v)
          ctx.emit('rebooted', { key: v.key })
        }
        return
      }
      if (frame.is('MAG_CAL_PROGRESS') ? tracker(v).progress(frame.data, now) : frame.is('MAG_CAL_REPORT') && tracker(v).report(frame.data, now)) {
        // the report comes over and over
        const { heardAt: _, ...said } = tracker(v).state
        const text = JSON.stringify(said)
        if (frame.is('MAG_CAL_REPORT') && told.get(v) === text) return
        told.set(v, text)
        tell(v)
      }
    })
  })
  const acceptedOrRejected = (r: CommandResult) => r.outcome === 'accepted' || r.outcome === 'rejected'

  const askTransponder = (link: Link, v: Vehicle, id: number) => void link.send('UAVIONIX_ADSB_GET', { ReqMessageId: id }, v)
  const clean = (s: string) => s.split('\0')[0]!.trim()

  return {
    handlers: {
      'accel.calibrate': async ({ vehicle }, { signal, progress }) => {
        const [link, v] = ctx.at(vehicle)
        if (!link.isOpen || link.playback) throw new LinkError('Not connected')
        if (link.readOnly) throw new LinkError('This link is read only')
        if (accel.has(vehicle)) throw new Error('The accelerometers are being calibrated already')
        const cal = new AccelCalibration(link.clock())
        const offs: (() => void)[] = []
        let watch: TimerHandle | undefined
        let shown = JSON.stringify(cal.step)
        const tellStep = () => {
          const text = JSON.stringify(cal.step)
          if (text !== shown) progress(cal.step)
          shown = text
        }
        try {
          return await new Promise<AccelEnd>((resolve, reject) => {
            const after = (end: AccelEnd | undefined) => (end ? resolve(end) : tellStep())
            accel.set(vehicle, {
              cal,
              confirm: () => {
                cal.confirm(link.clock())
                tellStep()
              },
            })
            offs.push(
              link.subscribe('COMMAND_LONG', v, (d) => void (d.command === MAV_CMD.ACCELCAL_VEHICLE_POS && after(cal.asked(d.param1, link.clock())))),
              link.onMessage((m) => void (m.vehicle === v.key && after(cal.said(m.text)))),
              link.subscribe('COMMAND_ACK', v, (ack) => {
                if (ack.command === MAV_CMD.PREFLIGHT_CALIBRATION && ack.result !== MAV_RESULT.ACCEPTED && ack.result !== MAV_RESULT.IN_PROGRESS) resolve(AccelCalibration.refused)
              }),
              link.onClosed(() => reject(new LinkError('The link closed'))),
            )
            signal.addEventListener('abort', () => reject(new CancelledError()), { once: true })
            watch = setInterval(() => after(cal.gone(link.clock())), 1000)
            link.command(v, MAV_CMD.PREFLIGHT_CALIBRATION, [0, 0, 0, 0, 1, 0, 0])
          })
        } finally {
          clearInterval(watch)
          for (const off of offs) off()
          accel.delete(vehicle)
        }
      },
      'accel.confirm': ({ vehicle }) => {
        const [link, v] = ctx.at(vehicle)
        const run = accel.get(vehicle)
        if (!run?.cal.step.ready) return
        // no answer comes to this: the vehicle takes its reading and asks for the next
        if (!link.command(v, MAV_CMD.ACCELCAL_VEHICLE_POS, [run.cal.step.pos])) throw new LinkError('Not connected')
        run.confirm()
      },

      'compass.state': ({ vehicle }) => {
        const [, v] = ctx.at(vehicle)
        const { state } = tracker(v)
        if (v.params.has('COMPASS_PRIO1_ID')) state.started ??= orderOf(v)
        return state
      },
      'compass.calibrate': async ({ vehicle, action }) => {
        const [link, v] = ctx.at(vehicle)
        const t = tracker(v)
        const send = (command: number, p: number[]) => withReason(link, v, once(link, v, command, p, 5000), aboutCompass)
        if (action === 'start') {
          // of all the compasses in use: each is saved as it is calibrated, and tried again where it fails
          const r = await send(MAV_CMD.DO_START_MAG_CAL, [0, 1, 1])
          if (r.outcome === 'accepted') t.started(link.clock())
          tell(v)
          return r
        }
        const keep = action === 'accept'
        const r = await once(link, v, keep ? MAV_CMD.DO_ACCEPT_MAG_CAL : MAV_CMD.DO_CANCEL_MAG_CAL, [0, 0, 1], 5000)
        // the vehicle ends it either way, and says no where one wasn't calibrated yet
        if (acceptedOrRejected(r)) t.end(keep, link.clock())
        tell(v)
        return r
      },
      'compass.live': async ({ vehicle }, { signal, progress }) => {
        const [link, v] = ctx.at(vehicle)
        if (live.has(vehicle)) throw new Error('A live calibration is running already')
        if (link.readOnly || link.playback || !link.isOpen) throw new LinkError('Not connected')
        const done = new AbortController()
        live.set(vehicle, () => done.abort())
        signal.addEventListener('abort', () => done.abort(), { once: true })
        try {
          return await new LiveCompass(link, v).run(done.signal, signal, progress)
        } finally {
          live.delete(vehicle)
        }
      },
      'compass.liveDone': ({ vehicle }) => live.get(vehicle)?.(),

      'motor.test': ({ vehicle, motor, throttle, seconds, count }, { closed }) => {
        const [link, v] = ctx.at(vehicle)
        if (closed && !watched.has(closed)) {
          watched.add(closed)
          closed.addEventListener('abort', () => void stopMotors(), { once: true })
        }
        // from before it is answered, which may take 3 s; with several it is one after the other, each for its time
        const was = spinning.get(vehicle), each = Math.max(1, count)
        spinning.set(vehicle, { link, v, until: Math.max(was?.until ?? 0, link.clock() + 4000 + seconds * 1000 * each), motors: Math.max(was?.motors ?? 0, motor + each - 1) })
        const told = stops.get(vehicle)
        asking.set(vehicle, (asking.get(vehicle) ?? 0) + 1)
        // MOTOR_TEST_THROTTLE_PERCENT is 0
        return withReason(link, v, once(link, v, MAV_CMD.DO_MOTOR_TEST, [motor, 0, throttle, seconds, count], 3000, () => stops.get(vehicle) === told), aboutMotors)
          .finally(() => asking.set(vehicle, asking.get(vehicle)! - 1))
      },
      'motor.stop': async ({ vehicle, motors }) => {
        const [link, v] = ctx.at(vehicle)
        if (!link.isOpen) throw new LinkError('Not connected')
        // a test that still waits for its turn isn't sent any more, and the answer to one that was sent isn't this one's
        stops.set(vehicle, (stops.get(vehicle) ?? 0) + 1)
        const spun = spinning.get(vehicle)
        let others = asking.get(vehicle) ?? 0
        // not after what still waits for its answer: all of them at once, the first that is heard stops them all
        const first = link.request<CommandResult>({
          what: 'stopping the motors', timeout: 1000, retries: 3,
          send: () => {
            for (let m = 1; m <= motors; m++) link.command(v, MAV_CMD.DO_MOTOR_TEST, [m, 0, 0, 0, 0])
          },
          expect: (done) => [link.subscribe('COMMAND_ACK', v, (ack) => {
            if (ack.command === MAV_CMD.DO_MOTOR_TEST && others-- <= 0)
              done({ outcome: ack.result === MAV_RESULT.ACCEPTED ? 'accepted' : 'rejected', result: ack.result, text: resultName(ack.result) })
          })],
        })
        return withReason(link, v, first.then((r) => {
          if (spinning.get(vehicle) === spun) spinning.delete(vehicle)
          return r
        }).catch((e: unknown): CommandResult => {
          if (e instanceof TimeoutError) return { outcome: 'timeout', text: e.message }
          throw e
        }), aboutMotors)
      },

      'outputs.drive': async ({ vehicle, outputs }, { signal, progress }) => {
        const [link, v] = ctx.at(vehicle)
        if (v.state.armed === true) return { how: 'armed', left: [] }
        const running = drives.get(vehicle)
        if (running) {
          if (!running.abort.signal.aborted && outputs.every((o) => running.outputs.has(o.servo)) && outputs.length === running.outputs.size) {
            for (const o of outputs) running.replace(o.servo, o.path, o.rest)
            return running.over
          }
          running.abort.abort()
          await running.over
        }
        if (link.readOnly || link.playback || !link.isOpen) throw new LinkError('Not connected')
        const drive = new Drive(link, v, outputs)
        drives.set(vehicle, drive)
        signal.addEventListener('abort', () => drive.abort.abort(), { once: true })
        progress({ driving: true })
        try {
          return await drive.over
        } finally {
          if (drives.get(vehicle) === drive) drives.delete(vehicle)
        }
      },
      'outputs.stop': async ({ vehicle }) => {
        const d = drives.get(vehicle)
        d?.abort.abort()
        await d?.over
      },

      // TP Utilities/ParamWriteByName.cs ReadBatch
      'params.readNames': async ({ vehicle, names }, { signal }) => {
        const [link, v] = ctx.at(vehicle)
        const left = new Set(names), found: string[] = []
        const offs = [
          link.subscribe('PARAM_VALUE', v, (d) => void (left.delete(d.param_id) && found.push(d.param_id))),
          link.subscribe('PARAM_ERROR', v, (d) => void left.delete(d.param_id)),
        ]
        try {
          for (let attempt = 0; attempt < 3 && left.size > 0 && !signal.aborted; attempt++) {
            for (const name of left) {
              if (signal.aborted) break
              link.send('PARAM_REQUEST_READ', { target_system: v.sysid, target_component: v.compid, param_index: -1, param_id: name }, v)
              await sleep(20, signal)
            }
            for (let i = 0; i < 30 && left.size > 0 && !signal.aborted; i++) await sleep(50, signal)
          }
        } finally {
          for (const off of offs) off()
        }
        return found
      },

      'rc.rate': ({ vehicle, hz }) => {
        const [link, v] = ctx.at(vehicle)
        link.send('REQUEST_DATA_STREAM', {
          target_system: v.sysid, target_component: v.compid, req_message_rate: hz ?? Math.max(0, link.config.rates.rc), start_stop: 1, req_stream_id: MAV_DATA_STREAM.RC_CHANNELS,
        }, v)
      },

      'transponder.ask': async ({ vehicle }, { signal }) => {
        const [link, v] = ctx.at(vehicle)
        const has: Transponder = {}
        // it is another component of the vehicle, and answers everyone
        const off = link.onFrame(({ frame }) => {
          if (frame.sysid !== v.sysid) return
          if (frame.is('UAVIONIX_ADSB_OUT_CFG_FLIGHTID')) has.flightId = clean(frame.data.flight_id)
          if (frame.is('UAVIONIX_ADSB_OUT_CFG_REGISTRATION')) has.registration = clean(frame.data.registration)
        })
        askTransponder(link, v, MSG_ID.UAVIONIX_ADSB_OUT_CFG_FLIGHTID)
        askTransponder(link, v, MSG_ID.UAVIONIX_ADSB_OUT_CFG_REGISTRATION)
        for (let i = 0; i < 30 && (has.flightId === undefined || has.registration === undefined) && !signal.aborted; i++) await sleep(100, signal)
        off()
        return has
      },
      'transponder.save': async ({ vehicle, what, id }, { signal }) => {
        const [link, v] = ctx.at(vehicle)
        if (link.readOnly || link.playback || !link.isOpen) throw new LinkError('Not connected')
        // as they are sent over the air: eight letters, digits or spaces
        const body = `${id.padEnd(8)}\0`
        let has: string | undefined
        // twice, as nothing says it has arrived; what the transponder has then is asked for
        for (let i = 0; i < 2; i++) {
          if (what === 'flightId') link.send('UAVIONIX_ADSB_OUT_CFG_FLIGHTID', { flight_id: body }, v)
          else link.send('UAVIONIX_ADSB_OUT_CFG_REGISTRATION', { registration: body }, v)
          await sleep(200, signal)
        }
        const off = link.onFrame(({ frame }) => {
          if (frame.sysid !== v.sysid) return
          if (what === 'flightId' && frame.is('UAVIONIX_ADSB_OUT_CFG_FLIGHTID')) has = clean(frame.data.flight_id)
          if (what === 'registration' && frame.is('UAVIONIX_ADSB_OUT_CFG_REGISTRATION')) has = clean(frame.data.registration)
        })
        askTransponder(link, v, what === 'flightId' ? MSG_ID.UAVIONIX_ADSB_OUT_CFG_FLIGHTID : MSG_ID.UAVIONIX_ADSB_OUT_CFG_REGISTRATION)
        for (let i = 0; i < 30 && has === undefined && !signal.aborted; i++) await sleep(100, signal)
        off()
        return { has }
      },
    },
    async leave(link) {
      const its = (l: Link) => l === link
      for (const [key, end] of live) if (ctx.at(key)[0] === link) end()
      await Promise.all([stopMotors(its), stopDrives(its)])
    },
    async stop() {
      await Promise.all([stopMotors(), stopDrives()])
    },
  }
}
