import { create } from 'zustand'

/** Controls of the frame whose window belongs to another part of the app. Each shows, or works, once that part has registered it. */
export type ShellAction = 'search' | 'tools' | 'swarm'
export const useShellActions = create<Partial<Record<ShellAction, () => void>>>(() => ({}))
export function registerShellAction(name: ShellAction, run: () => void): () => void {
  useShellActions.setState({ [name]: run })
  return () => useShellActions.setState({ [name]: undefined })
}
