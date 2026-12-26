import { Children, useSyncExternalStore, type ReactNode } from 'react'
import { language, onLanguage, t } from '@tgcs/i18n'

/** Translates what the shared components show, and renders them again when another language is chosen. */
export interface Translate { (text: string): string; (text: string | undefined): string | undefined; (text: ReactNode): ReactNode }
const word = (x: string): string => {
  const to = t(x)
  return to === x ? x : `${/^\s*/.exec(x)![0]}${to}${/\s*$/.exec(x)![0]}`
}
const translate = ((x: ReactNode) => {
  if (typeof x === 'string') return word(x)
  // an icon and a text. Untouched when nothing in it has a translation, so that English renders exactly as before
  if (Array.isArray(x) && x.some((c) => typeof c === 'string' && word(c) !== c)) return Children.map(x, (c: ReactNode) => (typeof c === 'string' ? word(c) : c))
  return x
}) as Translate
export function useT(): Translate {
  useSyncExternalStore(onLanguage, language, language)
  return translate
}
