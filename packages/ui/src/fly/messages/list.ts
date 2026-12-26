import type { StatusMessage } from '@tgcs/core/api/link.ts'

export const ROW = 27
export const same = (a: StatusMessage, b: StatusMessage): boolean => a.time === b.time && a.severity === b.severity && a.text === b.text

/** The messages after the one the list was cleared at. If that one has gone, all of them are newer. TP MessagesList.UpdateMessages. */
export function afterClear(messages: readonly StatusMessage[], cleared: StatusMessage | undefined): readonly StatusMessage[] {
  if (!cleared) return messages
  const at = messages.findLastIndex((m) => same(m, cleared))
  return at < 0 ? messages : messages.slice(at + 1)
}

/**
 * Where to scroll to when messages have come in. The newest is on top, so at the top the list follows; further down
 * the same messages stay in sight. `before` and `after` are oldest first.
 */
export function keepPlace(top: number, before: readonly StatusMessage[], after: readonly StatusMessage[]): number {
  const newest = before.at(-1)
  if (top < 1 || !newest) return top
  const at = after.findLastIndex((m) => same(m, newest))
  // another list altogether
  return at < 0 ? 0 : top + (after.length - 1 - at) * ROW
}

const NAMES = ['EMERG', 'ALERT', 'CRIT', 'ERROR', 'WARN', 'NOTICE', 'INFO', 'DEBUG']
const two = (n: number) => String(n).padStart(2, '0')
export function clock(time: number): string {
  const d = new Date(time)
  return `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`
}
/** A message as "Copy Message" puts it on the clipboard. */
export const asText = (m: StatusMessage): string => `[${clock(m.time)}] [${NAMES[m.severity] ?? 'INFO'}] ${m.text}`
