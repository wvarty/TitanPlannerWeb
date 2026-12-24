/**
 * The HUD's HUD Items: what it draws, each ticked while shown. TP FlightData.cs HudItemSwitches, ShowHudItems and AddHudItemsMenu.
 * It was upstream's plugin (example9-hudonoff.cs); the setting and its names are that plugin's, so what was hidden with it stays hidden.
 */
import type { MenuEntry } from '../../components/index.ts'
import type { HudPart } from '../../hud/index.ts'
import { readSetting, writeSetting } from '../../stores/settings.ts'

export const ITEMS = 'HudItems'
/** Ours: the Titan HUD's wind, off until it is ticked. In the other styles Wind is TP's, on until it is unticked. */
export const TITAN_WIND = 'HUD_TitanWind'

/** As the setting keeps it while hidden, as the menu has it, and what of the HUD it is. TP's Battery 2 is not here: no HUD draws a second battery. */
export const switches: readonly { saved: string; text: string; part: HudPart }[] = [
  { saved: 'Heading', text: 'Heading', part: 'heading' }, { saved: 'Speed', text: 'Speed', part: 'speed' }, { saved: 'WP Distance', text: 'WP Distance', part: 'wp' },
  { saved: 'Wind', text: 'Wind', part: 'wind' }, { saved: 'Alt', text: 'Altitude', part: 'altitude' }, { saved: 'Connection', text: 'Connection', part: 'link' },
  { saved: 'X-Track', text: 'X-Track', part: 'xtrack' }, { saved: 'Roll/Pitch', text: 'Roll/Pitch', part: 'attitude' }, { saved: 'GPS', text: 'GPS', part: 'gps' },
  { saved: 'Battery', text: 'Battery', part: 'battery' }, { saved: 'EKF', text: 'EKF', part: 'ekf' }, { saved: 'Vibe', text: 'Vibration', part: 'vibe' },
  { saved: 'Prearm Status', text: 'Prearm Status', part: 'prearm' }, { saved: 'AOA', text: 'AOA', part: 'aoa' },
]
/** TP Settings.GetList and SetList: texts as in a URL, with ";" between them */
export const readList = (text: string | undefined): string[] => (text ? text.split(';').map((s) => decodeURIComponent(s.replaceAll('+', ' '))) : [])
export const writeList = (list: readonly string[]): string | null => (list.length ? [...new Set(list)].map((s) => encodeURIComponent(s).replaceAll('%20', '+')).join(';') : null)

/** `without`: what of them a style has no switch for; 'all': it has no HUD Items */
export interface ItemsOf { id: string; without?: readonly HudPart[] | 'all' }
/** Whether a style shows each of its items now. */
export function shownItems(view: ItemsOf, list: string, titanWind: boolean): { saved: string; text: string; part: HudPart; shown: boolean; own: boolean }[] {
  if (view.without === 'all') return []
  const hidden = new Set(readList(list)), without = new Set(view.without)
  return switches.filter((s) => !without.has(s.part)).map((s) => {
    const own = view.id === 'titan' && s.part === 'wind'
    return { ...s, own, shown: own ? titanWind : !hidden.has(s.saved) }
  })
}
/** What the HUD leaves out, and the menu's entry. TP: the entry is over User Items. */
export function hudItems(view: ItemsOf, list: string, titanWind: boolean): { hide: HudPart[]; menu: MenuEntry[] } {
  const items = shownItems(view, list, titanWind)
  const flip = (i: (typeof items)[number]) => {
    if (i.own) return writeSetting(TITAN_WIND, !i.shown)
    // the list as it is now, and not as it was when the menu was opened: two can be flipped in one opening
    const now = readList(readSetting(ITEMS, ''))
    // TP RemoveList and AppendList
    writeSetting(ITEMS, writeList(now.includes(i.saved) ? now.filter((h) => h !== i.saved) : [...now, i.saved]))
  }
  return {
    hide: items.filter((i) => !i.shown).map((i) => i.part),
    menu: items.length ? [{ label: 'HUD Items', items: items.map((i) => ({ label: i.text, checked: i.shown, onSelect: () => { flip(i) } })) }] : [],
  }
}
