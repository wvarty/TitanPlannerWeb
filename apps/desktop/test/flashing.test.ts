import { tmpdir } from 'node:os'
import { beforeEach, expect, it, vi } from 'vitest'
import type { Settings } from '../src/main/settings.ts'

const box = vi.hoisted(() => ({ answer: (_: { response: number }) => undefined as void, asked: 0 }))
vi.mock('electron', () => ({
  app: { getVersion: () => '0.1.0', getPath: () => tmpdir(), isPackaged: false }, net: {}, crashReporter: {}, powerSaveBlocker: { start: () => 1, stop: () => undefined },
  dialog: { showMessageBox: () => new Promise((done) => { box.asked++; box.answer = done }) },
}))
const { Flashing } = await import('../src/main/flashing.ts')
const { platformHandlers } = await import('../src/main/platform.ts')
const tick = () => new Promise((r) => setTimeout(r, 0))
beforeEach(() => { box.asked = 0 })

it('asks once at a time, and goes on only when told to', async () => {
  const f = new Flashing(), again = vi.fn()
  expect(f.allows(undefined, again)).toBe(true)
  f.set('link', true)
  expect([f.allows(undefined, again), f.allows(undefined, again), box.asked]).toEqual([false, false, 1])
  box.answer({ response: 0 })
  await tick()
  expect([again.mock.calls.length, f.allows(undefined, again), box.asked]).toEqual([0, false, 2])
  box.answer({ response: 1 })
  await tick()
  expect([again.mock.calls.length, f.allows(undefined, again)]).toEqual([1, true])
})
it('asks again for the next board, and counts both processes', async () => {
  const f = new Flashing()
  f.set('link', true)
  f.set('services', true)
  f.allows(undefined, () => undefined)
  box.answer({ response: 1 })
  await tick()
  f.set('link', false)
  expect([f.busy, f.allows(undefined, () => undefined)]).toEqual([true, true])
  f.set('services', false)
  expect(f.busy).toBe(false)
  f.set('services', true)
  expect(f.allows(undefined, () => undefined)).toBe(false)
})
it('installs no update meanwhile', async () => {
  const f = new Flashing()
  const install = async () => { await platformHandlers({ get: () => undefined } as unknown as Settings, tmpdir(), f)['update.install']({}, undefined as never) }
  f.set('services', true)
  await expect(install()).rejects.toThrow('A board or radio is being flashed. Wait until it is done.')
  f.set('services', false)
  await expect(install()).rejects.toThrow('The update has not been downloaded')
})
