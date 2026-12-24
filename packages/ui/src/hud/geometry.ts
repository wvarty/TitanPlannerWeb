/** The signed difference from b to a in degrees, -180 to 180. */
export function angleDiff(a: number, b: number): number {
  const d = (a - b) % 360
  return d > 180 ? d - 360 : d < -180 ? d + 360 : d
}

/** the steps the grid on the ground fades in by under the horizon */
export const GRID_STEPS = 24
const deg = (r: number) => (r * 180) / Math.PI
/**
 * The grid on the ground under the vehicle, in the pitch ladder's projection, so it slides by as the vehicle flies: its
 * lines before the roll, y down from the center. TP HudPainter.cs DrawGroundGrid. Its spacing doubles with height;
 * every other line, about to go, is fainter (`odd`, 0 to 1), so that none pops. `path` is asked for the path of each
 * step of the fade: the even lines' 0 to GRID_STEPS, then the odd ones'.
 */
export function groundGrid(g: { H: number; ppd: number }, d: { pitch: number; heading: number; north: number; east: number; height: number }, path: (step: number) => Pick<Path2D, 'moveTo' | 'lineTo'>): { odd: number } {
  if (!(Math.abs(d.north) <= 1e9 && Math.abs(d.east) <= 1e9)) return { odd: 0 }
  const height = Math.max(3, Math.min(50_000, d.height || 0))
  const level = Math.log2(height * 0.8)
  const spacing = 2 ** Math.floor(level)
  const reach = 14 * height, count = Math.ceil(reach / spacing), samples = 40
  // the lines fade in over the first 0.4 of the HUD's height under the horizon
  const fadeDepth = 0.4 * g.H
  for (const northSouth of [true, false]) {
    const position = northSouth ? d.east : d.north
    const first = Math.floor(position / spacing)
    for (let k = -count; k <= count; k++) {
      const offset = (first + k) * spacing - position
      if (Math.abs(offset) > reach) continue
      const set = (first + k) % 2 === 0 ? 0 : GRID_STEPS + 1
      let on = -1
      let last: { x: number; y: number; depth: number } | undefined
      for (let i = 0; i <= samples; i++) {
        // denser near the vehicle, where the lines sweep fastest
        const t = (2 * i) / samples - 1
        const along = reach * t * Math.abs(t)
        const north = northSouth ? along : offset, east = northSouth ? offset : along
        const relative = angleDiff(deg(Math.atan2(east, north)), d.heading)
        if (Math.abs(relative) >= 100) {
          last = undefined
          on = -1
          continue
        }
        const depth = deg(Math.atan2(height, Math.hypot(north, east))) * g.ppd
        const x = relative * g.ppd, y = d.pitch * g.ppd + depth
        if (last) {
          const step = set + Math.min(GRID_STEPS, Math.floor(((last.depth + depth) / 2 / fadeDepth) * GRID_STEPS))
          const p = path(step)
          if (step !== on) p.moveTo(last.x, last.y)
          p.lineTo(x, y)
          on = step
        }
        last = { x, y, depth }
      }
    }
  }
  return { odd: 1 - (level - Math.floor(level)) }
}
