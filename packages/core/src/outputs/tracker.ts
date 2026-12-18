/** Turns an antenna to the vehicle with a servo controller. TP ExtLibs/Antenna/{Maestro,ArduTracker,DegreeTracker}.cs. */
export type TrackerType = 'maestro' | 'ardutracker' | 'degree'
export interface TrackerAxis {
  /** degrees from one end to the other, and microseconds */
  range: number
  pulses: number
  center: number
  /** degrees */
  trim: number
  reverse: boolean
  /** Maestro's own units */
  speed: number
  acceleration: number
}
export interface TrackerConfig { type: TrackerType; pan: TrackerAxis; tilt: TrackerAxis }

const clamp = (v: number, a: number, b: number) => Math.min(Math.max(v, a), b)
export const wrap180 = (a: number): number => {
  const w = ((a % 360) + 360) % 360
  return w > 180 ? w - 360 : w
}

const command = (cmd: number, channel: number, v: number) => [cmd, channel, v & 0x7f, (v >> 7) & 0x7f]
/** Pololu's compact protocol: speed and acceleration of the pan servo (0) and the tilt servo (1). Nothing for the others. */
export const trackerSetup = ({ type, pan, tilt }: TrackerConfig): Uint8Array => Uint8Array.from(type !== 'maestro' ? [] : [
  ...command(0x87, 0, pan.speed), ...command(0x87, 1, tilt.speed), ...command(0x89, 0, pan.acceleration), ...command(0x89, 1, tilt.acceleration),
])

/** The pulse for an angle from the trim, within the servo's. ArduTracker takes whole degrees. */
function pulse(a: TrackerAxis, angle: number, whole: boolean): number {
  const at = whole ? Math.trunc(clamp(angle, -a.range / 2, a.range / 2)) : angle
  return Math.trunc(clamp(a.center + (a.pulses / a.range) * at * (a.reverse ? -1 : 1), a.center - a.pulses / 2, a.center + a.pulses / 2))
}
/** The bytes that point it; `pan` and `tilt` are the pulses (µs), or for DegreeTracker the tenths of a degree, that go out. */
export function pointAt(c: TrackerConfig, azimuth: number, elevation: number): { bytes: Uint8Array; pan: number; tilt: number } {
  const text = (pan: number, tilt: number) => {
    const four = (v: number) => `${v < 0 ? '-' : ''}${String(Math.abs(v)).padStart(4, '0')}`
    return { bytes: new TextEncoder().encode(`!!!PAN:${four(pan)},TLT:${four(tilt)}\n`), pan, tilt }
  }
  if (c.type === 'degree') return text(Math.trunc(azimuth * 10), Math.trunc(elevation * 10))
  let turn = wrap180(azimuth - c.pan.trim), up = elevation
  if (c.type === 'ardutracker') return text(pulse(c.pan, turn, true), pulse(c.tilt, up - c.tilt.trim, true))
  // with a tilt that goes over the top, what is behind is reached that way
  if (c.tilt.range > 120 && Math.abs(turn) > 90) {
    turn = wrap180(turn + 180)
    up = 180 - elevation
  }
  const pan = pulse(c.pan, turn, false), tilt = pulse(c.tilt, up - c.tilt.trim, false)
  // in quarters of a microsecond
  return { bytes: Uint8Array.from([...command(0x84, 1, tilt * 4), ...command(0x84, 0, pan * 4)]), pan, tilt }
}
