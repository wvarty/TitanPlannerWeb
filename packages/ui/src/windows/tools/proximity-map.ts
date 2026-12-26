/** What the distance sensors see around the vehicle. TP ExtLibs/ArduPilot/Proximity.cs. Centimeters, degrees clockwise from the nose. */
import { MAV_FRAME } from '@tgcs/core/mavlink/generated/enums.ts'

export interface Arc { sensor: string; angle: number; width: number; distance: number; until: number; kind: 'sensor' | 'map' }

export class ProximityMap {
  #arcs: Arc[] = []
  /** Those not out of date, at a time in ms. */
  arcs(now: number): readonly Arc[] { return (this.#arcs = this.#arcs.filter((a) => a.until >= now)) }
  clear(): void { this.#arcs = [] }

  #put(arc: Arc): void {
    this.#arcs = [...this.#arcs.filter((a) => a.sensor !== arc.sensor || a.kind !== arc.kind || a.angle !== arc.angle), arc]
  }
  /** DISTANCE_SENSOR: one of eight directions; what looks up or down is not around it. */
  distanceSensor(d: Record<string, unknown>, now: number): void {
    const n = (k: string) => Number(d[k])
    const orientation = n('orientation'), distance = n('current_distance')
    if (!(orientation <= 7) || distance >= n('max_distance') || distance <= n('min_distance')) return
    this.#put({ kind: 'sensor', sensor: String(d['id']), angle: orientation * 45, width: 45, distance, until: now + 3000 })
  }
  /** OBSTACLE_DISTANCE: up to 72 directions. A full set replaces that sensor's last. */
  obstacleDistance(d: Record<string, unknown>, yaw: number, now: number): void {
    const n = (k: string) => Number(d[k] ?? 0)
    // MAVLink: the float is used when it is not 0
    const width = n('increment_f') || n('increment')
    const sensor = String(d['sensor_type'])
    // in an earth frame the angles are from north
    const start = n('angle_offset') - (n('frame') === MAV_FRAME.GLOBAL || n('frame') === MAV_FRAME.LOCAL_NED ? yaw : 0)
    if (width === 0) return
    this.#arcs = this.#arcs.filter((a) => a.kind !== 'map' || a.sensor !== sensor)
    const distances = Array.from((d['distances'] ?? []) as ArrayLike<number>)
    for (const [i, distance] of distances.entries()) {
      if (distance === 65535 || distance > n('max_distance') || distance < n('min_distance')) continue
      this.#arcs.push({ kind: 'map', sensor, angle: (((start + width * i) % 360) + 360) % 360, width: Math.abs(width), distance, until: now + 1000 })
    }
  }
}
/** An SVG arc around 0,0 with north up. */
export function arcPath(radius: number, angle: number, width: number): string {
  const at = (deg: number) => `${(radius * Math.sin((deg * Math.PI) / 180)).toFixed(1)} ${(-radius * Math.cos((deg * Math.PI) / 180)).toFixed(1)}`
  return `M${at(angle - width / 2)}A${radius.toFixed(1)} ${radius.toFixed(1)} 0 ${width > 180 ? 1 : 0} 1 ${at(angle + width / 2)}`
}
