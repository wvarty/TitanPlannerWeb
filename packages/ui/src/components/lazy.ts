import { createElement, useLayoutEffect, useState, type ComponentType } from 'react'

type Load = () => Promise<void>
const loads = new WeakMap<object, Load>()

/**
 * A component whose code is loaded when it is first shown, or before by `preload`. Used instead of React's: that one goes through
 * Suspense, which holds back what comes after a fallback for 300 ms, however soon the code is there. This one is drawn at once when
 * its code is there, and as soon as it comes when not.
 */
export function lazy<P extends object>(from: () => Promise<{ default: ComponentType<P> }>): ComponentType<P> {
  let View: ComponentType<P> | undefined
  let coming: Promise<void> | undefined
  const load: Load = () => coming ??= from().then((m) => { View = m.default }, (e: unknown) => {
    coming = undefined // "Open it again" tries again
    throw e
  })
  function Lazy(props: P) {
    const [state, setState] = useState<{ error?: unknown; here: boolean }>({ here: View !== undefined })
    useLayoutEffect(() => {
      if (state.here) return
      let on = true
      load().then(() => { if (on) setState({ here: true }) }, (error: unknown) => { if (on) setState({ here: false, error }) })
      return () => { on = false }
    }, [state.here])
    if (state.error !== undefined) throw state.error // for the ErrorBoundary around it
    return View ? createElement(View, props) : null
  }
  loads.set(Lazy, load)
  return Lazy
}

const queue: Load[] = []
let busy = false
const next = () => {
  const load = queue.shift()
  busy = load !== undefined
  if (load) requestIdleCallback(() => void load().catch(() => undefined).then(next), { timeout: 2000 })
}
/** Gets the code of these in moments with nothing else to do, one after another, so that they open at once. Nothing of them runs. */
export function preload(views: readonly object[]): void {
  for (const v of views) {
    const load = loads.get(v)
    if (load) queue.push(load)
  }
  if (!busy) next()
}
