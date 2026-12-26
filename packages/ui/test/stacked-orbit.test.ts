import { expect, test } from 'vitest'
import { planStackedOrbit } from '@tgcs/core/mission/stacked-orbit.ts'
import { confirmText, orbitRadius, retryBlocked, sendStack, type Orbiter, type Plane } from '../src/fly/stacked-orbit/orbit.ts'

const plane = (n: number, amsl: number): Plane => ({ key: `v${n}`, name: String(n), sysid: n, amsl, homeAmsl: 0 })
const center = { lat: -35, lng: 149 }
const meters = (m: number) => `${m} m`
// 1 is to climb, 2 and 3 to descend
const stack = planStackedOrbit([plane(1, 90), plane(2, 150), plane(3, 400)], 3, 100, 30, 0, meters)

function fake(o: { modes?: Record<string, string>; blocked?: Record<string, string>; refuse?: string[]; stuck?: string[]; noGuided?: string[] } = {}) {
  const log: string[] = []
  const modes: Record<string, string> = { v1: 'Auto', v2: 'Guided', v3: 'Loiter', ...o.modes }
  const io: Orbiter = {
    blocked: (k) => o.blocked?.[k], mode: (k) => modes[k]!,
    setMode: (k) => {
      log.push(`mode ${k}`)
      if (o.noGuided?.includes(k)) return Promise.resolve('rejected')
      if (!o.stuck?.includes(k)) modes[k] = 'Guided'
      return Promise.resolve(undefined)
    },
    guided: (k, to) => {
      log.push(`${k} ${to.alt} ${to.frame}`)
      return o.refuse?.includes(k) ? Promise.reject(new Error('Rejected (denied)')) : Promise.resolve()
    },
    wait: () => Promise.resolve(),
  }
  return { io, log }
}
const run = async (io: Orbiter, done = new Set<string>(), cancelled = () => false) => {
  const status: Record<string, string> = {}
  await sendStack(io, stack, center, done, (k, text, ok) => {
    status[k] = text
    if (ok) done.add(k)
  }, cancelled)
  return { status, done }
}

test('each is put into Guided if it isn’t, then given its slot, the climbing ones first', async () => {
  const { io, log } = fake()
  const { status, done } = await run(io)
  expect(stack.slots.map((s) => s.target)).toEqual([100, 130, 160])
  expect(log).toEqual(['mode v1', 'v1 100 3', 'v2 130 3', 'mode v3', 'v3 160 3'])
  expect(status).toEqual({ v1: 'Accepted', v2: 'Accepted', v3: 'Accepted' })
  expect(done.size).toBe(3)
})
test('the first that doesn’t take its slot stops the rest, and nothing is sent again', async () => {
  const refused = fake({ refuse: ['v2'] })
  expect((await run(refused.io)).status).toEqual({ v1: 'Accepted', v2: 'Rejected (denied)', v3: 'Not sent' })
  expect(refused.log.filter((l) => l.startsWith('v2'))).toHaveLength(1)
  expect((await run(fake({ refuse: ['v1'] }).io)).status).toMatchObject({ v1: 'Rejected (denied), holding in GUIDED', v2: 'Not sent' })
  expect((await run(fake({ noGuided: ['v1'] }).io)).status).toMatchObject({ v1: 'GUIDED rejected', v2: 'Not sent' })
  const stuck = fake({ stuck: ['v1'] })
  expect((await run(stuck.io)).status).toMatchObject({ v1: 'GUIDED not confirmed' })
  expect(stuck.log).toEqual(['mode v1'])
  const disarmed = fake({ blocked: { v1: 'Disarmed' } })
  expect((await run(disarmed.io)).status).toEqual({ v1: 'Disarmed', v2: 'Not sent', v3: 'Not sent' })
  expect(disarmed.log).toEqual([])
})
test('a retry goes to those without a slot, unless one would pass a level that is held', async () => {
  const { io, log } = fake()
  await run(io, new Set(['v1', 'v2']))
  expect(log).toEqual(['mode v3', 'v3 160 3'])
  const at = (heights: Record<string, number>) => (k: string) => heights[k]!
  expect(retryBlocked(stack, at({ v1: 100, v2: 130, v3: 400 }), new Set(['v1', 'v2']), meters)).toEqual([])
  expect(retryBlocked(stack, at({ v1: 100, v2: 130, v3: 50 }), new Set(['v1', 'v2']), meters)).toHaveLength(2)
})
test('cancelled, it stops after the aircraft it is at', async () => {
  const { io, log } = fake()
  expect((await run(io, new Set(), () => log.length >= 2)).status).toEqual({ v1: 'Accepted', v2: 'Not sent', v3: 'Not sent' })
})
test('the question names every aircraft, and the widest circle is drawn', () => {
  const text = confirmText(stack, center, () => '5 m', meters)
  expect(text).toContain('Send 3 aircraft to orbit -35.000000, 149.000000?')
  expect(text).toContain('Aircraft 3: 160 m (now 5 m)')
  expect(orbitRadius((n) => (n === 'WP_LOITER_RAD' ? -80 : undefined))).toBe(80)
  expect(orbitRadius(() => 0)).toBeUndefined()
})
