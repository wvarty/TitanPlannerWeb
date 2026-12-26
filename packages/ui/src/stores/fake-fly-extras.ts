// The transponder, warnings and the end of a flight of the vehicles in fake.ts.
import { flyExtrasMethods, type FlightEnded, type FlyExtrasEvents } from '@tgcs/core/api/fly-extras.ts'
import type { FastState, VehicleInfo } from '@tgcs/core/api/link.ts'
import type { Handlers } from '@tgcs/core/rpc/index.ts'
import { displayUnits, SI_UNITS } from '@tgcs/core/util/units.ts'
import { parseWarnings, WarningEngine } from '@tgcs/core/warnings/warnings.ts'

type Emit = <K extends keyof FlyExtrasEvents>(event: K, data: FlyExtrasEvents[K]) => void
export function flyExtras(emit: Emit) {
  const transponders = new Map<string, Record<string, unknown>>()
  const engine = new WarningEngine()
  let units = SI_UNITS, shown: FlyExtrasEvents['warningColors'] = { colors: {} }
  return {
    state: (key: string): Record<string, unknown> => transponders.get(key) ?? {},
    /** as the link host does it, of the first vehicle */
    warn(key: string, state: Record<string, unknown>): void {
      const next = { key, colors: engine.check((n) => state[n], units, Date.now()).colors }
      if (JSON.stringify(next) !== JSON.stringify(shown)) emit('warningColors', next)
      shown = next
    },
    /** with ?flown=1, as disarming after no real flight shows nothing */
    ended(info: VehicleInfo, fast: FastState): void {
      if (!new URLSearchParams(location.search).has('flown')) return
      const plane = info.firmware === 'ArduPlane', end = Date.now(), start = end - 1_450_000
      const path = Array.from({ length: 120 }, (_, i) => ({ lat: fast.lat + 0.004 * Math.sin(i / 19), lng: fast.lng + 0.005 * Math.cos(i / 19) * (1 + 0.1 * Math.sin(i / 7)) }))
      const modes: FlightEnded['modes'] = [['Manual', 62], ['FBWA', 130], ['Auto', 888], ['RTL', 192]].map(([mode, seconds]) => ({ mode: mode as string, seconds: seconds as number }))
      emit('flightEnded', {
        vehicle: info.key, sysid: info.sysid, kind: plane ? 'Plane' : 'Copter', version: info.versionString, several: false, start, end, reason: 'disarmed', worthShowing: true,
        summary: {
          armed_time_s: 1450, time_in_air_s: 1272, distance_m: 31400, max_distance_from_home_m: 4200, max_altitude_m: 142, max_ground_speed_mps: 31, avg_ground_speed_mps: 24.7,
          battery_used_mah: 4460, battery_used_pct: 86, energy_used_wh: 98.4, battery_start_v: 25.1, battery_end_v: 21.4, battery_min_v: 20.9, battery_end_pct: 14, mah_per_km: 142, mission_complete: true,
        },
        modes, alerts: [{ name: 'airspeed_sensor', time: start + 60_000 }, { name: 'battery', time: end - 300_000 }], path,
      })
    },
    handlers: {
      'warnings.configure': ({ xml, ...u }) => {
        units = displayUnits(u)
        engine.list = xml.trim() ? parseWarnings(xml) : []
      },
      'warnings.colors': () => shown,
      'transponder.connect': async ({ vehicle }) => {
        await new Promise((r) => setTimeout(r, 300))
        transponders.set(vehicle, {
          xpdr_status_pending: true, xpdr_status_unavail: false, xpdr_mode_A_enabled: true, xpdr_mode_C_enabled: true, xpdr_mode_S_enabled: true, xpdr_es1090_tx_enabled: true, xpdr_mode_A_squawk_code: 1200,
          xpdr_nic: 8, xpdr_nacp: 10, xpdr_board_temperature: 41, xpdr_flight_id: 'TITAN1', xpdr_ident_active: false, xpdr_airborne_status: false,
          xpdr_maint_req: false, xpdr_adsb_tx_sys_fail: false, xpdr_gps_unavail: false, xpdr_gps_no_fix: false,
        })
        return { answer: { outcome: 'accepted', text: 'Accepted' } as never, seen: true }
      },
      'transponder.control': ({ vehicle, ...c }) => void setTimeout(() => transponders.set(vehicle, {
        ...transponders.get(vehicle), xpdr_mode_A_enabled: c.modeA, xpdr_mode_C_enabled: c.modeC, xpdr_mode_S_enabled: c.modeS, xpdr_es1090_tx_enabled: c.es1090, xpdr_mode_A_squawk_code: c.squawk, xpdr_flight_id: c.flightId, xpdr_ident_active: c.ident,
      }), 400),
    } satisfies Handlers<typeof flyExtrasMethods>,
  }
}
