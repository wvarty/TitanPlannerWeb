import type { HostContext } from './feature.ts'

const running = new WeakMap<HostContext, number>()
/** Work that leaves a board, radio or module without firmware when it is cut short. The rest of the app is told: event `firmwareBusy`. */
export async function flashing<T>(ctx: HostContext, work: () => Promise<T>): Promise<T> {
  const count = (by: 1 | -1) => {
    const n = (running.get(ctx) ?? 0) + by
    running.set(ctx, n)
    return n
  }
  if (count(1) === 1) ctx.emit('firmwareBusy', true)
  try {
    return await work()
  } finally {
    if (count(-1) === 0) ctx.emit('firmwareBusy', false)
  }
}
