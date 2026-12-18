/**
 * The version in a vehicle's text, "ArduCopter V4.6.0 (3fc7011a)", as TP's numbers: 4.6.0; a release candidate's as a fourth,
 * any other word's as 255, a letter's as 1 for a. Undefined where there is none. TP VersionDetection.cs GetVersion, which
 * throws on a letter, as it looks at the wrong group.
 */
export function versionOf(text: string): string | undefined {
  const m = /([0-9]+)\.([0-9]+)((?:\.[0-9]+|-rc[0-9]+|[a-z]{2,20}|[a-z])*)/.exec(text)
  if (!m) return undefined
  const part: Partial<Record<'patch' | 'rc' | 'word' | 'letter', string>> = {}
  for (const [piece] of m[3]!.matchAll(/\.[0-9]+|-rc[0-9]+|[a-z]{2,20}|[a-z]/g)) {
    if (piece.startsWith('.')) part.patch = piece.slice(1)
    else if (piece.startsWith('-rc')) part.rc = piece.slice(3)
    else if (piece.length > 1) part.word = '255'
    else part.letter = `${piece.charCodeAt(0) - 0x60}`
  }
  return [m[1], m[2], part.patch, part.rc, part.word, part.letter].filter((p) => p !== undefined).map(Number).join('.')
}
/** Less than 0 where `a` is the older. */
export function compareVersions(a: string, b: string): number {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number)) as [number[], number[]]
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? -1) - (y[i] ?? -1)
    if (d) return d
  }
  return 0
}
