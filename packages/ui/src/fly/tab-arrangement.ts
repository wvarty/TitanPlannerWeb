/**
 * Which of the FLY screen's tabs are under the HUD and which under the map, each side in its order. TP TabArrangement.cs.
 * Until any list is kept both sides are their defaults, the tabs removed by default left off and any other tab (a
 * plugin's) at the end of the HUD's. A tab none of the kept lists names goes where it would by default.
 */
export interface Kept {
  /** tab names, each followed by ';'; undefined if never kept */
  hud: string | undefined
  map: string | undefined
  removed: string | undefined
}
export interface Sides { hud: string[]; map: string[] }

export const joinTabs = (names: readonly string[]): string => names.map((n) => `${n};`).join('')
const split = (list: string | undefined): string[] => (list ?? '').split(';').filter(Boolean)

export function arrangeTabs(tabs: readonly string[], hudDefaults: readonly string[], mapDefaults: readonly string[], removedDefaults: readonly string[], kept: Kept): Sides {
  const available = new Set(tabs), placed = new Set<string>()
  const place = (names: readonly string[]) => names.filter((n) => {
    if (!available.has(n) || placed.has(n)) return false
    placed.add(n)
    return true
  })
  if (kept.hud === undefined && kept.map === undefined && kept.removed === undefined) {
    const map = place(mapDefaults)
    return { map, hud: [...place(hudDefaults), ...place(tabs.filter((n) => !removedDefaults.includes(n)))] }
  }
  // a tab named on both sides is under the map
  const map = place(split(kept.map))
  const hud = place(split(kept.hud))
  const off = new Set([...split(kept.removed), ...removedDefaults])
  for (const name of place(tabs.filter((n) => !off.has(n)))) (mapDefaults.includes(name) ? map : hud).push(name)
  return { hud, map }
}
