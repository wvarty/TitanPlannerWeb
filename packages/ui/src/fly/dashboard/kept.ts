/** The dashboard's tiles as they are kept: this computer's, or on a device joined to a laptop the laptop's. */
import { useMemo } from 'react'
import { defaults, loadTiles, SETTING, type DashboardTile } from '@tgcs/core/dashboard/tiles.ts'
import { plannerUnits } from '@tgcs/core/dashboard/units.ts'
import { useLaptop } from '../../connection/laptop.ts'
import { useSetting, useSettingsFrom, useUnits } from '../../stores/index.ts'

/** the tiles of a device joined to a laptop, once they were changed on it: nothing changes on the laptop */
const JOINED = 'Dashboard_TilesJoined'

/** `setting`: where a change goes. `joined`: without that, they are the laptop's. */
export function useKeptTiles(): { tiles: readonly DashboardTile[]; setting: string; joined: boolean } {
  const before = useSettingsFrom('dashboardItem'), units = useUnits(), laptops = useLaptop((s) => s.dashboard), joined = laptops !== undefined
  const setting = joined ? JOINED : SETTING, [own] = useSetting(setting, ''), kept = own || laptops
  const tiles = useMemo(() => loadTiles({ ...before, ...(kept && { [SETTING]: kept }) }, plannerUnits(units)), [before, kept, units])
  return { tiles, setting, joined }
}
/** The color of a value that is shown elsewhere: its tile's, or what it starts with, unless the tiles have no colors. */
export const colorIn = (tiles: readonly DashboardTile[], value: string): string =>
  tiles.find((t) => t.value === value)?.color ?? (tiles.some((t) => t.color) ? defaults.find((t) => t.value === value)?.color : undefined) ?? ''
