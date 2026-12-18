/** The radios there are, and which firmware is for which. TP Radio/Uploader.cs Board and Frequency; SikRadio/RFD900.cs. */

export const SikBoard = {
  RF50: 0x4d, HM_TRP: 0x4e, RFD900: 0x42, RFD900A: 0x43, HB1060: 0x50,
  RFD900U: 0x81, RFD900P: 0x82, RFD900X: 0x83, RFD900X2: 0x84, RFD900UX2: 0x85, RFD900UX: 0x88,
} as const
export const boardName = (board: number): string => Object.entries(SikBoard).find(([, b]) => b === board)?.[0].replaceAll('_', '-') ?? `board ${board}`
export const isKnownBoard = (board: number): boolean => Object.values<number>(SikBoard).includes(board)

/** The band a radio is made for, by its code, in MHz. */
const bands: Record<number, number> = { 0x43: 433, 0x47: 470, 0x86: 868, 0x91: 915 }
export const bandOf = (code: number): number | undefined => bands[code]

/** How a radio takes new firmware: in Intel HEX by the SiK bootloader, or whole by XMODEM. */
export type BoardKind = 'sik' | 'xmodem' | 'xmodem-fast'
export const boardKind = (board: number): BoardKind =>
  board === SikBoard.RFD900X || board === SikBoard.RFD900UX ? 'xmodem' : board === SikBoard.RFD900X2 || board === SikBoard.RFD900UX2 ? 'xmodem-fast' : 'sik'
export const firmwareExtensions = (board: number): string[] => ({ sik: ['ihx', 'hex'], xmodem: ['bin'], 'xmodem-fast': ['gbl'] })[boardKind(board)]

/**
 * What a board's own firmware has somewhere in it: its name, from the version it answers ATI with. The names of the first
 * three are in ArduPilot/SiK Firmware/include/board_*.h (BOARD_NAME); TP has the rest.
 */
const tokens: Record<number, readonly string[]> = {
  [SikBoard.RF50]: ['RF50'], [SikBoard.RFD900]: ['RFD900'], [SikBoard.HM_TRP]: ['HM-TRP'], [SikBoard.HB1060]: ['HB1060'],
  [SikBoard.RFD900A]: ['RFD900A'], [SikBoard.RFD900P]: ['RFD900P'], [SikBoard.RFD900U]: ['RFD900U'],
  [SikBoard.RFD900X]: ['RFD900x', 'RFD900X'], [SikBoard.RFD900UX]: ['RFD900ux', 'RFD900UX'],
}
const isLetter = (b: number | undefined): boolean => b !== undefined && ((b >= 48 && b <= 57) || (b >= 65 && b <= 90) || (b >= 97 && b <= 122))

/** Whether the text is in there. `whole`: not as the start of a longer name, as RFD900 is in RFD900A. */
export function contains(data: Uint8Array, text: string, whole = false): boolean {
  const t = Uint8Array.from(text, (c) => c.charCodeAt(0))
  for (let i = data.indexOf(t[0]!); i >= 0; i = data.indexOf(t[0]!, i + 1)) {
    if (t.every((b, n) => data[i + n] === b) && !(whole && isLetter(data[i + t.length]))) return true
  }
  return false
}
/** Why this firmware is not for that board, or undefined when it is. TP CheckFirmwareOK and IsDINIO. */
export function firmwareError(board: number, name: string, data: readonly Uint8Array[], dinio = false): string | undefined {
  if (dinio && !name.includes('DINIO')) return `The radio has DINIO firmware, so it needs a file with DINIO in its name, which ${name} doesn't have.`
  const names = tokens[board]
  if (!names || names.some((t) => data.some((d) => contains(d, t, board === SikBoard.RFD900)))) return undefined
  return `${name} isn't firmware for this radio, which is a ${boardName(board)}. Nothing was written.`
}
/** Firmware that keeps to its country's rules, the only kind a radio that is locked to one may have. TP IsFirmwareCertified. */
export const isCertified = (data: Uint8Array): boolean => contains(data, 'HastaLaVistaBaby')

/** TP RFD900xuxRevN.TCountry */
const countries: Record<number, string> = { 1: 'AU', 2: 'NZ', 3: 'US', 4: 'EU', 5: 'PRC', 6: 'Ins', 8: 'India' }
export const countryName = (code: number): string | undefined => (code === 0 || code === 255 ? undefined : (countries[code] ?? String(code)))
/** The register an X radio has its country lock in. */
export const countryRegister = (board: number): number | undefined => ({ sik: undefined, xmodem: 32, 'xmodem-fast': 51 })[boardKind(board)]

const ARDUPILOT = 'https://firmware.ardupilot.org/SiK'
const RFDESIGN = 'http://files.rfdesign.com.au/Files/firmware'
/** Where the newest firmware for a board is. TP Sikradio.cs getFirmware. */
export function firmwareUrl(board: number, beta: boolean): string | undefined {
  const kind = beta ? 'beta' : 'stable'
  switch (board) {
    case SikBoard.HM_TRP: return `${ARDUPILOT}/${kind}/radio~hm_trp.ihx`
    case SikBoard.RFD900: return `${ARDUPILOT}/${kind}/radio~rfd900.ihx`
    case SikBoard.RFD900A: return `${ARDUPILOT}/${kind}/radio~rfd900a.ihx`
    case SikBoard.RFD900U: return `${RFDESIGN}/${beta ? 'MPSiK%20V2.6' : 'RFDSiK%20V1.9'}%20rfd900u.ihx`
    case SikBoard.RFD900P: return `${RFDESIGN}/${beta ? 'MPSiK%20V2.6' : 'RFDSiK%20V1.9'}%20rfd900p.ihx`
    case SikBoard.RFD900X: return `${RFDESIGN}/RFDSiK%20V2.60%20rfd900x.bin`
    default: return undefined
  }
}
