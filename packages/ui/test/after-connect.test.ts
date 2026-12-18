import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { VehicleInfo } from '@tpn/core/api/link.ts'
import { MAV_PROTOCOL_CAPABILITY } from '@tpn/core/mavlink/generated/enums.ts'
import { afterConnect, eligible, loadInBackground, loadOthers } from '../src/stores/after-connect.ts'
import { desktop, link } from '../src/stores/clients.ts'
import { writeSetting } from '../src/stores/settings.ts'
import { followLinkHost, useLinks, useVehicles } from '../src/stores/vehicles.ts'

const vehicle = (sysid: number, more: Partial<VehicleInfo> = {}) =>
  ({ key: `L/${sysid}/1`, linkId: 'L', sysid, compid: 1, type: 2, autopilot: 3, canNode: false, capabilities: MAV_PROTOCOL_CAPABILITY.FTP, paramCount: 0, ...more }) as unknown as VehicleInfo
let calls: string[]
const keys = ['Params_BG', 'loadwpsonconnect', 'param_background_others']
const set = (values: Record<string, string>) => keys.forEach((k) => writeSetting(k, values[k] ?? null))
beforeEach(() => {
  calls = []
  vi.useFakeTimers()
  vi.spyOn(link, 'call').mockImplementation(((m: string, p: { vehicle: string; type?: number }) => {
    calls.push([m, p.vehicle, p.type].filter((x) => x !== undefined).join(' '))
    return Promise.resolve([])
  }) as never)
  vi.spyOn(desktop, 'call').mockResolvedValue(undefined as never)
  useLinks.setState({ links: { L: { id: 'L', state: 'open', readOnly: false } } } as never)
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

it('asks for nothing by itself with the defaults', async () => {
  set({})
  await afterConnect(vehicle(1), true)
  expect(calls).toEqual([])
})
it('Params_BG: the parameters follow the connect; loadwpsonconnect: the mission after them', async () => {
  set({ Params_BG: 'True', loadwpsonconnect: 'True' })
  await afterConnect(vehicle(1), true)
  expect(calls).toEqual(['params.refresh L/1/1', 'mission.read L/1/1 0'])
})
it('the rally points and the fence are read one after the other, after the connect, where the vehicle has any: TP MainV2.cs doConnect', async () => {
  set({})
  const heard = new Map<string, (data: unknown) => void>()
  vi.spyOn(link, 'on').mockImplementation(((event: string, f: (data: unknown) => void) => {
    heard.set(event, f)
    return () => undefined
  }) as never)
  followLinkHost()
  const told = (o: Record<string, number>) => heard.get('params')!({ key: 'L/1/1', changed: Object.entries(o).map(([name, value]) => ({ name, value, type: 4 })) })
  told({ RALLY_TOTAL: 0, FENCE_TOTAL: 0, FENCE_ACTION: 1 })
  await afterConnect(vehicle(1), true)
  expect(calls.filter((c) => c.startsWith('mission'))).toEqual([])
  calls = []
  told({ RALLY_TOTAL: 2, FENCE_TOTAL: 5 })
  await afterConnect(vehicle(1), true)
  expect(calls).toEqual(['mission.read L/1/1 2', 'mission.read L/1/1 1'])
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
