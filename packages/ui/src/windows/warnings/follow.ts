/** Gives the link host the warnings to run, and takes the colors they give the readings. */
import './warned.css'
import { create } from 'zustand'
import type { WarningColor } from '@tpn/core/warnings/warnings.ts'
import { link } from '../../stores/clients.ts'
import { onSettings, readSetting } from '../../stores/settings.ts'

const useColors = create<{ key: string | undefined; colors: Record<string, WarningColor> }>(() => ({ key: undefined, colors: {} }))
let listening = false
function listen(): void {
  if (listening) return
  listening = true
  const set = (c: { key?: string | undefined; colors: Record<string, WarningColor> }) => useColors.setState({ key: c.key, colors: c.colors })
  link.on('warningColors', set)
  link.onAttach(() => void link.call('warnings.colors', {}).then(set, () => undefined))
}
/** The background a warning gives a reading now, as CSS; undefined for none. TP FlightData.cs QuickPanelColoring. */
export function useWarningColor(field: string | undefined): string | undefined {
  listen()
  const color = useColors((s) => (field === undefined ? undefined : s.colors[field]))
  return color?.toLowerCase()
}
/** Those of the warnings' colors that take black text: TP's, and LawnGreen, on which white can't be read. */
const pale = new Set(['yellow', 'gold', 'goldenrod', 'lawngreen'])
export const isPale = (color: string | undefined): boolean => color !== undefined && pale.has(color)
/** The main window does this. */
export function followWarnings(): void {
  let sent = ''
  const send = () => {
    const now = { xml: readSetting('warnings.xml', ''), distunits: readSetting('distunits', ''), altunits: readSetting('altunits', ''), speedunits: readSetting('speedunits', '') }
    const text = JSON.stringify(now)
    if (text === sent) return
    sent = text
    link.call('warnings.configure', now).catch((e: unknown) => console.error('The warnings were not taken', e))
  }
  link.onAttach(() => {
    sent = ''
    send()
  })
  onSettings(send)
}
