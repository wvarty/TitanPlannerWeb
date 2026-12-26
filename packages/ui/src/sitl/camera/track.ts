/**
 * Where a vehicle was, played back a moment late: there is then always a later sample to move towards, and the picture
 * glides though the samples come in bursts. The maintainer's ardupilot-sitl, sitl_video.py Track.
 */
import type { CameraPose } from '@tgcs/core/api/services-camera.ts'

export type Pose = Omit<CameraPose, 'step' | 'at'>
const KEPT = 320
/** without news for so long it isn't known where it is, ms */
const SILENT = 5000
const LATE = 80
const TURN = 2 * Math.PI

export class Track {
  #poses: CameraPose[] = []

  add(poses: readonly CameraPose[]): void {
    for (const p of poses) {
      const last = this.#poses.at(-1)
      if (last && (p.step <= last.step || p.at - last.at > SILENT)) this.#poses = []
      this.#poses.push(p)
    }
    if (this.#poses.length > KEPT) this.#poses.splice(0, this.#poses.length - KEPT)
  }

  /** `now`: ms since 1970. Undefined while it isn't known. */
  sample(now: number): Pose | undefined {
    const list = this.#poses, last = list.at(-1)
    if (!last || list.length < 2 || now - last.at > SILENT) return undefined
    // the simulator's steps against our clock: a straight line through the last seconds, whose slope is the time of a step
    let step = 0, at = 0
    for (const p of list) {
      step += (p.step - last.step) / list.length
      at += (p.at - last.at) / list.length
    }
    let across = 0, along = 0
    for (const p of list) {
      const d = p.step - last.step - step
      across += d * d
      along += d * (p.at - last.at - at)
    }
    const rate = Math.max(along / across, 1e-4)
    const wanted = last.step + step + (now - Math.max(LATE, 1.5 * rate * (last.step - list.at(-2)!.step)) - last.at - at) / rate
    let k = list.length - 1
    while (k > 1 && list[k - 1]!.step > wanted) k--
    const a = list[k - 1]!, b = list[k]!, f = Math.min(Math.max((wanted - a.step) / (b.step - a.step), 0), 1)
    const mix = (x: number, y: number) => x + (y - x) * f
    // the short way round
    const turn = (x: number, y: number) => x + ((((y - x + Math.PI) % TURN) + TURN) % TURN - Math.PI) * f
    return {
      lat: mix(a.lat, b.lat), lng: mix(a.lng, b.lng), height: mix(a.height, b.height),
      roll: turn(a.roll, b.roll), pitch: turn(a.pitch, b.pitch), yaw: turn(a.yaw, b.yaw),
    }
  }
}
