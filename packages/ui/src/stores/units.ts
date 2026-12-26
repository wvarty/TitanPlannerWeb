import { useMemo } from 'react'
import { displayUnits, type DisplayUnits } from '@tgcs/core/util/units.ts'
import { readSetting, useSetting } from './settings.ts'

/** The units chosen on CONFIG's Planner page. */
export function useUnits(): DisplayUnits {
  const [distunits] = useSetting('distunits', '')
  const [altunits] = useSetting('altunits', '')
  const [speedunits] = useSetting('speedunits', '')
  return useMemo(() => displayUnits({ distunits, altunits, speedunits }), [distunits, altunits, speedunits])
}
export const readUnits = (): DisplayUnits =>
  displayUnits({ distunits: readSetting('distunits', ''), altunits: readSetting('altunits', ''), speedunits: readSetting('speedunits', '') })
