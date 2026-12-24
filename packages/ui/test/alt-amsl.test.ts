import { beforeEach, describe, expect, it, vi } from 'vitest'

type Fields = Record<string, number>
const world = vi.hoisted(() => ({ on: false, states: {} as Record<string, Record<string, number>>, sent: [] as [string, number][], look: [] as (() => void)[] }))
vi.mock('../src/stores/index.ts', () => ({
  link: {}, readSetting: () => world.on, readField: (name: string, vehicle: string) => world.states[vehicle]?.[name],
  useVehicles: { getState: () => ({ selected: 'a', vehicles: Object.fromEntries(Object.keys(world.states).map((k) => [k, {}])) }) },
}))
vi.mock('../src/stores/settings.ts', () => ({ onSettings: (cb: () => void) => world.look.push(cb) }))
vi.mock('../src/stores/vehicles.ts', () => ({ onFields: (cb: () => void) => world.look.push(cb) }))
vi.mock('../src/fly/actions/host.ts', () => ({ setAltOffset: (vehicle: string, offset: number) => { world.sent.push([vehicle, offset]); return Promise.resolve() } }))
const { followAltAmsl } = await import('../src/fly/actions/alt-amsl.ts')

const look = () => world.look[0]!()
const at = (HomeAlt: number, altoffsethome = 0): Fields => ({ HomeAlt, altoffsethome })
beforeEach(() => {
  world.look = []
  world.sent = []
  world.states = { a: at(600), b: at(20) }
  world.on = false
  followAltAmsl()
})

describe('Alt AMSL with several vehicles', () => {
  it('takes in every vehicle, each by its own home, and asks once', () => {
    look()
    expect(world.sent).toEqual([])
    world.on = true
    look()
    look()
    expect(world.sent).toEqual([['a', -600], ['b', -20]])
  })
  it('puts every one back when it is turned off, not only the selected one', () => {
    world.states = { a: at(600, -600), b: at(20, -20) }
    look()
    expect(world.sent).toEqual([['a', 0], ['b', 0]])
  })
  it('follows a home that moves, and waits for one that is not known', () => {
    world.on = true
    world.states = { a: at(600, -600), b: at(0) }
    look()
    expect(world.sent).toEqual([])
    world.states = { a: at(610, -600), b: at(35) }
    look()
    expect(world.sent).toEqual([['a', -610], ['b', -35]])
  })
})
