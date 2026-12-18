/** A uAvionix transponder behind the autopilot. TP FlightData.cs (the Transponder tab) and MAVLinkInterface.uAvionixADSBControl. */
import type { flyExtrasMethods } from '../api/fly-extras.ts'
import { doCommand } from '../link/commands.ts'
import { LinkError, type Vehicle } from '../link/index.ts'
import { MAV_CMD, UAVIONIX_ADSB_OUT_CONTROL_STATE as STATE } from '../mavlink/generated/enums.ts'
import type { FeatureFactory } from './feature.ts'

const STATUS_ID = 10008
const WAIT = 3000
/** the status comes each second; TP looks every 5 s whether one has */
const LOST = 5000
/** int.MaxValue: there is no altitude to give, so it uses its own */
const NO_ALTITUDE = 2147483647
type Methods = Pick<typeof flyExtrasMethods, 'transponder.connect' | 'transponder.control'>

export const transponder: FeatureFactory<Methods> = (ctx) => {
  const seen = new Map<Vehicle, number>()
  /** TP !transponderNeverConnected: asked for the status at 1 Hz since it last came */
  const subscribed = new Set<Vehicle>()
  ctx.onLink((link) => {
    const off = link.onFrame(({ frame, vehicle }) => {
      if (!frame.is('UAVIONIX_ADSB_OUT_STATUS')) return
      seen.set(vehicle, Date.now())
      // TP FlightData updateTransponder: the selected vehicle's transponder, once heard and not unavailable, is asked for its status each second
      if ((frame.data.fault & 8) === 0 && !subscribed.has(vehicle) && ctx.selected()?.[1] === vehicle && !link.playback && !link.readOnly) {
        subscribed.add(vehicle)
        void doCommand(link, vehicle, MAV_CMD.SET_MESSAGE_INTERVAL, [STATUS_ID, 1_000_000]).catch(() => undefined)
      }
    })
    return () => {
      off()
      for (const v of seen.keys()) if (v.link === link) seen.delete(v)
      for (const v of subscribed) if (v.link === link) subscribed.delete(v)
    }
  })
  const timer = setInterval(() => {
    for (const [v, at] of seen) {
      if (Date.now() - at < LOST) continue
      v.state.xpdr_status_pending = false
      seen.delete(v)
      subscribed.delete(v)
    }
  }, 500)
  return {
    handlers: {
      'transponder.connect': async ({ vehicle }, call) => {
        const [link, v] = ctx.at(vehicle)
        let came: () => void = () => {}
        const first = new Promise<void>((r) => { came = r })
        const off = link.subscribe('UAVIONIX_ADSB_OUT_STATUS', v, () => came())
        try {
          const answer = await doCommand(link, v, MAV_CMD.SET_MESSAGE_INTERVAL, [STATUS_ID, 1_000_000], { signal: call.signal })
          if (answer.outcome === 'timeout') return { answer, seen: false }
          const arrived = await Promise.race([first.then(() => true), new Promise<boolean>((r) => setTimeout(() => r(false), WAIT))])
          return { answer, seen: arrived }
        } finally {
          off()
        }
      },
      'transponder.control': (c) => {
        const [link, v] = ctx.at(c.vehicle)
        if (!link.isOpen || link.playback) throw new LinkError('Not connected')
        if (link.readOnly) throw new LinkError('This link is read only')
        const state = (c.ident ? STATE.IDENT_BUTTON_ACTIVE : 0) | (c.modeA ? STATE.MODE_A_ENABLED : 0) | (c.modeC ? STATE.MODE_C_ENABLED : 0) | (c.modeS ? STATE.MODE_S_ENABLED : 0) | (c.es1090 ? STATE._1090ES_TX_ENABLED : 0)
        link.send('UAVIONIX_ADSB_OUT_CONTROL', { state, baroAltMSL: NO_ALTITUDE, squawk: c.squawk, emergencyStatus: 0, flight_id: c.flightId, x_bit: 0 }, v)
      },
    },
    stop: () => clearInterval(timer),
  }
}
