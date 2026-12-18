/** The colors that terrain gets on the map. TP ExtLibs/Maps/Propagation.cs and GMapMarkerElevation.cs */

/** 0 to 1 from red over green and blue to pink, as red, green, blue. GMapMarkerElevation.Rainbow */
export function rainbow(progress: number): [number, number, number] {
  const div = Math.abs(progress % 1) * 5
  const up = Math.trunc((div % 1) * 255)
  const down = 255 - up
  switch (Math.trunc(div)) {
    case 0: return [255, up, 0]
    case 1: return [down, 255, 0]
    case 2: return [0, 255, up]
    case 3: return [0, down, 255]
    default: return [up, 0, 255]
  }
}
const OPACITY = 100
const palette = Uint8Array.from({ length: 256 * 4 }, (_, i) => {
  const entry = i >> 2
  if (entry === 0 || entry === 255) return 0
  return i % 4 === 3 ? OPACITY : rainbow(1 - entry / 256)[i % 4]!
})

/** Pixels for a grid of heights, where NaN is not known. `color` gives an entry of the palette; 0 and 255 are see-through. */
function paint(heights: Float32Array, color: (height: number) => number): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(heights.length * 4)
  for (let i = 0; i < heights.length; i++) {
    const h = heights[i]!
    if (Number.isNaN(h)) continue
    const c = color(h) * 4
    out[i * 4] = palette[c]!
    out[i * 4 + 1] = palette[c + 1]!
    out[i * 4 + 2] = palette[c + 2]!
    out[i * 4 + 3] = palette[c + 3]!
  }
  return out
}
/** Red where the vehicle would touch the ground at its altitude, through to nothing where it passes it by `clearance` or more. */
export function shadeClearance(heights: Float32Array, altitude: number, clearance: number): Uint8ClampedArray<ArrayBuffer> {
  return paint(heights, (h) => {
    const share = clearance > 0 ? Math.min(1, Math.max(0, (altitude - h) / clearance)) : altitude > h ? 1 : 0
    return Math.trunc((1 - share) * 254)
  })
}
/** Pink at the lowest, red at the highest. With a band, what is outside of it isn't colored. */
export function shadeHeight(heights: Float32Array, low: number, high: number, band: boolean): Uint8ClampedArray<ArrayBuffer> {
  return paint(heights, (h) => {
    const share = high > low ? (h - low) / (high - low) : 0.5
    if (band) return share < 0 || share > 1 ? 0 : 1 + Math.trunc(share * 253)
    return 1 + Math.trunc(Math.min(1, Math.max(0, share)) * 253)
  })
}
export function heightRange(heights: Float32Array): { low: number; high: number } | undefined {
  let low = Infinity
  let high = -Infinity
  for (const h of heights) {
    if (h < low) low = h
    if (h > high) high = h
  }
  return low <= high ? { low, high } : undefined
}
