import { createElement } from 'react'
import { create } from 'zustand'
import type { Progress } from '@tgcs/core/api/link.ts'
import { ask } from '../../components/dialogs.tsx'
import { ProgressDialog, showError } from '../../components/index.ts'

/** Shows how far it is, until it is done or canceled; undefined then. What goes wrong is told. `sure`: it can't be canceled once this says so. */
export async function working<T>(title: string, work: (o: { signal: AbortSignal; onProgress: (p: Progress) => void }) => Promise<T>, sure?: (p: Progress) => boolean): Promise<T | undefined> {
  const stop = new AbortController()
  const progress = create<Progress>(() => ({ percent: -1, text: '' }))
  const Shown = () => {
    const p = progress()
    return createElement(ProgressDialog, { title, ...p, ...(!sure?.(p) && { onCancel: () => stop.abort() }) })
  }
  let close: () => void = () => undefined
  void ask<void>((done) => {
    close = () => done()
    return createElement(Shown)
  })
  try {
    return await work({ signal: stop.signal, onProgress: (p) => progress.setState(p) })
  } catch (e) {
    close()
    if (!stop.signal.aborted) await showError(title, e)
    return undefined
  } finally {
    close()
  }
}
