/** The longest round length that fits in `room` pixels. */
export function scaleBar(metersPerPixel: number, feet: boolean, room = 110): { width: number; text: string } {
  const unit = feet ? 0.3048 : 1
  const longest = (metersPerPixel * room) / unit
  const [size, name] = feet ? (longest >= 5280 ? [5280, 'mi'] : [1, 'ft']) : longest >= 1000 ? [1000, 'km'] : [1, 'm']
  const n = longest / size
  const ten = 10 ** Math.floor(Math.log10(n))
  const round = [5, 2, 1].map((k) => k * ten).find((v) => v <= n) ?? ten
  return { width: (round * size * unit) / metersPerPixel, text: `${Number(round.toPrecision(3))} ${name}` }
}
