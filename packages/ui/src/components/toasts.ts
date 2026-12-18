import { create } from 'zustand'

export interface ToastOptions {
  tone?: 'info' | 'success' | 'caution' | 'error'
  title: string
  text?: string | undefined
  /** one thing to do about it: "Turn off" */
  action?: { label: string; run(): void }
  /** ms it stays; errors and cautions stay longer */
  duration?: number
  /** a toast with the same key is replaced, not joined */
  key?: string
}
export interface ShownToast extends ToastOptions { id: number }
export const useToasts = create<{ toasts: ShownToast[] }>(() => ({ toasts: [] }))
let next = 1

export function dismissToast(id: number): void {
  useToasts.setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }))
}
/** A short notice at the bottom right. For what must be answered, see `confirm` and `showError`. */
export function toast(options: ToastOptions): () => void {
  const id = next++
  useToasts.setState((s) => ({ toasts: [...s.toasts.filter((t) => options.key === undefined || t.key !== options.key), { ...options, id }].slice(-5) }))
  setTimeout(() => dismissToast(id), options.duration ?? (options.tone === 'caution' || options.tone === 'error' ? 8000 : 4000))
  return () => dismissToast(id)
}
