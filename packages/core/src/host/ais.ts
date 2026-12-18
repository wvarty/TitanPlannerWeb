/** Ships from AIS_VESSEL on any link, by MMSI, kept 5 minutes after the last. TP ExtLibs/ArduPilot/AIS.cs. */
import type { aisMethods, AisVessel } from '../api/ais.ts'
import type { MavMessages } from '../mavlink/generated/messages.ts'
import type { FeatureFactory } from './feature.ts'

/** TP AIS.Age */
export const AGE = 5 * 60_000

export const vesselOf = (m: MavMessages['AIS_VESSEL']): AisVessel => ({
  mmsi: m.MMSI, lat: m.lat / 1e7, lng: m.lon / 1e7, heading: m.heading / 100, velocity: m.velocity, turnRate: m.turn_rate,
})

export const ais: FeatureFactory<typeof aisMethods> = (ctx) => {
  const heard = new Map<number, { at: number; vessel: AisVessel }>()
  const vessels = (): AisVessel[] => {
    const now = Date.now()
    return [...heard.values()].filter((h) => h.at + AGE > now).map((h) => h.vessel)
  }
  ctx.onLink((link) => link.onFrame(({ frame }) => {
    if (frame.is('AIS_VESSEL')) heard.set(frame.data.MMSI, { at: Date.now(), vessel: vesselOf(frame.data) })
  }))
  let told = 0
  const timer = setInterval(() => {
    const now = Date.now()
    for (const [mmsi, h] of heard) if (h.at + AGE <= now) heard.delete(mmsi)
    const list = vessels()
    if (list.length || told) ctx.emit('ais', list)
    told = list.length
  }, 1000)
  return { handlers: { 'ais.vessels': () => vessels() }, stop: () => clearInterval(timer) }
}
