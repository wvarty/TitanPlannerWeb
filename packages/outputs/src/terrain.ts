/**
 * The ground under a vehicle that asks for it: TERRAIN_REQUEST answered with TERRAIN_DATA, on every link, as TP does from the
 * moment it connects (MAVLinkInterface.cs, `Terrain = new TerrainFollow(this)`). Without it ArduPilot with TERRAIN_ENABLE and
 * TERRAIN_SOURCE from the GCS has no terrain, and says "Bad or No Terrain Data". TP ExtLibs/Utilities/TerrainFollow.cs.
 */
import type { FeatureFactory } from '@tgcs/core/host/feature.ts'
import { gpsOffset } from '@tgcs/core/mission/geodesy.ts'

/** The ground's height above the sea, in meters; null where it is not known (yet). */
export type Ground = (lat: number, lng: number) => Promise<number | null>

/** TP: "12hz = (43+6) * 12 = 588 bps", so a slow radio is not filled */
export const GAP_MS = 1000 / 12

/**
 * The 4 by 4 heights of one block of a request, the grid's bit `bit` of 56 (8 east by 7 north), as TP SendGrid makes it.
 * ArduPilot AP_Terrain_mavlink: gridbit / 8 counts north, gridbit % 8 east, and a block's point i is i / 4 north, i % 4 east.
 * null when any point is not known: TP sends nothing then, and the vehicle asks again.
 */
export async function block(request: { lat: number; lon: number; grid_spacing: number }, bit: number, ground: Ground): Promise<number[] | null> {
  const spacing = request.grid_spacing, side = spacing * 4
  const corner = gpsOffset({ lat: request.lat / 1e7, lng: request.lon / 1e7 }, side * (bit % 8), side * Math.floor(bit / 8))
  const data: number[] = []
  for (let i = 0; i < 16; i++) {
    const p = gpsOffset(corner, (i % 4) * spacing, Math.floor(i / 4) * spacing)
    const alt = await ground(p.lat, p.lng)
    if (alt === null) return null
    // TP (short)alt.alt: toward zero, held to what an int16 takes
    data.push(Math.max(-32768, Math.min(32767, Math.trunc(alt))))
  }
  return data
}

export const terrainWith = (ground: Ground, wait: (ms: number) => Promise<void> = (ms) => new Promise((done) => setTimeout(done, ms))): FeatureFactory<Record<never, never>> => (ctx) => {
  let stopped = false
  ctx.onLink((link) => {
    // TP answers one request at a time: one that comes while the last is being sent is dropped, and asked for again
    let sending = false
    const off = link.onFrame(({ frame, vehicle }) => {
      if (!frame.is('TERRAIN_REQUEST') || sending || link.playback || link.readOnly) return
      const request = frame.data
      sending = true
      void (async () => {
        for (let bit = 0; bit < 56 && !stopped && link.isOpen; bit++) {
          if ((request.mask & (1n << BigInt(bit))) === 0n) continue
          const data = await block(request, bit, ground).catch(() => null)
          if (data) link.send('TERRAIN_DATA', { lat: request.lat, lon: request.lon, grid_spacing: request.grid_spacing, gridbit: bit, data }, vehicle)
          await wait(GAP_MS)
        }
      })().finally(() => { sending = false })
    })
    return off
  })
  return { handlers: {}, stop: () => { stopped = true } }
}
