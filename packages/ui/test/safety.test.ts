/** Which vehicle a write goes to, and when forcing is offered. docs/parity/safety.md */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LinkInfo, VehicleInfo } from '@tgcs/core/api/link.ts'
import * as dialogs from '../src/components/dialogs.tsx'
import { groundCommand } from '../src/config/pages/tuning/ateryx.tsx'
import { compareAndWrite } from '../src/params/actions.ts'
import { useCan } from '../src/setup/pages/dronecan/can.ts'
import { restart } from '../src/setup/pages/dronecan/Node.tsx'
import { writeAll } from '../src/setup/pages/mandatory/parts.tsx'
import { armOrDisarm } from '../src/shell/commands.ts'
import { link } from '../src/stores/clients.ts'
import { useLinks, useVehicles } from '../src/stores/vehicles.ts'

const speeds = vi.hoisted(() => ({}) as Record<string, number>)
vi.mock('../src/stores/vehicles.ts', async (real) => ({ ...(await real<object>()), readField: (name: string, key: string) => (name === 'groundspeed' ? speeds[key] : undefined) }))
const reported = vi.hoisted(() => [] as unknown[])
vi.mock('../src/params/ReportDialog.tsx', () => ({ showReport: (...a: unknown[]) => { reported.push(a); return Promise.resolve() } }))
vi.mock('../src/params/CompareDialog.tsx', () => ({ pickDifferences: (_n: string, _c: number, all: unknown[]) => Promise.resolve(all) }))
vi.mock('../src/components/dialogs.tsx', async (real) => ({ ...(await real<object>()), confirm: vi.fn(() => Promise.resolve(true)), showMessage: vi.fn(() => Promise.resolve()), showError: vi.fn(() => Promise.resolve()) }))

const A = 'La/1/1', B = 'La/2/1'
let sent: [method: string, vehicle: string, p: Record<string, unknown>][]
let answer: (method: string, p: Record<string, unknown>) => unknown
beforeEach(() => {
  sent = []
  vi.spyOn(link, 'call').mockImplementation((async (m: string, p: Record<string, unknown>) => {
    sent.push([m, p['vehicle'] as string, p])
    return answer(m, p)
  }) as never)
  useVehicles.setState({ selected: A, vehicles: { [A]: { key: A, sysid: 1 } as VehicleInfo, [B]: { key: B, sysid: 2 } as VehicleInfo } })
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.mocked(dialogs.confirm).mockClear()
  vi.mocked(dialogs.showMessage).mockClear()
})

it('parameters written one after another all go to the vehicle they were meant for', async () => {
  answer = (_, p) => {
    useVehicles.setState({ selected: B }) // while the first is written
    return (p['values'] as { name: string; value: number }[]).map((v) => ({ ...v, ok: true }))
  }
  expect(await writeAll([{ name: 'SERVO1_FUNCTION', value: 33 }, { name: 'SERVO2_FUNCTION', value: 34 }])).toBe(true)
  expect(sent.map((s) => s[1])).toEqual([A, A])
})
it('forcing is offered to a vehicle that refused', async () => {
  answer = () => ({ outcome: 'rejected', result: 4, text: 'FAILED' })
  await armOrDisarm(A)
  expect(sent.map(([, , p]) => p['force'])).toEqual([false, true])
})
it.each([
  ['did not answer', { outcome: 'timeout', text: 'No answer from the vehicle' }],
  ['was asked something newer', { outcome: 'rejected', text: 'Something newer was asked for' }],
])('but not when it %s', async (_, r) => {
  answer = () => r
  await armOrDisarm(A)
  expect(sent.map(([, , p]) => p['force'])).toEqual([false])
  expect(dialogs.showMessage).toHaveBeenCalledTimes(1)
})

it('a parameter file goes to the vehicle it was opened for, one at a time, and what was not taken is told', async () => {
  let writing = 0
  answer = async (m, p) => {
    if (m !== 'params.write') return undefined
    expect(++writing).toBe(1)
    useVehicles.setState({ selected: B }) // while the first is written
    await new Promise((r) => setTimeout(r, 1))
    writing--
    return (p['values'] as { name: string; value: number }[]).map((v) => ({ ...v, ok: v.name !== 'P2', error: 'No answer' }))
  }
  const now = new Map(['P1', 'P2', 'P3'].map((name) => [name, { name, value: 1, type: 9 }]))
  const v = { ...useVehicles.getState().vehicles[A]!, firmware: 'ArduCopter2', autopilot: 3, linkId: 'La' } as VehicleInfo
  useLinks.setState({ links: { La: { id: 'La', state: 'open' } as LinkInfo } })
  expect(await compareAndWrite(v, now as never, 'a.param', new Map([['P1', 2], ['P2', 2], ['P3', 2]]))).toBe(false)
  const writes = sent.filter(([m]) => m === 'params.write')
  expect(writes.map(([, k, p]) => [k, (p['values'] as { name: string }[])[0]!.name])).toEqual([[A, 'P1'], [A, 'P2'], [A, 'P3']])
  expect(JSON.stringify(reported)).toContain('No answer')
})
describe('a command that is only for the ground', () => {
  const fly = (key: string, groundspeed: number) => { speeds[key] = groundspeed }
  it('is not sent when the vehicle took off while it was asked about', async () => {
    fly(A, 0)
    answer = () => ({ outcome: 'accepted', text: '' })
    vi.mocked(dialogs.confirm).mockImplementationOnce(() => {
      fly(A, 25)
      return Promise.resolve(true)
    })
    await groundCommand(A, 245, 1, 'Done', undefined, 'Reset?')
    expect(sent).toEqual([])
    expect(dialogs.showMessage).toHaveBeenCalledWith('Error', 'Unable - UAV airborne')
  })
  it('is sent once to the vehicle that was asked about, whichever is selected by then', async () => {
    fly(A, 0)
    fly(B, 25)
    answer = () => ({ outcome: 'accepted', text: '' })
    vi.mocked(dialogs.confirm).mockImplementationOnce(() => {
      useVehicles.setState({ selected: B })
      return Promise.resolve(true)
    })
    await groundCommand(A, 245, 1, 'Done', undefined, 'Reset?')
    expect(sent.map(([, k]) => k)).toEqual([A])
  })
})

it('what is asked about a CAN node names the vehicle it is on, once another is selected', async () => {
  answer = () => true
  vi.mocked(dialogs.confirm).mockResolvedValue(false)
  useCan.setState({ of: A })
  await restart(10)
  useVehicles.setState({ selected: B })
  await restart(10)
  const [first, second] = vi.mocked(dialogs.confirm).mock.calls.map(([o]) => (o as { text: string }).text)
  expect(first).toMatch(/^Restart node 10\?/)
  expect(second).toMatch(/^Restart node 10 of .*\b1\?/)
  expect(sent).toEqual([])
  vi.mocked(dialogs.confirm).mockResolvedValue(true)
})
