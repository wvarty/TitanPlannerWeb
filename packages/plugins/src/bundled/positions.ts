import type { LatLng, Plugin } from '../api.ts'

type Data = Record<string, number>
const e7 = (lat: string, lng: string) => (d: Data): LatLng => ({ lat: d[lat]! / 1e7, lng: d[lng]! / 1e7 })
/** The messages with a position, TP's names for them, and where it is in each. SIM_STATE has degrees in floats, and whole 1e-7 degrees in its extension. */
export const sources: Readonly<Record<string, { label: string; color: string; at(d: Data): LatLng }>> = {
  GPS_RAW_INT: { label: 'GPS1', color: '#37C871', at: e7('lat', 'lon') },
  GPS2_RAW: { label: 'GPS2', color: '#8BD450', at: e7('lat', 'lon') },
  AHRS2: { label: 'AHRS2', color: '#4FC3F7', at: e7('lat', 'lng') },
  AHRS3: { label: 'AHRS3', color: '#7C9CFF', at: e7('lat', 'lng') },
  GLOBAL_POSITION_INT: { label: 'Global Position', color: '#FFFFFF', at: e7('lat', 'lon') },
  HIGH_LATENCY: { label: 'HighLatency', color: '#FFB74D', at: e7('latitude', 'longitude') },
  HIGH_LATENCY2: { label: 'HighLatency2', color: '#FF8A65', at: e7('latitude', 'longitude') },
  SIMSTATE: { label: 'SimState', color: '#F06292', at: e7('lat', 'lng') },
  SIM_STATE: { label: 'Sim State', color: '#BA68C8', at: (d) => (d['lat_int'] ? e7('lat_int', 'lon_int')(d) : { lat: d['lat']!, lng: d['lon']! }) },
}
/** one not heard of for this long is gone */
const OLD = 10_000
/** TP Plugins/example20-multiplepositions.cs */
export const manifest = { name: 'Multiple positions', version: '0.1', author: 'Michael Oborne', permissions: ['vehicle.read' as const], settings: [] }
let update: () => void = () => undefined
export const plugin: Plugin = {
  loopRateHz: 2,
  loop: () => { update() },
  loaded(host) {
    const seen = new Map<string, { at: LatLng; label: string; color: string; time: number }>()
    let off: (() => void) | undefined
    const toggle = () => {
      if (off) {
        off()
        off = undefined
        seen.clear()
        host.map.setMarkers('positions', [])
      } else off = host.mavlink.subscribe(Object.keys(sources), ({ name, data, vehicle }) => {
        const s = sources[name]!
        const at = s.at(data as Data)
        if (at.lat === 0 && at.lng === 0) return
        seen.set(`${vehicle.key} ${name}`, { at, label: host.vehicles.length > 1 ? `${vehicle.sysid} ${s.label}` : s.label, color: s.color, time: Date.now() })
      })
      menu()
    }
    const menu = () => host.ui.addMapMenu({ label: 'Setup other positions', checked: off !== undefined, onSelect: toggle })
    update = () => {
      if (!off) return
      for (const [k, m] of seen) if (Date.now() - m.time > OLD) seen.delete(k)
      host.map.setMarkers('positions', [...seen].map(([id, { at, label, color }]) => ({ id, at, label, color })))
    }
    menu()
  },
}
