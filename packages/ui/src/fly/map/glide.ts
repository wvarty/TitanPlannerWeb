interface Place { lat: number; lng: number }
interface Motion extends Place { /** m/s */ groundspeed: number; /** degrees */ groundcourse: number }
export interface Glide { fix: Place | undefined; /** when the fix came */ since: number; last: number }

const rad = Math.PI / 180
/**
 * How far the view moves this frame, in pixels, to keep up with the vehicle. TP FlightData.cs AutoPanTick: the last fix
 * is carried along at its speed for up to a second, the gap closes with a quarter-second time constant, and the view
 * doesn't back up along the course for the small steps new fixes make. A vehicle more than a screen away is jumped to.
 */
export function follow(s: Glide, v: Motion, now: number, view: { width: number; height: number }, project: (p: Place) => { x: number; y: number }, /** the map's, in degrees */ bearing = 0): { x: number; y: number } | { jump: Place } {
  const dt = s.last ? (now - s.last) / 1000 : 0
  s.last = now
  if (!s.fix || s.fix.lat !== v.lat || s.fix.lng !== v.lng) {
    s.fix = { lat: v.lat, lng: v.lng }
    s.since = now
  }
  const travelled = v.groundspeed * Math.min(1, (now - s.since) / 1000)
  const course = v.groundcourse * rad
  const to = {
    lat: v.lat + (travelled * Math.cos(course)) / 111320,
    lng: v.lng + (travelled * Math.sin(course)) / (111320 * Math.max(0.01, Math.cos(v.lat * rad))),
  }
  const at = project(to)
  const dx = at.x - view.width / 2, dy = at.y - view.height / 2
  if (Math.abs(dx) > view.width || Math.abs(dy) > view.height) return { jump: to }
  const share = 1 - Math.exp(-Math.min(dt, 0.1) / 0.25)
  let x = dx * share, y = dy * share
  if (v.groundspeed > 0.5) {
    const ax = Math.sin(course - bearing * rad), ay = -Math.cos(course - bearing * rad)
    const behind = -(dx * ax + dy * ay)
    const jitter = Math.max(15, (Math.min(view.width, view.height) / 2) * 0.1)
    const along = x * ax + y * ay
    if (along < 0 && behind < jitter) {
      x -= along * ax
      y -= along * ay
    }
  }
  return { x, y }
}
