/** What connects by itself, and what the app is asked to open: the main window's part. TP USBAutoConnect.cs, AutoConnect.cs, MainV2.cs */
import { create } from 'zustand'
import type { NetworkService } from '@tgcs/core/api/connect.ts'
import type { LaunchRequest } from '@tgcs/core/link/command-line.ts'
import { parseAutoList } from '@tgcs/core/link/auto-list.ts'
import { confirm } from '../components/dialogs.tsx'
import { toast } from '../components/toasts.ts'
import { openFile, runLaunchOption } from '../shell/files.ts'
import { inBrowser } from '../stores/browser.ts'
import { desktop, link } from '../stores/clients.ts'
import { useBlocked } from './block.ts'
import { baudKey, connect, connectAuto, specOf, useConnectOptions, useConnects } from '../stores/connect.ts'
import { onSettings, readSetting, writeSetting } from '../stores/settings.ts'
import { useLinks } from '../stores/vehicles.ts'

/** What has announced itself on this network. */
export const useNetwork = create<{ services: NetworkService[] }>(() => ({ services: [] }))

const connected = () => useConnects.getState().list.length > 0 || Object.values(useLinks.getState().links).some((l) => l.state === 'open' || l.state === 'connecting')
const usbToast = (title: string, text: string | undefined) => toast({
  key: 'usb', title, text, duration: 8000, action: { label: 'Turn off', run: () => writeSetting('auto_connect_usb', false) },
})

export function followAutoConnect(): void {
  link.on('usbWaiting', () => usbToast('New device detected', 'Awaiting port enumeration...'))
  link.on('connectFound', ({ transport, label, description, by }) => {
    // the person was quicker
    if (connected() || (transport.kind === 'serial' && useBlocked.getState().on)) return
    if (by === 'usb') usbToast(`Connecting to ${label}`, description || 'ArduPilot')
    else toast({ key: 'auto', title: `Connecting to ${label}`, text: description })
    void connect(transport.kind === 'serial' && by === 'usb' ? { ...transport, baud: readSetting(baudKey(transport.path), transport.baud) } : transport, label, useConnectOptions.getState())
  })
  link.on('networkFound', (s) => {
    useNetwork.setState((n) => ({ services: [...n.services.filter((x) => x.id !== s.id), s] }))
    if (s.kind === 'mavlink') void offer(s)
  })
  // a browser has only the serial ones
  const autoList = () => parseAutoList(readSetting('AutoConnect', '')).filter((e) => !inBrowser || e.Protocol === 'Serial')
  let sent: Record<string, unknown> = {}
  const send = () => {
    const now = { blocked: useBlocked.getState().on, usb: readSetting('auto_connect_usb', true), list: autoList(), discover: !inBrowser && readSetting('auto_discover', true) }
    const changed = Object.fromEntries(Object.entries(now).filter(([k, v]) => JSON.stringify(sent[k]) !== JSON.stringify(v)))
    if (!Object.keys(changed).length) return
    sent = now
    link.call('connect.configure', changed).catch((e: unknown) => console.error('Connecting by itself was not set up', e))
  }
  link.onAttach((restarted) => {
    // after a restart the links that were open are opened again first
    sent = restarted ? { list: autoList() } : {}
    send()
  })
  // a host is typed letter by letter
  let timer: number | undefined
  onSettings(() => {
    clearTimeout(timer)
    timer = window.setTimeout(send, 800)
  })
  useBlocked.subscribe(send)

  const takeLaunches = () => void desktop.call('app.takeLaunches', {}).then((all) => all.forEach(launch), console.error)
  desktop.on('launch', takeLaunches)
  takeLaunches()
}

const asked = new Set<string>()
/** MainV2.cs StartUDPMavlink: each is asked about once. */
async function offer(s: NetworkService): Promise<void> {
  const open = Object.values(useLinks.getState().links).some((l) => l.state === 'open' && l.label === networkLabel(s))
  if (asked.has(s.id) || open) return
  asked.add(s.id)
  if (await confirm({ title: 'Mavlink', text: `A Mavlink stream has been detected, ${s.name} (${s.host}). Would you like to connect to it?`, action: 'Connect', cancel: 'No' })) connectToService(s)
}
export const networkLabel = (s: NetworkService): string => `UDPCl ${s.host}:${s.port}`
export const connectToService = (s: NetworkService): void => void connect({ kind: 'udpcl', host: s.host, port: s.port }, networkLabel(s), useConnectOptions.getState())

function launch(request: LaunchRequest): void {
  const { file, port, baud, ...others } = request
  if (file !== undefined) void openFile(file)
  if (port !== undefined) {
    const to = specOf(port, baud !== undefined && /^\d+$/.test(baud) && Number(baud) > 0 ? Number(baud) : undefined)
    void (to ? connect(to.transport, to.label) : connectAuto())
  }
  for (const option of ['script', 'rtk', 'cam', 'gstream', 'joy'] as const) if (others[option] !== undefined) runLaunchOption(option, others)
}
