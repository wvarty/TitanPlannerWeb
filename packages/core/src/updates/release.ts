/** What a release says of itself: version.txt, ChangeLog.txt and checksums.txt. TP Update.cs, UpdateNotice.cs, UpdateDownload.cs */

/** Numbers between dots, as many as it has; a "-beta" behind them counts as before the same numbers without it. */
export function compareVersions(a: string, b: string): number {
  const read = (v: string) => /^v?(\d+(?:\.\d+)*)(-.+)?$/.exec(v.trim())
  const [x, y] = [read(a), read(b)]
  if (!x || !y) throw new Error(`Not a version: ${x ? b : a}`)
  const [p, q] = [x[1]!.split('.').map(Number), y[1]!.split('.').map(Number)]
  for (let i = 0; i < Math.max(p.length, q.length); i++) {
    const d = (p[i] ?? 0) - (q[i] ?? 0)
    if (d) return Math.sign(d)
  }
  return x[2] === y[2] ? 0 : !x[2] ? 1 : !y[2] ? -1 : x[2] < y[2] ? -1 : 1
}
export const isVersion = (text: string): boolean => /^v?\d+(\.\d+){1,3}(-[\w.-]+)?$/.test(text)

/** UpdateNotice.ParseChangeLog: the newest changes first, of this project, or of the one it comes from when it has none. */
export function parseChangeLog(text: string | null | undefined, count: number): string[] {
  const sections: string[][] = []
  let section: string[] | undefined
  for (const line of (text ?? '').split(/\r?\n/)) {
    if (!line.startsWith('* ')) {
      section = undefined
      continue
    }
    if (!section) sections.push((section = []))
    // the cap's "...and 12 more" isn't a change
    if (!line.startsWith('* ...and ')) section.push(line.slice(2).replace(/\s*\([0-9a-f]{7,40}\)\s*$/, ''))
  }
  return (sections.find((s) => s.length) ?? []).toReversed().slice(0, count)
}

/** sha256sum's lines, by file name. */
export const parseChecksums = (text: string): Map<string, string> =>
  new Map([...text.matchAll(/^([0-9a-f]{64}) [ *](?:.*\/)?([^/\r\n]+?)\r?$/gim)].map(([, hash, name]) => [name!, hash!.toLowerCase()]))

/** The app's own code without Electron, for an installed copy whose `shell` is the one it was made with: apps/desktop/src/main/code.ts */
export const codeName = (version: string, platform: string, arch: string, shell: string): string => `TitanGCS-${version}-${{ darwin: 'mac', win32: 'win' }[platform] ?? platform}-${arch}-code-${shell}.br`
export const codeFor = (names: Iterable<string>, platform: string, arch: string, shell: string): string | undefined => [...names].find((n) => n.endsWith(codeName('', platform, arch, shell).slice('TitanGCS-'.length)))

/** The file an installed copy is updated with. */
export function packageFor(names: Iterable<string>, platform: string, arch: string): string | undefined {
  const all = [...names]
  if (platform === 'win32') return all.find((n) => /setup.*\.exe$/i.test(n))
  if (platform === 'linux') return all.find((n) => /\.AppImage$/i.test(n))
  if (platform === 'darwin') return all.find((n) => /mac.*\.zip$/i.test(n) && n.includes('arm64') === (arch === 'arm64'))
  return undefined
}
