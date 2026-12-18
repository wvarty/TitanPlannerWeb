/** What TP keeps in CurrentState's static fields: one set for every vehicle. */
import type { LatLngAlt } from './geo.ts'

export interface StreamRates {
  attitude: number
  position: number
  status: number
  sensors: number
  rc: number
}

export class SharedState {
  PlannedHomeLocation: LatLngAlt = { lat: 0, lng: 0, alt: 0 }
  /** the antenna tracker; home stands in while its longitude is 0 */
  tracker: LatLngAlt = { lat: 0, lng: 0, alt: 0 }
  /** field ("customfield3") to name ("MAV_WINDSPD"), TP's settings customfield0..19. A NAMED_VALUE_FLOAT's name has MAV_ before it. */
  readonly customFieldNames = new Map<string, string>()
  /** told when a value is given a field */
  onCustomField: (() => void) | undefined
  kIndex = -1
  /** the stream rates to ask a vehicle for, Hz (rateattitudebackup and so on) */
  rates: StreamRates = { attitude: 4, position: 2, status: 2, sensors: 2, rc: 2 }

  /** The custom field with this name, given the first free one if it has none; undefined when all 20 are taken. TP GetCustomField. */
  customField(name: string): string | undefined {
    for (const [field, n] of this.customFieldNames) if (n === name) return field
    for (let i = 0; i < 20; i++) {
      const field = `customfield${i}`
      if (this.customFieldNames.has(field)) continue
      this.customFieldNames.set(field, name)
      this.onCustomField?.()
      return field
    }
    return undefined
  }
}

export const sharedState = new SharedState()
