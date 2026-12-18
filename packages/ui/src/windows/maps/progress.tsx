import { useEffect, useRef, useState } from 'react'
import { ProgressDialog } from '../../components/index.ts'
import { ask } from '../../components/dialogs.tsx'

export interface Work { signal: AbortSignal; onProgress(p: { percent: number; text: string }): void }
type Outcome<T> = { value: T } | { error: unknown }

function Running<T>({ title, run, done }: { title: string; run: (w: Work) => Promise<T>; done(o: Outcome<T>): void }) {
  const [at, setAt] = useState({ percent: -1, text: '' })
  const [abort] = useState(() => new AbortController())
  const started = useRef(false)
  useEffect(() => {
    if (started.current) return
    started.current = true
    run({ signal: abort.signal, onProgress: setAt }).then((value) => done({ value }), (error: unknown) => done({ error }))
  }, [run, done, abort])
  return <ProgressDialog title={title} percent={at.percent} text={abort.signal.aborted ? 'Cancelling…' : at.text} onCancel={() => {
    abort.abort()
    setAt((p) => ({ ...p }))
  }} />
}
/** Long work of the services in a window with its progress and Cancel. */
export async function withProgress<T>(title: string, run: (w: Work) => Promise<T>): Promise<T> {
  const r = await ask<Outcome<T>>((done) => <Running title={title} run={run} done={done} />)
  if ('error' in r) throw r.error
  return r.value
}
