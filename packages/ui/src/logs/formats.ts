/** What logs can be turned into, in TP's words. TP FlightData.cs (the Logs tab's Tools), temp.Layout.cs, Log/MavlinkLog.cs. */
import { create } from 'zustand'
import type { LogFormatName } from '@tgcs/core/api/services-logs.ts'

export interface Format { to: LogFormatName; label: string; text: string; /** which logs it is made of */ of: readonly string[] }
const BIN = ['bin'], FLASH = ['bin', 'log'], ALL = ['bin', 'log', 'tlog', 'ulg']
export const formats: readonly Format[] = [
  { to: 'kmz', label: 'KML', text: 'The flight for Google Earth, zipped (.kmz)', of: ALL },
  { to: 'gpx', label: 'GPX', text: 'The track for other maps', of: ALL },
  { to: 'csv', label: 'CSV', text: 'The messages as text for a spreadsheet', of: ALL },
  { to: 'log', label: '.bin to .log', text: 'The same log as text', of: BIN },
  { to: 'mat', label: 'MATLAB', text: 'A MATLAB file', of: ALL },
  { to: 'param', label: 'Parameters', text: 'The parameters in the log', of: ALL },
  { to: 'waypoints', label: 'Waypoints', text: 'Each mission in the log, and the rally points', of: ALL },
  { to: 'anonymous', label: 'Anonymize Log', text: 'A copy with its positions moved by an unknown distance (beta)', of: FLASH },
  { to: 'split', label: 'Split DataFlash Log', text: 'The log in pieces', of: BIN },
  { to: 'dashware', label: 'DashWare Export', text: 'A DashWare file', of: FLASH },
  { to: 'rtcm', label: 'Extract RTCM', text: 'The RTCM corrections a telemetry log has', of: ['tlog'] },
  { to: 'rinex', label: 'RINEX', text: 'The raw GPS data in the log', of: FLASH },
  { to: 'files', label: 'Export Files', text: 'The files a log carries, such as scripts', of: BIN },
]
export const formatOf = (to: LogFormatName): Format => formats.find((f) => f.to === to)!
const ending = (path: string) => /\.([^.\\/]+)$/.exec(path)?.[1]?.toLowerCase() ?? ''
export const takes = (f: Format, path: string): boolean => f.of.includes(ending(path))

export const useConvert = create<{ paths: readonly string[]; to: LogFormatName }>(() => ({ paths: [], to: 'kmz' }))
