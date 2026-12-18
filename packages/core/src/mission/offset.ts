/**
 * A closed polygon moved out or in, as Clipper's ClipperOffset does it with miter joins (ExtLibs/Utilities/clipper.cs
 * OffsetPoint, DoSquare, DoMiter). The raw outline is the same; Clipper then unites it with a sweep line over whole
 * numbers, and here the pieces of it with the inside on one side only are joined up, which gives the same area.
 */
import { roundAway } from './dotnet.ts'

export interface XY {
  x: number
  y: number
}
type Path = XY[]

export const signedArea = (p: readonly XY[]): number => {
  let twice = 0
  for (let i = 0; i < p.length; i++) {
    const a = p[i]!
    const b = p[(i + 1) % p.length]!
    twice += a.x * b.y - a.y * b.x
  }
  return twice / 2
}

function rawOffset(path: Path, delta: number): Path {
  const n = path.length
  const normals = path.map((a, i) => {
    const b = path[(i + 1) % n]!
    const l = Math.hypot(b.x - a.x, b.y - a.y)
    return { x: (b.y - a.y) / l, y: -(b.x - a.x) / l }
  })
  const out: Path = []
  const add = (x: number, y: number) => out.push({ x: roundAway(x), y: roundAway(y) })
  for (let j = 0; j < n; j++) {
    const p = path[j]!
    const a = normals[(j + n - 1) % n]!
    const b = normals[j]!
    let sin = a.x * b.y - b.x * a.y
    const cos = a.x * b.x + a.y * b.y
    if (Math.abs(sin * delta) < 1) {
      if (cos > 0) {
        add(p.x + a.x * delta, p.y + a.y * delta)
        continue
      }
    } else sin = Math.max(-1, Math.min(1, sin))
    if (sin * delta < 0) {
      add(p.x + a.x * delta, p.y + a.y * delta)
      out.push(p)
      add(p.x + b.x * delta, p.y + b.y * delta)
    } else if (1 + cos >= 0.5) {
      const q = delta / (1 + cos)
      add(p.x + (a.x + b.x) * q, p.y + (a.y + b.y) * q)
    } else {
      const d = Math.tan(Math.atan2(sin, cos) / 4)
      add(p.x + delta * (a.x - a.y * d), p.y + delta * (a.y + a.x * d))
      add(p.x + delta * (b.x + b.y * d), p.y + delta * (b.y - b.x * d))
    }
  }
  return out
}

const key = (p: XY) => `${p.x},${p.y}`
const clean = (path: readonly XY[]): Path => {
  const out = path.filter((p, i) => i === 0 || key(p) !== key(path[i - 1]!))
  while (out.length > 1 && key(out[0]!) === key(out.at(-1)!)) out.pop()
  return out
}

function winding(path: Path, x: number, y: number): number {
  let w = 0
  for (let i = 0; i < path.length; i++) {
    const a = path[i]!
    const b = path[(i + 1) % path.length]!
    if (a.y <= y === b.y <= y) continue
    const side = (b.x - a.x) * (y - a.y) - (x - a.x) * (b.y - a.y)
    if (a.y <= y ? side > 0 : side < 0) w += a.y <= y ? 1 : -1
  }
  return w
}

/** The outlines of where a closed path goes round more often counterclockwise, the one furthest north first. */
function unite(path: Path): Path[] {
  const n = path.length
  // where each side is met by another
  const cuts: XY[][] = path.map((p, i) => [p, path[(i + 1) % n]!])
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const [a, b] = [path[i]!, path[(i + 1) % n]!]
      const [c, d] = [path[j]!, path[(j + 1) % n]!]
      const denom = (b.x - a.x) * (d.y - c.y) - (b.y - a.y) * (d.x - c.x)
      if (denom === 0) {
        if ((b.x - a.x) * (c.y - a.y) !== (b.y - a.y) * (c.x - a.x)) continue
        for (const p of [c, d]) if ((p.x - a.x) * (p.x - b.x) + (p.y - a.y) * (p.y - b.y) < 0) cuts[i]!.push(p)
        for (const p of [a, b]) if ((p.x - c.x) * (p.x - d.x) + (p.y - c.y) * (p.y - d.y) < 0) cuts[j]!.push(p)
        continue
      }
      const r = ((c.x - a.x) * (d.y - c.y) - (c.y - a.y) * (d.x - c.x)) / denom
      const s = ((c.x - a.x) * (b.y - a.y) - (c.y - a.y) * (b.x - a.x)) / denom
      if (r < 0 || r > 1 || s < 0 || s > 1) continue
      const p = { x: roundAway(a.x + r * (b.x - a.x)), y: roundAway(a.y + r * (b.y - a.y)) }
      cuts[i]!.push(p)
      cuts[j]!.push(p)
    }
  }

  // the pieces, with the inside on their left
  const from = new Map<string, XY[]>()
  const seen = new Set<string>()
  const lines = cuts.map((points, i) => {
    const a = path[i]!
    points.sort((p, q) => (p.x - a.x) ** 2 + (p.y - a.y) ** 2 - ((q.x - a.x) ** 2 + (q.y - a.y) ** 2))
    return points.filter((p, k) => k === 0 || key(p) !== key(points[k - 1]!))
  })
  // through where they meet, which is in whole numbers and so may be a little off the sides
  const bent = clean(lines.flat())
  for (const line of lines) {
    for (let k = 1; k < line.length; k++) {
      const p = line[k - 1]!
      const q = line[k]!
      const id = key(p) < key(q) ? `${key(p)};${key(q)}` : `${key(q)};${key(p)}`
      if (seen.has(id)) continue
      seen.add(id)
      const l = Math.hypot(q.x - p.x, q.y - p.y)
      const e = 0.01
      const at = (side: number) =>
        winding(bent, (p.x + q.x) / 2 - (side * e * (q.y - p.y)) / l, (p.y + q.y) / 2 + (side * e * (q.x - p.x)) / l) > 0
      const left = at(1)
      if (left === at(-1)) continue
      const [s, t] = left ? [p, q] : [q, p]
      const list = from.get(key(s))
      if (list) list.push(t)
      else from.set(key(s), [t])
    }
  }

  const loops: Path[] = []
  for (const start of from.keys()) {
    for (let next = from.get(start)!.pop(); next; next = from.get(start)!.pop()) {
      const [x, y] = start.split(',').map(Number) as [number, number]
      let prev: XY = { x, y }
      const loop: Path = [prev]
      let at = next
      while (key(at) !== start) {
        loop.push(at)
        const ways: XY[] = from.get(key(at)) ?? []
        if (ways.length === 0) break
        // the sharpest turn left, so that parts that only touch stay apart
        const heading = Math.atan2(at.y - prev.y, at.x - prev.x)
        const turn = (p: XY) => {
          const t = Math.atan2(p.y - at.y, p.x - at.x) - heading
          return t - 2 * Math.PI * Math.ceil((t - Math.PI) / (2 * Math.PI))
        }
        let best = 0
        for (let w = 1; w < ways.length; w++) if (turn(ways[w]!) > turn(ways[best]!)) best = w
        prev = at
        at = ways.splice(best, 1)[0]!
      }
      loops.push(loop)
    }
  }
  const straight = (p: XY, i: number, all: Path) => {
    const a = all[(i + all.length - 1) % all.length]!
    const b = all[(i + 1) % all.length]!
    return (p.x - a.x) * (b.y - p.y) === (p.y - a.y) * (b.x - p.x)
  }
  const top = (p: Path) => p.reduce((m, q) => (q.y > m.y ? q : m))
  return loops.map((l) => l.filter((p, i) => !straight(p, i, l))).filter((l) => l.length >= 3 && signedArea(l) > 0)
    .sort((a, b) => top(b).y - top(a).y || top(a).x - top(b).x)
}

/**
 * The polygon with its sides moved out by `delta`, in where negative: each part's outline counterclockwise, none where
 * nothing is left. In whole numbers, so give it millimeters.
 */
export function offsetPolygon(polygon: readonly XY[], delta: number): XY[][] {
  const path = clean(polygon.map((p) => ({ x: Math.trunc(p.x), y: Math.trunc(p.y) })))
  if (path.length < 3) return []
  if (signedArea(path) < 0) path.reverse()
  const raw = Math.abs(delta) < 1e-20 ? path : clean(rawOffset(path, delta))
  return raw.length < 3 ? [] : unite(raw)
}
