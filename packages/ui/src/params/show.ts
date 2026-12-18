import { create } from 'zustand'
import { navigate } from '../shell/navigation.ts'

export const useWanted = create<{ name: string | undefined; search?: string | undefined }>(() => ({ name: undefined }))
/** Opens the Full Parameter List at a parameter. */
export function showParam(name: string): void {
  useWanted.setState({ name })
  navigate('config', 'raw-params')
}
/** Opens it with a search in place. */
export function searchParams(search: string): void {
  useWanted.setState({ search })
  navigate('config', 'raw-params')
}
