/** The FLY tabs as they are kept, and opening one from elsewhere (Search everything). */
import { navigate } from '../shell/navigation.ts'
import { readDisplay } from '../stores/display.ts'
import { readSetting, writeSetting } from '../stores/settings.ts'
import { isTouch } from '../stores/form.ts'
import { useTouchState } from '../shell/touch/state.ts'
import { arrangeTabs, joinTabs, type Sides } from './tab-arrangement.ts'
import { flyTabs, hudDefaults, isDisplayed, mapDefaults, removedDefaults } from './tabs.tsx'

export const keys = { hud: 'FlightData_HudTabs', map: 'FlightData_MapTabs', removed: 'FlightData_RemovedTabs', open: 'FlightData_MapTabOpen' }
/** stands for a list that was never kept, which an empty one is not */
export const NEVER = '\u0000'
const list = (text: string) => (text === NEVER ? undefined : text)
export const arranged = (names: readonly string[], hud: string, map: string, removed: string): Sides =>
  arrangeTabs(names, hudDefaults, mapDefaults, removedDefaults, { hud: list(hud), map: list(map), removed: list(removed) })

/** `names`: the tabs the layout shows. One it doesn't is in none of the lists, so it comes back where it is by default. */
export function keep(sides: Sides, names: readonly string[]): void {
  writeSetting(keys.hud, joinTabs(sides.hud))
  writeSetting(keys.map, joinTabs(sides.map))
  writeSetting(keys.removed, joinTabs(names.filter((n) => !sides.hud.includes(n) && !sides.map.includes(n))))
}
/** Shows the tab wherever it is; one that was removed is put back under the HUD, as "+" does. */
export function openFlyTab(id: string): void {
  // on touch there is the one strip, with every tab in All
  if (isTouch()) {
    navigate('fly', id)
    return useTouchState.setState({ up: true, all: false })
  }
  const names = flyTabs.map((t) => t.id).filter((n) => isDisplayed(n, readDisplay()))
  const sides = arranged(names, readSetting(keys.hud, NEVER), readSetting(keys.map, NEVER), readSetting(keys.removed, NEVER))
  if (sides.map.includes(id)) {
    writeSetting(keys.open, id)
    return navigate('fly')
  }
  if (!sides.hud.includes(id)) keep({ ...sides, hud: [...sides.hud, id] }, names)
  navigate('fly', id)
}
