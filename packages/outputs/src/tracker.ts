/** Turns an antenna to the selected vehicle, ten times a second. TP Antenna/TrackerUI.cs. */
import type { SerialOptions } from '@tgcs/transports/index.ts'
import { SerialTransport } from '@tgcs/transports/index.ts'
import type { trackerMethods, TrackerState } from '@tgcs/core/api/tracker.ts'
import type { FeatureFactory } from '@tgcs/core/host/feature.ts'
import { LinkError } from '@tgcs/core/link/index.ts'
import { pointAt, trackerSetup, wrap180, type TrackerConfig } from '@tgcs/core/outputs/tracker.ts'

export const trackerWith = (o: { create?: SerialOptions['create']; /** for tests */ pace?: number } = {}): FeatureFactory<typeof trackerMethods> => (ctx) => {
  let port: SerialTransport | undefined, config: TrackerConfig | undefined, timer: NodeJS.Timeout | undefined
  let output: TrackerState['output'], problem = '', starting = false, finding = false
  const place = (): TrackerState['vehicle'] => {
    const s = ctx.selected()?.[1].state
    if (!s || (s.lat === 0 && s.lng === 0) || (s.TrackerLocation.lat === 0 && s.TrackerLocation.lng === 0)) return null
    return { azimuth: s.AZToMAV, elevation: s.ELToMAV, distance: s.DistToHome }
  }
  const state = (): TrackerState => {
    const vehicle = place(), running = port !== undefined
    return {
      running, finding, vehicle, ...(output && { output }), tone: problem ? 'bad' : !running ? 'off' : vehicle ? 'good' : 'caution',
      status: problem || (!running ? 'Not connected' : vehicle ? finding ? 'Looking for the best pan trim' : 'The antenna follows the vehicle' : 'Waiting for a vehicle with a position and a home'),
    }
  }
  const tell = () => { ctx.emit('tracker', state()) }
  const stop = async () => {
    clearInterval(timer)
    const p = port
    port = output = undefined
    tell()
    await p?.close()
  }
  return {
    handlers: {
      'tracker.start': async ({ path, baud, config: c }) => {
        if (port || starting) throw new LinkError('The antenna tracker is connected already')
        if (c.type !== 'degree' && !c.pan.range) throw new LinkError('Invalid Pan Range')
        if (c.type !== 'degree' && !c.tilt.range) throw new LinkError('Invalid Tilt Range')
        starting = true
        problem = ''
        try {
          const p = new SerialTransport(path, baud, o.create ? { create: o.create } : {})
          await p.open()
          config = c
          port = p
          p.onState((s) => {
            if (typeof s !== 'object' || port !== p) return
            problem = s.error
            void stop()
          })
          const setup = trackerSetup(c)
          if (setup.length) await p.write(setup)
          const point = (az: number, el: number) => {
            const { bytes, ...now } = pointAt(config!, az, el)
            output = now
            p.write(bytes).catch(() => {})
          }
          // ahead and level until there is something to follow, as in TP
          point(config.pan.trim, config.tilt.trim)
          let round = 0
          timer = setInterval(() => {
            const at = place()
            if (at) point(at.azimuth, at.elevation)
            if (round++ % 5 === 0) tell()
          }, 100)
          tell()
        } finally {
          starting = false
        }
      },
      'tracker.trim': ({ pan, tilt }) => { if (config) config = { ...config, pan: { ...config.pan, trim: pan }, tilt: { ...config.tilt, trim: tilt } } },
      'tracker.find': async (_, { signal, progress }) => {
        if (!port || !config) throw new LinkError('Connect the antenna tracker first')
        if (finding) throw new LinkError('It is looking already')
        const snr = () => ctx.selected()?.[1].state.localsnrdb ?? 0
        if (!(snr() > 0)) throw new LinkError('No valid Sik radio')
        const before = config.pan.trim, quarter = config.pan.range / 4, p = port
        const turn = (pan: number) => { if (config) config = { ...config, pan: { ...config.pan, trim: wrap180(pan) } } }
        const wait = async (ms: number) => {
          await new Promise((r) => setTimeout(r, ms * (o.pace ?? 1)))
          if (signal.aborted || port !== p) throw new LinkError('Cancelled')
        }
        // TP checkpos: time to get to the first, and for the radio's report at each
        const best = async (from: number, to: number, step: number) => {
          let at = before, most = 0
          turn(from)
          await wait(4000)
          for (let n = from; n < to; n += step) {
            turn(n)
            await wait(2000)
            const now = snr()
            progress({ pan: wrap180(n), snr: now })
            if (now > most) {
              most = now
              at = n
            }
          }
          if (!most) throw new LinkError('The radio no longer says how well it hears the vehicle')
          return at
        }
        finding = true
        tell()
        try {
          let at = await best(before - quarter, before + quarter, 30)
          at = await best(at - 30, at + 30, 5)
          at = await best(at - 5, at + 5, 1)
          turn(at)
          return { pan: Math.round(wrap180(at)) }
        } catch (e) {
          turn(before)
          throw e
        } finally {
          finding = false
          tell()
        }
      },
      'tracker.stop': () => {
        problem = ''
        return stop()
      },
      'tracker.state': () => state(),
    },
    stop,
  }
}
export const tracker = trackerWith()
