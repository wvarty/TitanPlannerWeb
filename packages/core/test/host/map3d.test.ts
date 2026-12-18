import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { HostContext } from '../../src/host/feature.ts'
import { map3d, sceneVehicle } from '../../src/host/map3d.ts'
import { openLink } from '../link/fake.ts'

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })
const at = { lat: 46e7, lon: 7e7, alt: 0, relative_alt: 0, vx: 0, vy: 0, vz: 0, hdg: 0, time_boot_ms: 0 }

it('a vehicle is where it says once it has an estimate, with the model of its type', () => {
  const l = openLink()
  l.heartbeat(1)
  expect(sceneVehicle(l.vehicle())).toEqual({ key: l.vehicle().key, known: false, model: 'plane' })
  l.say('GLOBAL_POSITION_INT', at)
  expect(sceneVehicle(l.vehicle()).known).toBe(true)
})
it('a tailsitter comes with the frame its attitude is in', () => {
  const l = openLink()
  l.heartbeat(1)
  const v = l.vehicle()
  const params: Record<string, number> = { Q_ENABLE: 1, Q_TAILSIT_ENABLE: 1, Q_TRIM_PITCH: -3 }
  vi.spyOn(v.params, 'value').mockImplementation((name) => params[name])
  expect(sceneVehicle(v)).toMatchObject({ model: 'quadplane', tailsitter: { hoverAngle: 87 } })
  params['Q_TAILSIT_ENABLE'] = 0
  expect(sceneVehicle(v).tailsitter).toBeUndefined()
})
it('tells the window of a change, once', () => {
  const l = openLink()
  const told: unknown[] = []
  const f = map3d({ links: () => [l.link], emit: ((_: string, d: unknown) => told.push(d)) as HostContext['emit'] } as unknown as HostContext)
  l.heartbeat(2)
  vi.advanceTimersByTime(1000)
  expect(told).toEqual([[{ key: l.vehicle().key, known: false, model: 'copter' }]])
  l.say('GLOBAL_POSITION_INT', at)
  vi.advanceTimersByTime(1000)
  expect(told).toHaveLength(2)
  f.stop?.()
  l.heartbeat(1)
  vi.advanceTimersByTime(1000)
  expect(told).toHaveLength(2)
})
