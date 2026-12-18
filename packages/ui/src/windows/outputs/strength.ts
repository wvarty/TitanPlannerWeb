/** How hard a passphrase is to guess. TP Controls/AuthKeys.cs Strength. */
export function strength(s: string): number {
  const chars = [...s], len = chars.length
  const count = (re: RegExp, of = chars) => of.filter((c) => re.test(c)).length
  const upper = count(/\p{Lu}/u), lower = count(/\p{Ll}/u), digits = count(/\p{N}/u), symbols = count(/[\p{S}\p{P}]/u)
  return len * 4 + (upper && (len - upper) * 2) + (lower && (len - lower) * 2) + digits * 4 + symbols * 6
    + count(/[\p{S}\p{P}\p{N}]/u, chars.slice(1, -1)) * 2 - (count(/\p{L}/u) === len ? len : 0) - (digits === len ? len : 0)
}
export const strengthText = (s: string): { text: string; tone: string } => {
  if (!s) return { text: '12 or more letters, digits and symbols', tone: 't3' }
  const n = strength(s)
  return n <= 40 ? { text: 'Weak: a longer one with digits is better', tone: 'rd' } : n <= 60 ? { text: 'Good', tone: 'yl' } : { text: 'Strong', tone: 'gn' }
}
