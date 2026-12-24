/** How the panels at the window's edges behave: the theme's rules for them, by what is so now. */
import { useSyncExternalStore } from 'react'
import { ruled, type Condition } from '@tpn/core/theme/index.ts'
import { useField, useVehicles } from '../stores/vehicles.ts'
import { useLook } from './theme.ts'

const small = typeof window === 'undefined' ? undefined : window.matchMedia('(max-width: 1199px)')
const watch = (cb: () => void) => {
  small?.addEventListener('change', cb)
  return () => small?.removeEventListener('change', cb)
}
function useConditions(): Record<Condition, boolean> {
  return {
    connected: useVehicles((s) => Object.keys(s.vehicles).length > 0),
    armed: useField('armed', false),
    narrow: useSyncExternalStore(watch, () => small?.matches === true),
  }
}
export function useNavRules(): { mode: 'push' | 'overlay'; reveal: 'always' | 'hover' } {
  return ruled(useLook((s) => s.panels.nav), useConditions(), { mode: 'push', reveal: 'always' })
}
export function useConnectionRules(): { mode: 'push' | 'overlay' } {
  return ruled(useLook((s) => s.panels.connection), useConditions(), { mode: 'push' })
}
