import { createElement, type ComponentType } from 'react'
import { lazy } from '../components/lazy.ts'
import type { LogFormatName } from '@tgcs/core/api/services-logs.ts'
import type { AppWindow } from '../windows/registry.ts'

const Browse = lazy(async () => ({ default: (await import('./LogBrowse.tsx')).LogBrowsePopOut }))
const Dataflash = lazy(() => import('./DataflashLogs.tsx'))
const Remote = lazy(() => import('./RemoteLog.tsx'))
const Index = lazy(() => import('./LogIndex.tsx'))
const later = (load: () => Promise<{ default: ComponentType }>): ComponentType => {
  const View = lazy(load)
  return () => createElement(View)
}
const none = () => null
const big = { width: 'min(1200px, calc(100vw - 120px))', popOut: { width: 1200, height: 800 } }
/** TP has a tool for each thing a log can be turned into: they are one window, opened at it. */
const convert = (to: LogFormatName, title: string, text: string): AppWindow =>
  ({ id: `log-to-${to}`, title, View: none, tool: { group: 'Logs', text, press: 'Pick a log' }, run: async () => (await import('./run.ts')).convertTo(to) })
export const windows: AppWindow[] = [
  { id: 'log-index', title: 'Log Index', width: 'min(1280px, calc(100vw - 120px))', popOut: { width: 1280, height: 800 }, keywords: 'logs folder flights list tlog bin', View: () => createElement(Index), tool: { group: 'Logs', text: 'The logs of the log folder, each with its flight on a map' } },
  { id: 'logbrowse', title: 'Log Browse', width: 'min(1500px, calc(100vw - 120px))', popOut: { width: 1400, height: 900 }, keywords: 'review log graph bin tlog ulog dataflash legacy', View: () => createElement(Browse), tool: { group: 'Logs', text: 'Graph anything a log has, with its map, messages and parameters' } },
  { id: 'dataflash-logs', title: 'Dataflash Logs', width: 620, popOut: { width: 660, height: 640 }, needsVehicle: true, keywords: 'download erase bin vehicle', View: () => createElement('div', { className: 'lw col' }, createElement(Dataflash)), tool: { group: 'Logs', text: "The logs on the vehicle: download or erase them" } },
  { id: 'remote-dataflash', title: 'Remote DataFlash Log', width: 460, needsVehicle: true, keywords: 'stream LOG_BACKEND_TYPE mavlink', View: () => createElement(Remote), tool: { group: 'Logs', text: 'Stream the DataFlash log to this PC', press: 'Start' } },
  { id: 'log-analysis', title: 'Auto Analysis', width: 'min(900px, calc(100vw - 120px))', popOut: { width: 900, height: 760 }, keywords: 'log analyzer check problems vibration', View: later(() => import('./Analysis.tsx')), tool: { group: 'Logs', text: 'Check a log for common problems' } },
  { id: 'log-convert', title: 'Convert Logs', width: 'min(680px, calc(100vw - 120px))', keywords: 'kml kmz gpx csv matlab parameters waypoints rinex export files tlog bin log', View: later(() => import('./Convert.tsx')), tool: { group: 'Logs', text: 'KML, GPX, CSV, MATLAB, text, parameters or waypoints of a log' } },
  convert('split', 'Split DataFlash Log', 'Split a DataFlash log into pieces'),
  convert('anonymous', 'Anonymize Log', 'Copy a log with its positions moved (beta)'),
  convert('rtcm', 'Extract RTCM', 'Extract RTCM corrections from a tlog'),
  convert('dashware', 'DashWare Export', 'Make a DashWare file from a .bin log'),
  { id: 'mag-offsets', title: 'Mag Offsets from Log', width: 480, keywords: 'compass magfit calibration', View: later(() => import('./MagOffsets.tsx')), tool: { group: 'Logs', text: 'Work out compass offsets from a log' } },
  { id: 'ssh-logs', title: 'Download Logs over SSH', desktopOnly: true, width: 560, keywords: 'scp sftp apsync companion', View: later(() => import('./SshLogs.tsx')), tool: { group: 'Logs', text: 'Download logs from APSync by SCP' } },
  { id: 'sort-tlogs', title: 'Sort TLogs', View: none, tool: { group: 'Logs', text: 'Sort the logs of a folder by vehicle type and system ID', press: 'Pick a folder' }, run: async () => (await import('./run.ts')).sortFolder() },
  { id: 'sort-logs', title: 'Re-sort All Logs', View: none, tool: { group: 'Logs', text: 'Re-sort every log in the log folder', press: 'Sort' }, run: async () => (await import('./run.ts')).sortAllLogs() },
  { id: 'fft', title: 'FFT', ...big, keywords: 'vibration frequency spectrum gyro notch filter', View: later(() => import('./Fft.tsx')), tool: { group: 'Developer', text: 'Find the vibration frequencies in a log' } },
  { id: 'spectrogram', title: 'Spectrogram', ...big, keywords: 'vibration frequency fft gyro time', View: later(() => import('./Spectrogram.tsx')), tool: { group: 'Developer', text: 'How the vibration of a flight went over time' } },
]
