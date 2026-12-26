import { beforeEach, expect, test } from 'vitest'
import { Settings } from '../src/settings.ts'

class Store implements Storage {
  readonly #all = new Map<string, string>()
  get length() { return this.#all.size }
  key = (n: number) => [...this.#all.keys()][n] ?? null
  getItem = (k: string) => this.#all.get(k) ?? null
  setItem = (k: string, v: string) => void this.#all.set(k, v)
  removeItem = (k: string) => void this.#all.delete(k)
  clear = () => this.#all.clear()
}
let store: Store
beforeEach(() => { store = new Store() })

test('settings are kept, and what changed is told', () => {
  const s = new Settings(store), told: unknown[] = []
  s.onChange((c) => told.push(c))
  s.set({ theme: 'dark', units: 'm' })
  s.set({ theme: 'dark' })
  s.set({ units: null })
  expect(told).toEqual([{ theme: 'dark', units: 'm' }, { units: null }])
  expect(new Settings(store).all()).toEqual({ theme: 'dark' })
})
test('another tab’s change is taken over', () => {
  const a = new Settings(store), b = new Settings(store), told: unknown[] = []
  b.onChange((c) => told.push(c))
  a.set({ x: '1' })
  b.changedElsewhere('tgcs:settings')
  b.changedElsewhere('something else')
  expect([b.get('x'), told]).toEqual(['1', [{ x: '1' }]])
})
test('profiles are saved, loaded and kept apart', () => {
  const s = new Settings(store)
  s.set({ x: '1' })
  s.saveAs('Field')
  s.set({ x: '2' })
  expect(new Settings(store).profile).toBe('Field')
  s.load('Default')
  expect([s.get('x'), s.profiles()]).toEqual(['1', ['Default', 'Field']])
  expect(() => s.saveAs('no spaces')).toThrow()
  expect(() => s.load('None')).toThrow()
})
test('settings that can not be read are put aside, not lost', () => {
  store.setItem('tgcs:settings', '{"x"')
  expect(new Settings(store).all()).toEqual({})
  expect(store.getItem('tgcs:settings.bad')).toBe('{"x"')
})
