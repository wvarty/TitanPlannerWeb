import { create } from 'zustand'
import type { VehicleKey } from '@tgcs/core/api/link.ts'
import type { LngLat } from '../../map/MapView.tsx'
import { useVehicles } from '../../stores/vehicles.ts'
import { useNavigation } from '../navigation.ts'

/** What is asked for with a slide, in the place of the row of commands. */
export interface Ask { text: string; danger: boolean; done(yes: boolean): void }
/** Where Go here would send it: not sent yet. `alt` in meters. */
export interface Going { at: LngLat; alt: number; frame: number }
interface TouchState {
  /** over the screens: what is a window or a panel with a mouse */
  page: 'tools' | 'more' | 'link' | undefined
  sheet: 'modes' | 'arm' | undefined
  ask: Ask | undefined
  /** the FLY panel pulled up, and All in the place of its tab */
  up: boolean
  all: boolean
  /** the point held on the map, with the ring of commands around it */
  ring: LngLat | undefined
  going: Going | undefined
  /** what was lost was seen, and put away until the next time */
  lostHidden: boolean
  /** a phone's list of pages in SETUP, in the place of the page */
  listing: boolean
  /** touches do nothing until it is unlocked */
  locked: boolean
}
const closed = { page: undefined, sheet: undefined, ring: undefined, going: undefined }
export const useTouchState = create<TouchState>(() => ({ ...closed, ask: undefined, up: false, all: false, lostHidden: false, listing: true, locked: false }))

const drop = () => useTouchState.getState().ask?.done(false)
/** A command that a slide sends: true once it is slid to its end, false when it is canceled or the vehicle is another one by then. */
export function askSlide(text: string, danger = false): Promise<boolean> {
  drop()
  return new Promise((resolve) => {
    const ask: Ask = { text, danger, done(yes) {
      if (useTouchState.getState().ask === ask) useTouchState.setState({ ask: undefined })
      resolve(yes)
    } }
    useTouchState.setState({ ask, sheet: undefined, ring: undefined, going: undefined })
  })
}
/** Everything that is asked or half done goes away. */
export function clearTouch(): void {
  drop()
  useTouchState.setState(closed)
}
/** What was begun for one vehicle is never sent to another; and a screen that is gone to shows, whatever lay over it. */
export function followTouch(): () => void {
  let key: VehicleKey | undefined = useVehicles.getState().selected
  const vehicles = useVehicles.subscribe((s) => {
    if (s.selected === key) return
    key = s.selected
    drop()
    useTouchState.setState({ sheet: undefined, ring: undefined, going: undefined })
  })
  const screens = useNavigation.subscribe((s, was) => {
    clearTouch()
    // a page that is gone to by its name is shown
    if (s.pages.setup !== undefined && s.pages !== was.pages && s.screen === 'setup') useTouchState.setState({ listing: false })
  })
  return () => { vehicles(); screens(); clearTouch() }
}
