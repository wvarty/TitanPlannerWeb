/** A plane with terrain from the ground station has it once the link host answers its TERRAIN_REQUESTs. TP TerrainFollow.cs. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { terrainWith } from '@tgcs/outputs/terrain.ts'
import { sitlMissing } from '../../../packages/transports/test/sitl.ts'
import { Bench } from './bench.ts'

const missing = await sitlMissing('plane')
/** the simulator's home field, Canberra's CMAC, is 584 m up */
const GROUND = 584

describe.skipIf(missing)(missing ? `SKIPPED, ${missing}` : 'a plane asks for the ground', () => {
  const b = new Bench()
  let asked = 0
  beforeAll(() => {
    b.extra = { terrain: terrainWith((lat, lng) => { asked++; return Promise.resolve(lat && lng ? GROUND : null) }) }
    // TERRAIN_SOURCE 0: from the ground station, which is the default in the versions TP knows
    return b.start({ vehicle: 'plane', speedup: 1, params: { TERRAIN_ENABLE: 1 } })
  }, 180_000)
  afterAll(() => b.stop())

  it('is answered, its blocks load, and its terrain is healthy', async () => {
    await b.until('the vehicle has loaded terrain blocks', () => Number(b.state['ter_load'] ?? 0) > 0, 90_000)
    expect(asked).toBeGreaterThan(0)
    await b.until('none is pending', () => Number(b.state['ter_pend'] ?? 1) === 0, 90_000)
    // SYS_STATUS's terrain bit, which TP's "Bad or No Terrain Data" is made from
    await b.until('the terrain is healthy', () => {
      const h = b.state['sensors_health'] as { terrain?: boolean } | undefined
      return h?.terrain === true
    }, 60_000)
    expect(Math.abs(Number(b.state['ter_alt']) - GROUND)).toBeLessThan(2)
  }, 240_000)
})
