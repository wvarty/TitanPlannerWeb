import { useEffect, useRef } from 'react'

/** "F2", "Ctrl+Shift+L". Ctrl is Cmd on macOS. */
export interface Shortcut { keys: string; description: string }
const active = new Map<symbol, Shortcut & { run(): void }>()
export const mac = typeof navigator !== 'undefined' && navigator.platform.startsWith('Mac')
export const windows = typeof navigator !== 'undefined' && navigator.platform.startsWith('Win')
/** What is registered now, for HELP and the Planner page. */
export const shortcuts = (): Shortcut[] => [...active.values()].map(({ keys, description }) => ({ keys, description }))

export interface KeyLike { key: string; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean; code: string }
export function matches(keys: string, e: KeyLike, onMac = mac): boolean {
  const parts = keys.split('+')
  const key = parts.pop() ?? ''
  const ctrl = onMac ? e.metaKey : e.ctrlKey
  if (parts.includes('Ctrl') !== ctrl || parts.includes('Shift') !== e.shiftKey || parts.includes('Alt') !== e.altKey) return false
  // Alt gives another letter on macOS, and Shift a capital
  return e.key.toLowerCase() === key.toLowerCase() || e.code === `Key${key.toUpperCase()}` || e.code === `Digit${key}`
}
const editing = new Set(['a', 'c', 'v', 'x', 'y', 'z'])

if (typeof window !== 'undefined') window.addEventListener('keydown', (e) => {
  if (e.defaultPrevented || e.repeat || document.querySelector('dialog:modal')) return
  const inText = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement
  const held = e.ctrlKey || e.metaKey || e.altKey
  // what a text field does with the key comes first
  if (inText && !/^F\d+$/.test(e.key) && (!held || editing.has(e.key.toLowerCase()))) return
  // the last one registered wins: PLAN's Ctrl+Z over the global one
  const hit = [...active.values()].reverse().find((s) => matches(s.keys, e))
  if (!hit) return
  e.preventDefault()
  hit.run()
})

/** A key while the component is shown. TP's keys are in spec/docs/06-screens.md, section 8. */
export function useShortcut(keys: string, description: string, run: () => void): void {
  const latest = useRef(run)
  useEffect(() => {
    latest.current = run
  })
  useEffect(() => {
    const id = Symbol(keys)
    active.set(id, { keys, description, run: () => latest.current() })
    return () => void active.delete(id)
  }, [keys, description])
}
