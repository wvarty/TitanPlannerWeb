/**
 * Whether a vehicle's messages say where it is now. The state keeps the last position it was told, GPS_RAW_INT's without a
 * fix too, so having one there isn't enough. Until this is true the 3D map stays on the 2D map's position.
 * TP Scene/VehiclePosition.cs.
 */

/** Against the latest heartbeat: a link that drops stops those too, so the vehicle stays where it was last seen. */
export const FRESH_MS = 10_000
/** HIGH_LATENCY2 comes seconds to minutes apart. */
export const HIGH_LATENCY_FRESH_MS = 120_000
/** lat and lng as on the wire, 1e-7 degrees */
export interface PositionReport { time: number; lat: number; lng: number; fix?: number }

const UNKNOWN = 0x7fffffff
const says = (r: PositionReport | undefined, now: number, fresh: number): boolean =>
  r !== undefined && r.lat !== 0 && r.lng !== 0 && r.lat !== UNKNOWN && r.lng !== UNKNOWN && Math.abs(now - r.time) <= fresh
/**
 * `now`: when the latest heartbeat came, as a log plays in its own time. `estimate`: GLOBAL_POSITION_INT. `gps`: GPS_RAW_INT,
 * with GPS_FIX_TYPE, where 2 is a 2D fix.
 */
export const positionKnown = (now: number, estimate?: PositionReport, gps?: PositionReport, highLatency?: PositionReport): boolean =>
  says(estimate, now, FRESH_MS) || ((gps?.fix ?? 0) >= 2 && says(gps, now, FRESH_MS)) || says(highLatency, now, HIGH_LATENCY_FRESH_MS)
