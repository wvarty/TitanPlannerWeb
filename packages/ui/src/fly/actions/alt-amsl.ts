/**
 * Alt AMSL: altitudes above sea level in place of above home, while the setting has it so. TP FlightData.cs ShowAltAmsl, for every
 * vehicle and not only the selected one: of several, all are shown by the same measure, also after a switch.
 */
import { readField, readSetting, useVehicles } from '../../stores/index.ts'
import { onSettings } from '../../stores/settings.ts'
import { onFields } from '../../stores/vehicles.ts'
import { setAltOffset } from './host.ts'

export const ALT_AMSL = 'Map2D_AltAmsl'
/** What is taken off its altitudes: home's height, once home is known and as it moves. */
export const amslOffset = (on: boolean, homeAlt: number | undefined): number => (on && homeAlt ? -homeAlt : 0)

export function followAltAmsl(): void {
  // asked for and not answered yet: the fields change many times a second
  const asked = new Map<string, number>()
  const look = () => {
    const on = readSetting(ALT_AMSL, false)
    for (const vehicle of Object.keys(useVehicles.getState().vehicles)) {
      const now = readField('altoffsethome', vehicle)
      if (now === undefined) continue
      const offset = Math.fround(amslOffset(on, readField('HomeAlt', vehicle)))
      if (Math.abs(now - offset) < 0.001) asked.delete(vehicle)
      else if (asked.get(vehicle) !== offset) {
        asked.set(vehicle, offset)
        setAltOffset(vehicle, offset).catch((e: unknown) => console.error('Alt AMSL', e))
      }
    }
  }
  onFields(look)
  onSettings(look)
}
