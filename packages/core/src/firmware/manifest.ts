/** ArduPilot's list of its firmware. TP ExtLibs/ArduPilot/APFirmware.cs, FirmwareFilter.cs, ConfigFirmwareManifest.cs. */

export const MANIFEST_URL = 'https://firmware.ardupilot.org/manifest.json.gz'
/** CubePilot's peripherals, which TP adds to it */
export const CUBEPILOT_URL = 'https://raw.githubusercontent.com/CubePilot/periph-manifest/main/manifest.json'

export interface FirmwareInfo {
  url: string
  /** "CubeOrangePlus" */
  platform: string
  /** "Copter", "FIXED_WING": the manifest's mav-type */
  mavType: string
  /** "OFFICIAL", "BETA", "DEV", "STABLE-4.5.7" */
  release: string
  /** "4.7.3" */
  version: string
  format: string
  /** 0 when the list doesn't say, as for every format but .apj and .px4 */
  boardId: number
  /** "0x2dae/0x1058" */
  usbIds: string[]
  /** "CubeOrangePlus-BL": what the board calls itself on USB while in its bootloader */
  bootloaders: string[]
  /** of firmware for CAN nodes, which know their own */
  git?: string
  /** "Copter", "Plane": the manifest's vehicletype */
  vehicleType?: string
}
/** What this program can put on a board. The list also has .elf, for debuggers, and .abin, for Linux boards and SD cards. */
export const INSTALLABLE = ['apj', 'px4', 'hex', 'bin'] as const

/** CAN nodes' comes packed too, and isn't for a board on USB. */
const PERIPHERAL = 'CAN_PERIPHERAL'

const strings = (v: unknown): string[] => (Array.isArray(v) ? v : [v]).filter((s): s is string => typeof s === 'string')
const string = (v: unknown): string => (typeof v === 'string' ? v : '')

/** Leaves out entries it can't use rather than refuse the list. Throws when it is no list. */
export function parseManifest(json: string): FirmwareInfo[] {
  const root = JSON.parse(json) as { firmware?: unknown } | null
  if (!Array.isArray(root?.firmware)) throw new Error("This isn't a firmware list.")
  const out: FirmwareInfo[] = []
  for (const e of root.firmware as (Record<string, unknown> | null)[]) {
    const url = string(e?.['url'])
    const format = string(e?.['format']).toLowerCase()
    const can = string(e?.['mav-type']) === PERIPHERAL
    if (!e || !/^https?:\/\//.test(url) || !((INSTALLABLE as readonly string[]).includes(format) || (can && format === 'zip'))) continue
    out.push({
      url, format, platform: string(e['platform']), mavType: string(e['mav-type']), release: string(e['mav-firmware-version-type']), version: string(e['mav-firmware-version']),
      boardId: Number(e['board_id'] ?? 0) || 0, usbIds: strings(e['USBID']), bootloaders: strings(e['bootloader_str']), ...(can && { git: string(e['git-sha']) }),
      ...(typeof e['vehicletype'] === 'string' && { vehicleType: e['vehicletype'] }),
    })
  }
  return out
}

export function compareVersions(a: string, b: string): number {
  const [x, y] = [a.split('.').map(Number), b.split('.').map(Number)]
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0)
    if (d !== 0) return d
  }
  return 0
}

export type Release = 'OFFICIAL' | 'BETA' | 'DEV'
/** The newest version of each vehicle type in a release: what the tiles show. */
export function newest(list: readonly FirmwareInfo[], release: Release): Record<string, string> {
  const out: Record<string, string> = {}
  for (const f of list) {
    if (f.release === release && f.version && (out[f.mavType] === undefined || compareVersions(f.version, out[f.mavType]!) > 0)) out[f.mavType] = f.version
  }
  return out
}

export interface UsbIdentity { vendorId?: string | undefined; productId?: string | undefined; product?: string | undefined }
/**
 * The board types a device on USB can be, by its name and else by its vendor and product; empty when none is known. A name
 * says more: many boards share ArduPilot's own ids.
 */
export function boardIds(list: readonly FirmwareInfo[], device: UsbIdentity): number[] {
  const name = device.product?.toLowerCase()
  const ids = new Set<number>()
  if (name) {
    // a board with two processors lists a firmware for each: fmuv3primary, fmuv3secondary
    const names = [name, name.replace('-bl', 'secondary'), name.replace('-bl', 'primary'), `${name}primary`, `${name}secondary`]
    for (const f of list) {
      if (f.boardId === 0) continue
      const platform = f.platform.toLowerCase()
      if (names.includes(platform) || platform.replace('primary', 'secondary') === name || f.bootloaders.some((b) => b.toLowerCase() === name)) ids.add(f.boardId)
    }
  }
  if (ids.size === 0 && device.vendorId && device.productId) {
    const id = `0x${device.vendorId}/0x${device.productId}`.toLowerCase()
    for (const f of list) if (f.boardId !== 0 && f.usbIds.some((u) => u.toLowerCase().includes(id))) ids.add(f.boardId)
  }
  return [...ids]
}

/** "CubeOrange" of "CubeOrange-BL", when the list has a firmware for it under that name. */
export function platformOf(list: readonly FirmwareInfo[], product: string | undefined): string | undefined {
  const name = product?.replace(/-BL$/i, '').toLowerCase()
  return name ? list.find((f) => f.platform.toLowerCase() === name)?.platform : undefined
}

export const FACETS = ['mavType', 'release', 'platform', 'version', 'format', 'usbId', 'boardId', 'bootloader'] as const
export type Facet = (typeof FACETS)[number]
export type Selection = Partial<Record<Facet, string>>

function valuesOf(f: FirmwareInfo, facet: Facet): readonly string[] {
  switch (facet) {
    case 'usbId': return f.usbIds
    case 'bootloader': return f.bootloaders
    case 'boardId': return [String(f.boardId)]
    default: return [f[facet]]
  }
}
const chosen = (s: Selection): [Facet, string][] => FACETS.flatMap((f) => (s[f] ? [[f, s[f]] as [Facet, string]] : []))
export function matches(list: readonly FirmwareInfo[], selection: Selection): FirmwareInfo[] {
  const on = chosen(selection)
  return list.filter((f) => on.every(([facet, value]) => valuesOf(f, facet).includes(value)))
}
/** The values a facet can still take given the choices in the others, so that its own can be changed. */
export function optionsOf(list: readonly FirmwareInfo[], selection: Selection, facet: Facet): string[] {
  const found = new Set(matches(list, { ...selection, [facet]: undefined }).flatMap((f) => valuesOf(f, facet)))
  found.delete('')
  const all = [...found]
  if (facet === 'boardId') return all.sort((a, b) => Number(a) - Number(b))
  const isVersion = (v: string) => /^\d+(\.\d+)+$/.test(v)
  if (facet === 'version') return all.sort((a, b) => Number(isVersion(b)) - Number(isVersion(a)) || (isVersion(a) ? compareVersions(a, b) : a < b ? -1 : 1))
  return all.sort((a, b) => (a.toLowerCase() < b.toLowerCase() ? -1 : a.toLowerCase() > b.toLowerCase() ? 1 : a < b ? -1 : 1))
}

export interface CanNodeFirmware { name: string; major: number; minor: number; commit: string | undefined }
/** The firmware for a CAN node, by its name. `newer`: only one that isn't what it has. TP ConfigDroneCAN.cs DownloadFirmware, CheckSingleIDForUpdate; the newest of them, where TP takes the first in the list. */
export function canNodeFirmware(list: readonly FirmwareInfo[], node: CanNodeFirmware, release: 'OFFICIAL' | 'BETA', newer: boolean): FirmwareInfo | undefined {
  const version = `${node.major}.${node.minor}`
  if (newer && (node.major === 0 && node.minor === 0)) return undefined
  return list.filter((f) => f.mavType === PERIPHERAL && f.release === release && (f.format === 'bin' || f.format === 'zip') && f.platform && node.name.endsWith(f.platform)
    && (!newer || (compareVersions(f.version, version) >= 0 && !(node.commit && f.git?.toLowerCase().startsWith(node.commit.toLowerCase())))))
    .reduce<FirmwareInfo | undefined>((best, f) => (best && compareVersions(best.version, f.version) >= 0 ? best : f), undefined)
}
