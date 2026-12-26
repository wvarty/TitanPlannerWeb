import { useEffect, useState } from 'react'
import type { VehicleInfo } from '@tgcs/core/api/link.ts'
import type { Param } from '@tgcs/core/params/param.ts'
import { link } from '../stores/clients.ts'
import { useSetting } from '../stores/settings.ts'
import { useParam, useParams } from '../stores/vehicles.ts'

export interface Mode { id: number; name: string }
/** TP ToolStripVehicleState.GetVehicleFltModes: the modes on the vehicle's switch, in order, each once. */
export function configuredModes(params: ReadonlyMap<string, Pick<Param, 'value'>>, modes: readonly Mode[], firmware: string): string[] {
  const prefix = firmware === 'ArduRover' ? 'MODE' : 'FLTMODE'
  const found = new Set<string>()
  for (let i = 1; i <= 6; i++) {
    const value = params.get(prefix + i)?.value
    const mode = value === undefined ? undefined : modes.find((m) => m.id === Math.trunc(value))
    if (mode) found.add(mode.name)
  }
  return [...found]
}
/** TP ToolbarModes: with Pin All the configured modes, then the person's own pins; pins this vehicle does not have stay saved and do not show. */
export function toolbarModes(configured: readonly string[], pinned: readonly string[], modes: readonly Mode[], pinAll: boolean): { configured: string[]; own: string[] } {
  const has = new Set(modes.map((m) => m.name.toUpperCase()))
  const first = pinAll ? [...new Set(configured.slice(0, 6))] : []
  return { configured: first, own: [...new Set(pinned.filter((p) => has.has(p.toUpperCase()) && !first.includes(p)))] }
}

export function useModes(vehicle: VehicleInfo): Mode[] {
  const [modes, setModes] = useState<Mode[]>([])
  const q = useParam('Q_ENABLE', vehicle.key)?.value // a plane's Q modes come and go with it
  useEffect(() => {
    let stale = false
    link.call('vehicle.modes', { vehicle: vehicle.key }).then((m) => {
      if (!stale) setModes(m)
    }, console.error)
    return () => {
      stale = true
    }
  }, [vehicle.key, vehicle.firmware, q])
  return modes
}
export const useConfiguredModes = (vehicle: VehicleInfo, modes: readonly Mode[]): string[] => configuredModes(useParams(vehicle.key), modes, vehicle.firmware)

const split = (s: string) => [...new Set(s.split(',').filter((x) => x.trim() !== ''))]
/** TP's settings for the mode list, comma-separated names. */
export function usePins() {
  const [pinned, setPinned] = useSetting('ModeSelectorPinned', '')
  const [favorites, setFavorites] = useSetting('ModeSelectorFavorites', '')
  const [pinAll, setPinAll] = useSetting('ModeSelectorPinAll', false)
  const toggle = (list: string[], mode: string) => (list.includes(mode) ? list.filter((m) => m !== mode) : [...list, mode]).join(',')
  return {
    pinned: split(pinned), favorites: split(favorites), pinAll, setPinAll,
    togglePin: (mode: string) => setPinned(toggle(split(pinned), mode)),
    toggleFavorite: (mode: string) => setFavorites(toggle(split(favorites), mode)),
  }
}
