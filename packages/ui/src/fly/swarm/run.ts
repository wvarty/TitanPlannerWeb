/** The swarm that flies: its loop is the link host's, and this starts it, shows how it does and stops it. */
import { useEffect } from 'react'
import { create } from 'zustand'
import type { swarmMethods } from '@tgcs/core/api/swarm.ts'
import type { ParamsOf } from '@tgcs/core/rpc/index.ts'
import type { SwarmStatus } from '@tgcs/core/swarm/run.ts'
import { link } from '../../stores/index.ts'

export type SwarmKind = 'formation' | 'path' | 'waypoint'
interface State { kind: SwarmKind | undefined; status: SwarmStatus | undefined; /** why the last one ended, unless somebody stopped it */ ended: string | undefined; written: string[] }
export const useSwarmRun = create<State>(() => ({ kind: undefined, status: undefined, ended: undefined, written: [] }))
let stop: AbortController | undefined

export async function startSwarm(p: ParamsOf<(typeof swarmMethods)['swarm.run']>): Promise<void> {
  const mine = (stop = new AbortController())
  useSwarmRun.setState({ kind: p.kind, status: undefined, ended: undefined, written: [] })
  try {
    const { ended, written } = await link.call('swarm.run', p, { signal: mine.signal, onProgress: (status) => useSwarmRun.setState((s) => ({ status: { ...(s.status?.path ? { path: s.status.path } : {}), ...status } })) })
    useSwarmRun.setState({ ended, written })
  } catch (e) {
    useSwarmRun.setState({ ended: mine.signal.aborted ? 'Stopped. Nothing more is sent.' : e instanceof Error ? e.message : String(e) })
  } finally {
    if (stop === mine) stop = undefined
    useSwarmRun.setState({ kind: undefined })
  }
}
export const stopSwarm = (): void => stop?.abort()
/** Of the window that starts it: closing that stops the swarm, as TP's forms do. */
export function useStopOnClose(kind: SwarmKind): void {
  useEffect(() => () => {
    if (useSwarmRun.getState().kind === kind) stopSwarm()
  }, [kind])
}
