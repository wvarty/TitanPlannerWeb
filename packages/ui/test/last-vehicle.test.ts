import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { VehicleInfo } from '@tgcs/core/api/link.ts'
import { link } from '../src/stores/clients.ts'
import { followLinkHost, useVehicles } from '../src/stores/vehicles.ts'

const vehicle = (linkId: string, sysid: number, more: Partial<VehicleInfo> = {}) => ({ key: `${linkId}/${sysid}/1`, linkId, sysid, compid: 1, type: 1, autopilot: 3, canNode: false, ...more }) as unknown as VehicleInfo
const heard = new Map<string, (data: unknown) => void>()
let chosen: string[]
const removed = async (...keys: string[]) => {
  for (const key of keys) heard.get('vehicleRemoved')!({ key })
  await vi.advanceTimersByTimeAsync(200)
}
const there = (selected: string | undefined, ...list: VehicleInfo[]) => useVehicles.setState({ vehicles: Object.fromEntries(list.map((v) => [v.key, v])), selected } as never)
beforeEach(() => {
  chosen = []
  vi.useFakeTimers()
  vi.stubGlobal('sessionStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined })
  vi.spyOn(link, 'call').mockImplementation(((m: string, p: { vehicle: string }) => {
    if (m === 'vehicle.select') chosen.push(p.vehicle)
    return Promise.resolve([])
  }) as never)
  vi.spyOn(link, 'on').mockImplementation(((event: string, f: (data: unknown) => void) => {
    heard.set(event, f)
    return () => undefined
  }) as never)
  vi.spyOn(link, 'onAttach').mockImplementation(() => () => undefined)
  followLinkHost()
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it('the only vehicle left is the selected one once the link of the other is taken away', async () => {
  there('A/1/1', vehicle('A', 1), vehicle('B', 1))
  await removed('A/1/1')
  expect(chosen).toEqual(['B/1/1'])
  expect(useVehicles.getState().selected).toBe('B/1/1')
})
it('with several left the person chooses, until there is only one', async () => {
  there('A/1/1', vehicle('A', 1), vehicle('B', 1), vehicle('C', 7))
  await removed('A/1/1')
  expect([chosen, useVehicles.getState().selected]).toEqual([[], undefined])
  await removed('C/7/1')
  expect(chosen).toEqual(['B/1/1'])
})
it('none of a link that is on its way out is chosen, and one that wasn’t selected changes nothing', async () => {
  there('A/1/1', vehicle('A', 1), vehicle('A', 2))
  await removed('A/1/1', 'A/2/1')
  expect([chosen, useVehicles.getState().selected]).toEqual([[], undefined])
  there('B/1/1', vehicle('A', 1), vehicle('B', 1))
  await removed('A/1/1')
  expect([chosen, useVehicles.getState().selected]).toEqual([[], 'B/1/1'])
})
