import type { Props } from './events.ts'

let send: ((name: string, props: Props) => void) | undefined
export const onTrack = (cb: typeof send): void => void (send = cb)
/** Counts something. Only words of the app's own may be in it, and it is nothing where there are no statistics (index.ts). */
export const track = (name: string, props: Props = {}): void => send?.(name, props)
