/** Alt AMSL: the selected vehicle's altitude above sea level in place of above home, while the setting has it so. TP FlightData.cs ShowAltAmsl. */
import { readField, readSetting, useVehicles } from '../../stores/index.ts'
import { onSettings } from '../../stores/settings.ts'
import { onFields } from '../../stores/vehicles.ts'
import { setAltOffset } from './host.ts'

export const ALT_AMSL = 'Map2D_AltAmsl'
/** What is taken off its altitudes: home's height, once home is known and as it moves. */
export const amslOffset = (on: boolean, homeAlt: number | undefined): number => (on && homeAlt ? -homeAlt : 0)

export function followAltAmsl(): void {
  // asked for and not answered yet: the fields change many times a second
  let asked = ''
  const look = () => {
    const vehicle = useVehicles.getState().selected
    const now = readField('altoffsethome', vehicle)
    if (vehicle === undefined || now === undefined) return
    const offset = Math.fround(amslOffset(readSetting(ALT_AMSL, false), readField('HomeAlt', vehicle)))
    const what = `${vehicle} ${offset}`
    if (Math.abs(now - offset) < 0.001) asked = ''
    else if (asked !== what) {
      asked = what
      setAltOffset(vehicle, offset).catch((e: unknown) => console.error('Alt AMSL', e))
    }
  }
  onFields(look)
  onSettings(look)
}
