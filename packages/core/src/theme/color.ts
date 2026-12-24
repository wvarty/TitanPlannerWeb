/** Colors of 0 to 255, by .NET's names for them (TP's tiles and mission styles are saved with those), as #RGB, or with an opacity. */
export type Rgb = readonly [number, number, number]

const names = 'aliceblue f0f8ff antiquewhite faebd7 aqua 00ffff aquamarine 7fffd4 azure f0ffff beige f5f5dc bisque ffe4c4 black 000000 blanchedalmond ffebcd blue 0000ff blueviolet 8a2be2 brown a52a2a burlywood deb887 cadetblue 5f9ea0 chartreuse 7fff00 chocolate d2691e coral ff7f50 cornflowerblue 6495ed cornsilk fff8dc crimson dc143c cyan 00ffff darkblue 00008b darkcyan 008b8b darkgoldenrod b8860b darkgray a9a9a9 darkgreen 006400 darkkhaki bdb76b darkmagenta 8b008b darkolivegreen 556b2f darkorange ff8c00 darkorchid 9932cc darkred 8b0000 darksalmon e9967a darkseagreen 8fbc8b darkslateblue 483d8b darkslategray 2f4f4f darkturquoise 00ced1 darkviolet 9400d3 deeppink ff1493 deepskyblue 00bfff dimgray 696969 dodgerblue 1e90ff firebrick b22222 floralwhite fffaf0 forestgreen 228b22 fuchsia ff00ff gainsboro dcdcdc ghostwhite f8f8ff gold ffd700 goldenrod daa520 gray 808080 green 008000 greenyellow adff2f honeydew f0fff0 hotpink ff69b4 indianred cd5c5c indigo 4b0082 ivory fffff0 khaki f0e68c lavender e6e6fa lavenderblush fff0f5 lawngreen 7cfc00 lemonchiffon fffacd lightblue add8e6 lightcoral f08080 lightcyan e0ffff lightgoldenrodyellow fafad2 lightgray d3d3d3 lightgreen 90ee90 lightpink ffb6c1 lightsalmon ffa07a lightseagreen 20b2aa lightskyblue 87cefa lightslategray 778899 lightsteelblue b0c4de lightyellow ffffe0 lime 00ff00 limegreen 32cd32 linen faf0e6 magenta ff00ff maroon 800000 mediumaquamarine 66cdaa mediumblue 0000cd mediumorchid ba55d3 mediumpurple 9370db mediumseagreen 3cb371 mediumslateblue 7b68ee mediumspringgreen 00fa9a mediumturquoise 48d1cc mediumvioletred c71585 midnightblue 191970 mintcream f5fffa mistyrose ffe4e1 moccasin ffe4b5 navajowhite ffdead navy 000080 oldlace fdf5e6 olive 808000 olivedrab 6b8e23 orange ffa500 orangered ff4500 orchid da70d6 palegoldenrod eee8aa palegreen 98fb98 paleturquoise afeeee palevioletred db7093 papayawhip ffefd5 peachpuff ffdab9 peru cd853f pink ffc0cb plum dda0dd powderblue b0e0e6 purple 800080 red ff0000 rosybrown bc8f8f royalblue 4169e1 saddlebrown 8b4513 salmon fa8072 sandybrown f4a460 seagreen 2e8b57 seashell fff5ee sienna a0522d silver c0c0c0 skyblue 87ceeb slateblue 6a5acd slategray 708090 snow fffafa springgreen 00ff7f steelblue 4682b4 tan d2b48c teal 008080 thistle d8bfd8 tomato ff6347 turquoise 40e0d0 violet ee82ee wheat f5deb3 white ffffff whitesmoke f5f5f5 yellow ffff00 yellowgreen 9acd32 '
  // the system's own, as ColorTranslator writes them, in Windows' standard colors
  + 'activeborder b4b4b4 activecaption 99b4d1 captiontext 000000 appworkspace ababab background 000000 buttonface f0f0f0 buttonhighlight ffffff buttonshadow a0a0a0 buttontext 000000 threeddarkshadow 696969 graytext 6d6d6d highlight 0078d7 highlighttext ffffff inactivecaption bfcddb inactivecaptiontext 000000 infobackground ffffe1 infotext 000000 menu f0f0f0 menutext 000000 scrollbar c8c8c8 threedface f0f0f0 window ffffff windowframe 646464 windowtext 000000'
let known: ReadonlyMap<string, string> | undefined
const table = (): ReadonlyMap<string, string> => (known ??= new Map(names.split(' ').flatMap((n, i, all) => (i % 2 ? [] : [[n, all[i + 1]!] as const]))))

/** A color by its name or as #RGB or #RRGGBB: .NET ColorTranslator.FromHtml. */
export function readColor(text: string): Rgb | undefined {
  const t = text.trim().toLowerCase().replace('grey', 'gray')
  const hex = table().get(t) ?? /^(?:#|0x)([\da-f]{6}|[\da-f]{3})$/.exec(t)?.[1]
  if (!hex) return undefined
  const long = hex.length === 3 ? hex.replaceAll(/./g, '$&$&') : hex
  return [0, 2, 4].map((i) => Number.parseInt(long.slice(i, i + 2), 16)) as unknown as Rgb
}
/** A color as a theme's file can have it: a name, #RGB, #RGBA, #RRGGBB, #RRGGBBAA, rgb(), rgba() or transparent. */
export function parseColor(text: string): { rgb: Rgb; alpha: number } | undefined {
  const t = text.trim().toLowerCase()
  if (t === 'transparent') return { rgb: [0, 0, 0], alpha: 0 }
  const long = /^#([\da-f]{3})([\da-f])$|^#([\da-f]{6})([\da-f]{2})$/.exec(t)
  if (long) return { rgb: readColor(`#${long[1] ?? long[3]}`)!, alpha: long[2] ? Number.parseInt(long[2], 16) / 15 : Number.parseInt(long[4]!, 16) / 255 }
  const parts = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+)(%?))?\s*\)$/.exec(t)
  if (parts) {
    const rgb = parts.slice(1, 4).map(Number) as unknown as Rgb, alpha = parts[4] === undefined ? 1 : Number(parts[4]) / (parts[5] ? 100 : 1)
    return rgb.every((v) => v <= 255) && alpha <= 1 ? { rgb, alpha } : undefined
  }
  const rgb = readColor(t)
  return rgb && { rgb, alpha: 1 }
}
/** The same color with another opacity. One that can't be read stays as it is. */
export function withAlpha(color: string, alpha: number): string {
  const c = parseColor(color)
  return c ? `rgba(${c.rgb.join(',')},${Number(alpha.toFixed(4))})` : color
}
export const hex = (c: Rgb): string => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('').toUpperCase()}`
/** TP LogStyle.Blend */
export const blend = (from: Rgb, to: Rgb, amount: number): Rgb => from.map((v, i) => Math.round(v + (to[i]! - v) * amount)) as unknown as Rgb
/** 0 to 255, as TP weighs it (ThemeManager.cs IsDarkTheme) */
export const brightness = ([r, g, b]: Rgb): number => 0.299 * r + 0.587 * g + 0.114 * b

const linear = (v: number) => (v <= 10.31475 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)
const luminance = ([r, g, b]: Rgb): number => 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
/** WCAG's, from 1 to 21 */
export function contrast(a: Rgb, b: Rgb): number {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y) as [number, number]
  return (high + 0.05) / (low + 0.05)
}
/** The color, taken toward `ink` as far as it must be to be read on `back`. */
export function readable(color: Rgb, back: Rgb, ink: Rgb, least = 4.5): Rgb {
  for (let t = 0; t < 1; t += 0.05) {
    const c = blend(color, ink, t)
    if (contrast(c, back) >= least) return c
  }
  return ink
}
