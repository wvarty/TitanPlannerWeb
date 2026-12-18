import { useMemo } from 'react'
import { readSetting, useSetting, writeSetting } from '../stores/settings.ts'

const KEY = 'fav_params'
/** TP Settings.GetList: URL-encoded, with ; between them. */
export const parseFavorites = (text: string): ReadonlySet<string> => new Set(text.split(';').map((s) => decodeURIComponent(s.replaceAll('+', ' '))).filter(Boolean))
export const formatFavorites = (names: Iterable<string>): string => [...new Set(names)].map(encodeURIComponent).join(';')

/** The parameters listed first, in every list of them. */
export function useFavorites(): ReadonlySet<string> {
  const [text] = useSetting(KEY, '')
  return useMemo(() => parseFavorites(text), [text])
}
/** TP's SetList leaves an empty list unsaved, so its last favorite can't be taken away. */
export function setFavorite(name: string, on: boolean): void {
  const now = new Set(parseFavorites(readSetting(KEY, '')))
  if (on) now.add(name)
  else now.delete(name)
  writeSetting(KEY, now.size > 0 ? formatFavorites(now) : null)
}
