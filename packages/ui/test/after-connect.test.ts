import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { VehicleInfo } from '@tgcs/core/api/link.ts'
import { MAV_PROTOCOL_CAPABILITY } from '@tgcs/core/mavlink/generated/enums.ts'
import { afterConnect, eligible, loadInBackground, loadOthers, rallyWarning } from '../src/stores/after-connect.ts'
import { desktop, link } from '../src/stores/clients.ts'
import { writeSetting } from '../src/stores/settings.ts'
import { readParam, useLinks, useVehicles } from '../src/stores/vehicles.ts'

const vehicle = (sysid: number, more: Partial<VehicleInfo> = {}) =>
  ({ key: `L/${sysid}/1`, linkId: 'L', sysid, compid: 1, type: 2, autopilot: 3, canNode: false, capabilities: MAV_PROTOCOL_CAPABILITY.FTP, paramCount: 0, ...more }) as unknown as VehicleInfo
let calls: string[]
/** the vehicle's parameters and rally points, as the link host has them */
let has: Record<string, number>, rally: { lat: number; lng: number }[]
const keys = ['Params_BG', 'loadwpsonconnect', 'param_background_others']
const set = (values: Record<string, string>) => keys.forEach((k) => writeSetting(k, values[k] ?? null))
beforeEach(() => {
  calls = []
  has = {}
  rally = []
  vi.useFakeTimers()
  vi.spyOn(link, 'call').mockImplementation(((m: string, p: { vehicle: string; type?: number }) => {
    if (m === 'params.list') return Promise.resolve(Object.entries(has).map(([name, value]) => ({ name, value, type: 4 })))
    calls.push([m, p.vehicle, p.type].filter((x) => x !== undefined).join(' '))
    return Promise.resolve(m === 'mission.read' && p.type === 2 ? rally : [])
  }) as never)
  vi.spyOn(desktop, 'call').mockResolvedValue(undefined as never)
  useLinks.setState({ links: { L: { id: 'L', state: 'open', readOnly: false } } } as never)
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

it('reads the mission by itself with the defaults, and nothing with loadwpsonconnect off', async () => {
  set({})
  await afterConnect(vehicle(1), true)
  expect(calls).toEqual(['mission.read L/1/1 0'])
  calls = []
  set({ loadwpsonconnect: 'False' })
  await afterConnect(vehicle(1), true)
  expect(calls).toEqual([])
})
it('Params_BG: the parameters follow the connect, and the mission after them', async () => {
  set({ Params_BG: 'True' })
  await afterConnect(vehicle(1), true)
  expect(calls).toEqual(['params.refresh L/1/1', 'mission.read L/1/1 0'])
})
it('the rally points and the fence are read one after the other, after the connect, where the vehicle has any: TP MainV2.cs ReadRallyAndFence', async () => {
  set({ loadwpsonconnect: 'False' })
  has = { RALLY_TOTAL: 0, FENCE_TOTAL: 0, FENCE_ACTION: 1 }
  await afterConnect(vehicle(1), true)
  expect(calls).toEqual([])
  // a fence of one point is none, and one is read only from a vehicle that has fences
  has = { RALLY_TOTAL: 0, FENCE_TOTAL: 1, FENCE_ACTION: 1 }
  await afterConnect(vehicle(1), true)
  has = { FENCE_TOTAL: 5 }
  await afterConnect(vehicle(1), true)
  expect(calls).toEqual([])
  has = { RALLY_TOTAL: 2, FENCE_TOTAL: 5, FENCE_ACTION: 1 }
  await afterConnect(vehicle(1), true)
  expect(calls).toEqual(['mission.read L/1/1 2', 'mission.read L/1/1 1'])
})
it('they are read by what the link host has of the vehicle: this window gets its parameters only a moment after the connect', async () => {
  set({ loadwpsonconnect: 'False' })
  has = { RALLY_TOTAL: 1, FENCE_TOTAL: 4, FENCE_ACTION: 1 }
  // none here yet, as right after a connect
  expect(readParam('RALLY_TOTAL', 'L/1/1')).toBeUndefined()
  await afterConnect(vehicle(1), true)
  expect(calls).toEqual(['mission.read L/1/1 2', 'mission.read L/1/1 1'])
  // nor once the link has closed meanwhile
  calls = []
  useLinks.setState({ links: { L: { id: 'L', state: 'closed', readOnly: false } } } as never)
  await afterConnect(vehicle(1), true)
  expect(calls).toEqual([])
})
it('rally points further apart than RALLY_LIMIT_KM are warned of: TP MainV2.cs WarnOfDistantRallyPoints', async () => {
  const near = { lat: -35.36, lng: 149.16 }, far = { lat: -35.36, lng: 149.27 }
  // 9.98 km apart
  expect(rallyWarning([near, far], 5)).toBe('Warning rally points are located greater than RALLY_LIMIT_KM 9.98 > 5')
  expect([rallyWarning([near, far], 10), rallyWarning([near, far], 0), rallyWarning([near], 5), rallyWarning([], 5)]).toEqual([undefined, undefined, undefined, undefined])
  set({ loadwpsonconnect: 'False' })
  const shown = vi.spyOn(await import('../src/components/dialogs.tsx'), 'showMessage').mockResolvedValue()
  has = { RALLY_TOTAL: 2, RALLY_LIMIT_KM: 5 }
  rally = [near, far]
  await afterConnect(vehicle(1), true)
  expect(shown).toHaveBeenCalledWith('Rally Points', 'Warning rally points are located greater than RALLY_LIMIT_KM 9.98 > 5')
})
it("the others' parameters come by themselves once each, unless it is switched off", async () => {
  useVehicles.setState({ vehicles: { 'L/1/1': vehicle(1, { paramCount: 900 }), 'L/2/1': vehicle(2), 'L/3/1': vehicle(3, { capabilities: 0 }) } } as never)
  set({ param_background_others: 'False' })
  loadInBackground('L')
  loadOthers()
  await vi.advanceTimersByTimeAsync(3000)
  expect(calls).toEqual([])
  set({})
  await vi.advanceTimersByTimeAsync(3000)
  expect(calls).toEqual(['params.refresh L/2/1'])
})
it('a ground station, a CAN node and what has no MAVFTP are left alone: TP VehicleParamLoader.cs', () => {
  expect([vehicle(2), vehicle(255), vehicle(2, { type: 6 }), vehicle(2, { canNode: true } as never), vehicle(2, { capabilities: 0 }), vehicle(2, { compid: 100 })].map((v) => eligible(v, 255))).toEqual([true, false, false, false, false, false])
})
