/** Where a card is dropped among others of any height: `boxes` are their places before the drag, which nothing that moves aside changes. */
export interface Box { start: number; size: number }
const middle = (b: Box): number => b.start + b.size / 2

/** The index the card at `from` takes, moved down by so many pixels: it passes another once its edge is past that one's middle. */
export function dropIndex(boxes: readonly Box[], from: number, by: number): number {
  const held = boxes[from]
  if (!held) return from
  const top = held.start + by, bottom = top + held.size
  let to = from
  while (to + 1 < boxes.length && bottom > middle(boxes[to + 1]!)) to++
  if (to === from) while (to > 0 && top < middle(boxes[to - 1]!)) to--
  return to
}
/** How far the card at `index` moves aside while the one from `from` is over `to`; `room` is that one's height and the gap. */
export const aside = (index: number, from: number, to: number, room: number): number =>
  index > from && index <= to ? -room : index < from && index >= to ? room : 0
