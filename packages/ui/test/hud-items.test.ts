/** The HUD's HUD Items (src/fly/hud/items.ts): TP FlightData.cs HudItemSwitches, with the Titan HUD's wind off until it is ticked. */
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { hudItems, ITEMS, readList, shownItems, TITAN_WIND, writeList } from '../src/fly/hud/items.ts'
import { hudViews } from '../src/fly/hud/views.ts'
import { desktop } from '../src/stores/clients.ts'
import { readSetting, writeSetting } from '../src/stores/settings.ts'

const view = (id: string) => hudViews.find((v) => v.id === id)!
const texts = (id: string) => shownItems(view(id), '', false).map((i) => i.text)
/** as the settings file has it; none: '' */
const kept = (key: string) => readSetting(key, '')
const choose = (id: string, text: string) => {
  const [menu] = hudItems(view(id), kept(ITEMS), readSetting(TITAN_WIND, false)).menu
  const item = (menu as { items: { label: string; onSelect(): void }[] }).items.find((i) => i.label === text)!
  item.onSelect()
}
beforeEach(() => {
  vi.spyOn(desktop, 'call').mockResolvedValue(undefined as never)
  for (const key of [ITEMS, TITAN_WIND]) writeSetting(key, null)
})
afterEach(() => vi.restoreAllMocks())

test('each style has TP\u2019s items in TP\u2019s order, with the GPS where the HUD has one', () => {
  expect(texts('legacy')).toEqual(['Heading', 'Speed', 'WP Distance', 'Wind', 'Altitude', 'Connection', 'X-Track', 'Roll/Pitch', 'GPS', 'Battery', 'EKF', 'Vibration', 'Prearm Status', 'AOA'])
  // TP: the Titan HUD has no GPS, the main bar has it
  expect(texts('titan')).toEqual(texts('legacy').filter((t) => t !== 'GPS'))
  expect(texts('snipes')).toEqual(texts('legacy'))
  // Recon has no angle of attack
  expect(texts('recon')).toEqual(texts('legacy').filter((t) => t !== 'AOA'))
  expect(hudItems(view('recon'), 'Wind;GPS;AOA', false).hide).toEqual(['wind', 'gps'])
})
test('the Titan HUD\u2019s wind is off until it is ticked, and the others\u2019 on until it is unticked', () => {
  expect(hudItems(view('titan'), '', false).hide).toEqual(['wind'])
  expect([hudItems(view('legacy'), '', false).hide, hudItems(view('snipes'), '', false).hide]).toEqual([[], []])
  // its own switch: TP's list of what is hidden says nothing of it, and it says nothing of the others' wind
  expect(hudItems(view('titan'), 'Wind', true).hide).toEqual([])
  expect(hudItems(view('legacy'), 'Wind', true).hide).toEqual(['wind'])
  choose('titan', 'Wind')
  expect([kept(TITAN_WIND), kept(ITEMS)]).toEqual(['True', ''])
  choose('legacy', 'Wind')
  expect(kept(ITEMS)).toBe('Wind')
})
test('what is unticked is hidden, in TP\u2019s setting', () => {
  writeSetting(ITEMS, 'GPS;X-Track')
  expect(hudItems(view('legacy'), 'GPS;X-Track', false).hide).toEqual(['xtrack', 'gps'])
  expect(hudItems(view('snipes'), 'GPS;X-Track', false).hide).toEqual(['xtrack', 'gps'])
  // the Titan HUD has no GPS to hide
  expect(hudItems(view('titan'), 'GPS;X-Track', true).hide).toEqual(['xtrack'])
  choose('legacy', 'WP Distance')
  expect(kept(ITEMS)).toBe('GPS;X-Track;WP+Distance')
  choose('legacy', 'GPS')
  expect(kept(ITEMS)).toBe('X-Track;WP+Distance')
  // by the name the setting keeps, which is not always the menu's
  choose('legacy', 'Vibration')
  expect(kept(ITEMS)).toBe('X-Track;WP+Distance;Vibe')
  expect(readList('Roll%2fPitch;WP+Distance')).toEqual(['Roll/Pitch', 'WP Distance'])
  expect(writeList([])).toBeNull()
})
