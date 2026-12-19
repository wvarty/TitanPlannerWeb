import type { HudPart, Plugin, PluginHost } from '../api.ts'

const KEY = 'HudItems'
/** TP's labels, which the setting holds. Its X-Track is not among them: the HUD's own menu has a switch for that. */
export const items: readonly [string, HudPart][] = [
  ['Heading', 'heading'], ['Speed', 'speed'], ['WP Distance', 'wp'], ['Wind', 'wind'], ['Alt', 'altitude'], ['Connection', 'link'],
  ['Roll/Pitch', 'attitude'], ['GPS', 'gps'], ['Battery', 'battery'], ['EKF', 'ekf'], ['Vibe', 'vibe'], ['Prearm Status', 'prearm'], ['AOA', 'aoa'],
]
/** TP Settings.GetList and SetList: texts as in a URL, with ";" between them */
export const readList = (text: string | undefined): string[] => (text ? text.split(';').map((s) => decodeURIComponent(s.replaceAll('+', ' '))) : [])
export const writeList = (list: readonly string[]): string | null => (list.length ? [...new Set(list)].map((s) => encodeURIComponent(s).replaceAll('%20', '+')).join(';') : null)

async function show(host: PluginHost): Promise<void> {
  const hidden = readList(await host.settings.get(KEY))
  host.hud.hide(items.filter(([label]) => hidden.includes(label)).map(([, part]) => part))
  host.ui.addHudMenu({
    label: 'HUD Items',
    items: items.map(([label]) => ({
      label, checked: !hidden.includes(label),
      onSelect: () => void host.settings.set(KEY, writeList(hidden.includes(label) ? hidden.filter((h) => h !== label) : [...hidden, label])).then(() => show(host)),
    })),
  })
}
/** TP Plugins/example9-hudonoff.cs */
export const manifest = { name: 'HUD', version: '0.2', author: 'Michael Oborne', permissions: [], settings: [KEY] }
export const plugin: Plugin = { loaded: show }
