/** Whether the official firmware is newer than what a vehicle runs. TP MainV2.cs doConnect, APFirmware.GetReleaseNewest, VersionDetection.cs. */
import type { FirmwareInfo } from './manifest.ts'

/**
 * TP VersionDetection.GetVersion: "4.5.7", "4.6.0-rc2" as 4.6.0.2, "4.7.0-dev" as 4.7.0.255, "3.2a" as 3.2.1. Components that are
 * not there count as below 0, as in .NET's Version. null when there is no version in it.
 */
export function parseVersion(input: string): number[] | null {
  const m = /([0-9]+)\.([0-9]+)((\.([0-9]+)|-rc([0-9]+)|([a-z]{2,20})|([a-z]))*)/.exec(input)
  if (!m) return null
  const v = [Number(m[1]), Number(m[2])]
  // .NET keeps the last capture of a repeated group
  let patch: string | undefined, rc: string | undefined, word: string | undefined, letter: string | undefined
  for (const part of m[3]!.match(/\.[0-9]+|-rc[0-9]+|[a-z]{2,20}|[a-z]/g) ?? []) {
    if (part.startsWith('.')) patch = part.slice(1)
    else if (part.startsWith('-rc')) rc = part.slice(3)
    else if (part.length > 1) word = part
    else letter = part
  }
  if (patch !== undefined) v.push(Number(patch))
  if (rc !== undefined) v.push(Number(rc))
  if (word !== undefined) v.push(255)
  // TP turns a letter into a number by the word's group, which is empty then, and throws; here "a" is 1, "b" 2, as it means to
  if (letter !== undefined) v.push(letter.charCodeAt(0) - 0x60)
  return v.length > 4 ? null : v
}

/** .NET Version.CompareTo: a missing component is below 0 */
export function compareVersion(a: readonly number[], b: readonly number[]): number {
  for (let i = 0; i < 4; i++) {
    const d = (a[i] ?? -1) - (b[i] ?? -1)
    if (d !== 0) return d
  }
  return 0
}

export interface NewerFirmware { vehicleType: string; version: string }

/**
 * The newest OFFICIAL firmware of the vehicle's type, when it is newer than the one it runs. As TP: the first vehicle type of the
 * list, by mav-type, whose name is in the first word of the version string ("ArduCopter V4.5.7 (...)"), and only that one.
 */
export function newerFirmware(list: readonly FirmwareInfo[], versionString: string): NewerFirmware | null {
  const first = (versionString.split(' ')[0] ?? '').toLowerCase()
  const newest = new Map<string, FirmwareInfo>()
  for (const f of list) {
    if (f.release !== 'OFFICIAL') continue
    const was = newest.get(f.mavType), v = parseVersion(f.version)
    if (!was) newest.set(f.mavType, f)
    else if (v && compareVersion(v, parseVersion(was.version) ?? []) > 0) newest.set(f.mavType, f)
  }
  for (const f of newest.values()) {
    if (!f.vehicleType || !first.includes(f.vehicleType.toLowerCase())) continue
    const running = parseVersion(versionString), offered = parseVersion(f.version)
    if (!running || !offered) return null
    return compareVersion(offered, running) > 0 ? { vehicleType: f.vehicleType, version: f.version } : null
  }
  return null
}
