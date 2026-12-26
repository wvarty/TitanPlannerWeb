import { Suspense, type ReactNode } from 'react'
import { create } from 'zustand'
import { Dialog, RAISE } from '../components/Dialog.tsx'
import { idOf, named } from '../analytics/events.ts'
import { track } from '../analytics/track.ts'
import { inBrowser } from '../stores/browser.ts'
import { desktop } from '../stores/clients.ts'
import { ErrorBoundary } from '../shell/ErrorBoundary.tsx'
import { appWindows, inOwnWindow, popOutWindow, type AppWindow } from './registry.ts'

interface Open { id: string; at: { x: number; y: number }; node: ReactNode }
/** The last one is in front. */
const useOpen = create<{ open: readonly Open[]; order: readonly string[] }>(() => ({ open: [], order: [] }))

const front = (id: string) => useOpen.setState((s) => (s.order.at(-1) === id ? s : { order: [...s.order.filter((o) => o !== id), id] }))
/**
 * Shows any window that is not modal. One that is open already comes to the front, back into view wherever it was moved
 * to, as TP's Show() of an open form does. `node` is the whole window, a <Dialog modal={false}>.
 */
export function showNode(id: string, node: (at: { x: number; y: number }) => ReactNode): void {
  const { open } = useOpen.getState()
  if (!open.some((o) => o.id === id)) {
    const n = open.length % 8
    const at = { x: 120 + n * 28, y: 72 + n * 28 }
    useOpen.setState({ open: [...open, { id, at, node: node(at) }] })
  } else document.querySelector(`[data-window="${CSS.escape(id)}"] dialog`)?.dispatchEvent(new Event(RAISE))
  front(id)
}
export const closeWindow = (id: string): void => useOpen.setState((s) => ({ open: s.open.filter((o) => o.id !== id), order: s.order.filter((o) => o !== id) }))
export const isWindowOpen = (id: string): boolean => useOpen.getState().open.some((o) => o.id === id)

/** Opens one of the app's windows (windows/registry.ts), or runs the tool that has none. */
export function showWindow(id: string): void {
  const w = appWindows.find((a) => a.id === id)
  if (!w) throw new Error(`There is no window ${id}`)
  track(named(idOf(id), 'tool_opened'))
  if (w.run) void w.run()
  // In a window of its own where it can be (registry.ts): asked for again, that comes to the front (main's popOut). A browser
  // may make it a tab, so there it opens in the page
  else if (w.popOut && !inBrowser) popOutWindow(w)
  // one that can't, asked for from a window of its own, as the Tools window is: in the app's, not over what asked for it
  else if (inOwnWindow && !inBrowser) desktop.call('window.inMain', { id }).catch(console.error)
  else showNode(id, (at) => <Shown w={w} at={at} />)
}
const Shown = ({ w, at }: { w: AppWindow; at: { x: number; y: number } }) => (
  <Dialog title={w.title} width={w.width ?? 520} modal={false} at={at} onClose={() => closeWindow(w.id)}
    onPopOut={w.popOut && (() => {
      popOutWindow(w)
      closeWindow(w.id)
    })}>
    <ErrorBoundary name={w.title}><Suspense fallback={null}><w.View /></Suspense></ErrorBoundary>
  </Dialog>
)

export function WindowHost() {
  const { open, order } = useOpen()
  return open.map((o) => (
    <div key={o.id} data-window={o.id} style={{ position: 'fixed', inset: 'auto', zIndex: 10 + order.indexOf(o.id) }} onPointerDownCapture={() => front(o.id)}>{o.node}</div>
  ))
}
