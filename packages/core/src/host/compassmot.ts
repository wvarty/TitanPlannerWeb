/** TP ConfigCompassMot.cs. On the vehicle: ArduCopter/compassmot.cpp. */
import { compassmotMethods } from '../api/compassmot.ts'
import type { Link, Vehicle } from '../link/index.ts'
import { MAV_CMD, MAV_RESULT } from '../mavlink/generated/enums.ts'
import type { FeatureFactory } from './feature.ts'

const SUCCEEDED = 'Calibration successful', FAILED = 'Failed'
/** TP SendAck: any acknowledgement ends it, so it goes twice in case one is lost. */
function finish(link: Link, v: Vehicle): void {
  const ack = { command: MAV_CMD.PREFLIGHT_CALIBRATION, result: MAV_RESULT.ACCEPTED }
  link.send('COMMAND_ACK', ack, v)
  setTimeout(() => link.send('COMMAND_ACK', ack, v), 20)
}

export const compassmot: FeatureFactory<typeof compassmotMethods> = (ctx) => {
  const running = new Map<string, () => void>()
  /** its second goes 20 ms after the first */
  const sent = () => new Promise<void>((done) => setTimeout(done, 40))
  return {
    handlers: {
      'compassmot.run': ({ vehicle }, call) => {
        const [link, v] = ctx.at(vehicle)
        if (running.has(vehicle)) throw new Error('The calibration is running already')
        if (!link.isOpen || link.playback || link.readOnly) throw new Error('Not connected')
        return new Promise((resolve) => {
          let started = false, why = ''
          const offs: (() => void)[] = []
          const end = (ok: boolean, text: string) => {
            offs.forEach((f) => f())
            running.delete(vehicle)
            resolve({ ok, text })
          }
          const cancel = () => {
            finish(link, v)
            end(false, 'Canceled')
          }
          running.set(vehicle, cancel)
          call.signal.addEventListener('abort', cancel, { once: true })
          const begun = () => {
            if (started) return
            started = true
            call.progress('started')
          }
          // TP sends it twice at once; the second is then refused, as one is running
          const ask = () => link.command(v, MAV_CMD.PREFLIGHT_CALIBRATION, [0, 0, 0, 0, 0, 1, 0])
          let asked = 1
          const timer = setInterval(() => {
            if (started) return
            if (asked++ < 3) ask()
            else {
              // it may have started all the same: the motors must not be left spinning
              finish(link, v)
              end(false, 'No answer from the vehicle')
            }
          }, 2000)
          offs.push(
            () => clearInterval(timer),
            () => call.signal.removeEventListener('abort', cancel),
            link.onClosed(() => end(false, 'The link closed')),
            link.subscribe('COMMAND_ACK', v, (a) => {
              if (a.command !== MAV_CMD.PREFLIGHT_CALIBRATION || started) return
              if (a.result === MAV_RESULT.ACCEPTED || a.result === MAV_RESULT.IN_PROGRESS) begun()
              // what it says about it comes just before
              else end(false, why || 'The vehicle refused to start')
            }),
            link.subscribe('STATUSTEXT', v, ({ text }) => {
              if (!started) why = text
              else if (text === SUCCEEDED || text === FAILED) end(text === SUCCEEDED, text)
            }),
            link.subscribe('COMPASSMOT_STATUS', v, (s) => {
              begun()
              call.progress({ throttle: s.throttle / 10, current: s.current, interference: s.interference, x: s.CompensationX, y: s.CompensationY, z: s.CompensationZ })
            }),
          )
          ask()
        })
      },
      'compassmot.finish': ({ vehicle }) => {
        if (running.has(vehicle)) finish(...ctx.at(vehicle))
      },
    },
    async leave(link) {
      const mine = [...running].filter(([key]) => ctx.at(key)[0] === link)
      for (const [, cancel] of mine) cancel()
      if (mine.length) await sent()
    },
    async stop() {
      if (running.size === 0) return
      for (const cancel of [...running.values()]) cancel()
      await sent()
    },
  }
}
