import { useEffect } from 'react'
import { create, type StoreApi, type UseBoundStore } from 'zustand'
import type { Progress } from '@tgcs/core/api/link.ts'
import { ProgressDialog } from '../components/index.ts'
import { ask } from '../components/dialogs.tsx'

interface State extends Progress { over: boolean; canceled: boolean }
function Running({ title, use, onCancel, onOver }: { title: string; use: UseBoundStore<StoreApi<State>>; onCancel(): void; onOver(): void }) {
  const { percent, text, over, canceled } = use()
  useEffect(() => {
    if (over) onOver()
  }, [over, onOver])
  return <ProgressDialog title={title} percent={percent} text={canceled ? 'Canceling...' : text} onCancel={onCancel} />
}
/** Work behind a window with how far it is and a way to stop it. One that is over in a moment shows none. */
export async function withProgress<T>(title: string, run: (signal: AbortSignal, progress: (p: Progress) => void) => Promise<T>, after = 400): Promise<T> {
  const stop = new AbortController()
  const use = create<State>(() => ({ percent: -1, text: '', over: false, canceled: false }))
  const cancel = () => {
    stop.abort()
    use.setState({ canceled: true })
  }
  const timer = setTimeout(() => void ask<void>((done) => <Running title={title} use={use} onCancel={cancel} onOver={() => done()} />), after)
  try {
    return await run(stop.signal, (p) => use.setState(p))
  } finally {
    clearTimeout(timer)
    use.setState({ over: true })
  }
}
export const isCancel = (e: unknown): boolean => e instanceof Error && e.name === 'AbortError'
