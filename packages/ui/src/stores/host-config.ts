import { loadTiles, SETTING, writeTiles } from '@tgcs/core/dashboard/tiles.ts'
import { plannerUnits } from '@tgcs/core/dashboard/units.ts'
import { create } from 'zustand'
import { inBrowser } from './browser.ts'
import { desktop, link } from './clients.ts'
import { onSettings, readSetting, settingsFrom, writeSetting } from './settings.ts'
import { speechConfigOf } from './speech-config.ts'
import { readUnits } from './units.ts'

/** What the link host needs from the settings, under TP's keys and with TP's defaults (MainV2, ConfigPlanner, MAVLinkInterface). */
function config(logDir: string) {
  const rate = (name: string, hz: number) => Math.trunc(readSetting(`CMB_rate${name}`, hz))
  const gcs = readSetting('gcsid', 255)
  return {
    gcsSysid: Number.isInteger(gcs) && gcs >= 1 && gcs <= 0xffffffff ? gcs : 255,
    ...(logDir && { logDir }),
    rates: { attitude: rate('attitude', 4), position: rate('position', 2), status: rate('status', 2), rc: rate('rc', 2), sensors: rate('sensors', 2) },
    connectTimeout: readSetting('CONNECT_TIMEOUT_SECONDS', 30),
    autoParamCommit: readSetting('autoParamCommit', true),
    severity: readSetting('severity', 4),
    noRcReceiver: readSetting('norcreceiver', false),
  }
}

const tilesNow = () => writeTiles(loadTiles({ ...settingsFrom('dashboardItem'), ...settingsFrom(SETTING) }, plannerUnits(readUnits())))

/** Every message received goes to the Console, until the app closes: TP doesn't keep it either. */
export const useDebugMavlink = create(() => ({ on: false }))

/** Keeps the link host's configuration as the settings have it. The main window does this; the host tells every vehicle. */
export async function configureLinkHost(): Promise<void> {
  const logDir = () => desktop.call('app.info', {}).then((i) => i.logDir, () => '')
  let dir = await logDir()
  const sent: Record<string, unknown> = {}
  // only what changed: new rates ask every vehicle for its streams again
  const changes = <T extends object>(of: string, all: T): Partial<T> | undefined => {
    const changed = Object.entries(all).filter(([k, v]) => {
      const text = JSON.stringify(v)
      return sent[of + k] !== text && ((sent[of + k] = text), true)
    })
    return changed.length ? (Object.fromEntries(changed) as Partial<T>) : undefined
  }
  const failed = (e: unknown) => console.error('The link host was not configured', e)
  const send = () => {
    const host = changes('host.', config(dir))
    if (host) link.call('host.configure', host).catch(failed)
    const speech = changes('speech.', speechConfigOf())
    if (speech) link.call('speech.configure', speech).catch(failed)
    // for the phones and tablets that join: a browser has none
    const shown = inBrowser ? undefined : changes('dashboard.', { tiles: tilesNow() })
    if (shown?.tiles !== undefined) link.call('share.dashboard', { tiles: shown.tiles }).catch(failed)
  }
  useDebugMavlink.subscribe(({ on }) => void link.call('debug.mavlink', { on }).catch(failed))
  // a value the vehicle names itself keeps the field it was first given, as in TP's config.xml
  const keep = (names: Record<string, string>) => {
    for (const [field, name] of Object.entries(names)) if (readSetting(field, '') !== name) writeSetting(field, name)
  }
  link.on('customFields', keep)
  link.onAttach(() => {
    const known = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`customfield${i}`, readSetting(`customfield${i}`, '').toUpperCase()]).filter(([, name]) => name !== ''))
    link.call('state.customFields', { known }).then(keep, failed)
    for (const k of Object.keys(sent)) delete sent[k]
    send()
    if (useDebugMavlink.getState().on) link.call('debug.mavlink', { on: true }).catch(failed)
  })
  let folder = readSetting('logdirectory', '')
  onSettings(() => {
    const now = readSetting('logdirectory', '')
    if (now === folder) return send()
    folder = now
    void logDir().then((d) => {
      dir = d
      send()
    })
  })
}
