import { create } from 'zustand'

/**
 * TP's top menu, in its order: FLY is its DATA, SITL its SIMULATION. By the maintainer its CONFIG is a section of SETUP, and what
 * was CONFIG's Planner page is the screen `settings`, which has a button of its own at the foot of the rail (F-66).
 */
export const screens = ['fly', 'plan', 'setup', 'sitl', 'help', 'settings'] as const
export type Screen = (typeof screens)[number]
/** those listed at the top of the rail */
export const listed = screens.filter((s): s is Exclude<Screen, 'settings'> => s !== 'settings')
export const useNavigation = create<{ screen: Screen; /** which of each screen's own pages to show */ pages: Partial<Record<Screen, string>> }>(() => ({ screen: 'fly', pages: {} }))

let guard: { ask(screen: Screen): Promise<boolean>; needed(screen: Screen): boolean } | undefined
/** A question before a screen is opened from another: shell/password.tsx. */
export const guardScreens = (ask: (screen: Screen) => Promise<boolean>, needed: (screen: Screen) => boolean): void => void (guard = { ask, needed })
const outside = (screen: Screen) => screen !== 'setup' && screen !== 'settings'

/** Goes to a screen, and to a page of it if one is named: `navigate('setup', 'failsafe')`. */
export function navigate(screen: Screen, page?: string): void {
  if (outside(useNavigation.getState().screen) && guard?.needed(screen)) void guard.ask(screen).then((yes) => yes && go(screen, page))
  else go(screen, page)
}
function go(screen: Screen, page?: string): void {
  useNavigation.setState((s) => ({ screen, pages: page === undefined ? s.pages : { ...s.pages, [screen]: page } }))
}
/** The page a screen shows, kept while other screens are open. */
export function usePage<T extends string>(screen: Screen, first: T): [T, (page: T) => void] {
  return [useNavigation((s) => (s.pages[screen] as T | undefined) ?? first), (page) => useNavigation.setState((s) => ({ pages: { ...s.pages, [screen]: page } }))]
}
