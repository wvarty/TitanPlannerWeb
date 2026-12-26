import { create } from 'zustand'
import type { ConnectProgress, LinkInfo, TransportSpec } from '@tgcs/core/api/link.ts'
import { confirm, showError } from '../components/dialogs.tsx'
import { toast } from '../components/toasts.ts'
import { openRadio } from '../connection/radios.ts'
import { nativeSpec } from '../connection/native-radio.ts'
import { nativeLinks } from './browser.ts'
import { isCancel } from '../params/progress.tsx'
import { afterConnect, paramsInBackground } from './after-connect.ts'
import { link } from './clients.ts'
import { readSetting, writeSetting } from './settings.ts'
import { readField, selectVehicle, useLinks, useVehicles } from './vehicles.ts'

export interface Connecting {
  id: number
  label: string
  percent: number
  text: string
  started: number
  canceling: boolean
  cancel(): void
  /** shown in the panel instead of a window: another vehicle is already being flown */
  quiet: boolean
  /** the link it is making: its card shows how it goes */
  linkId?: string
}
/** The connects under way. */
export const useConnects = create<{ list: Connecting[] }>(() => ({ list: [] }))
export interface ConnectOptions {
  getParams?: boolean
  readOnly?: boolean
  /** a lost link that is opened again: another lost one stays, to be opened again too */
  again?: boolean
}
let next = 1

/** What was opened from here, to open it again when the link host had to be restarted. */
const opened = new Map<string, { transport: TransportSpec; label: string; options: ConnectOptions }>()

/** The settings TP keeps for each kind of link: CommsTCPSerial, CommsUdpSerial, CommsUDPSerialConnect, CommsWebSocket, MainV2.doConnect. */
function remember(t: TransportSpec): void {
  writeSetting('comport', portNameOf(t))
  if (t.kind === 'serial') writeSetting(baudKey(t.path), t.baud)
  else if (t.kind === 'ws') writeSetting('WS_url', t.url)
  else if (t.kind === 'udp') writeSetting('UDP_port', t.port)
  else if (t.kind === 'tcp' || t.kind === 'udpcl') {
    const name = t.kind === 'tcp' ? 'TCP' : 'UDP'
    writeSetting(`${name}_host`, t.host)
    writeSetting(`${name}_port`, t.port)
  }
}
export const baudKey = (path: string): string => `${path.replaceAll(' ', '_')}_BAUD`

/** A link by the name TP's port list gives it, kept as `comport`. MainV2.doConnect */
export const portNameOf = (t: TransportSpec): string =>
  t.kind === 'serial' ? t.path : 'label' in t ? t.label : { tcp: 'TCP', udp: 'UDP', udpcl: 'UDPCl', ws: 'WS', tcplisten: 'TCP' }[t.kind]
/** The link TP would open for that name, with the host and port kept for its kind. Undefined for AUTO, which must be looked for. */
export function specOf(name: string, baud?: number): { transport: TransportSpec; label: string } | undefined {
  const at = (prefix: 'TCP' | 'UDP', port: number) => ({ host: readSetting(`${prefix}_host`, '127.0.0.1'), port: readSetting(`${prefix}_port`, port) })
  const [tcp, udp] = [at('TCP', 5760), at('UDP', 14550)]
  switch (name.toUpperCase()) {
    case 'AUTO': return undefined
    case 'TCP': return { transport: { kind: 'tcp', ...tcp }, label: `TCP ${tcp.host}:${tcp.port}` }
    case 'UDP': return { transport: { kind: 'udp', port: udp.port }, label: `UDP ${udp.port}` }
    case 'UDPCL': return { transport: { kind: 'udpcl', ...udp }, label: `UDPCl ${udp.host}:${udp.port}` }
    case 'WS': return { transport: { kind: 'ws', url: readSetting('WS_url', '') }, label: readSetting('WS_url', '') }
  }
  return { transport: { kind: 'serial', path: name, baud: baud ?? readSetting(baudKey(name), 115200) }, label: name }
}

/** For the next connects, until the app is closed: without the parameters (TP's Ctrl+T), and only listening. */
export const useConnectOptions = create<Required<Omit<ConnectOptions, 'again'>>>(() => ({ getParams: true, readOnly: false }))

/**
 * The link of the chosen vehicle, when it is lost and the vehicle was disarmed, as a board whose cable was pulled: the next
 * vehicle that is connected takes its place. One that was armed may be in the air, and stays chosen until a person switches.
 */
function leftBehind(): string | undefined {
  const { selected, vehicles } = useVehicles.getState()
  const linkId = selected === undefined ? undefined : vehicles[selected]?.linkId
  if (linkId === undefined || useLinks.getState().links[linkId]?.state !== 'closed') return undefined
  return Object.values(vehicles).some((v) => v.linkId === linkId && readField<boolean>('armed', v.key)) ? undefined : linkId
}

/** Shows something under way, with its Cancel, until it is over. Undefined when it was canceled or failed, which is told. */
async function underWay<T>(label: string, text: string, failed: string, run: (signal: AbortSignal, onProgress: (p: ConnectProgress) => void) => Promise<T>): Promise<T | undefined> {
  const id = next++
  const abort = new AbortController()
  const change = (c: Partial<Connecting>) => useConnects.setState((s) => ({ list: s.list.map((x) => (x.id === id ? { ...x, ...c } : x)) }))
  const entry: Connecting = {
    id, label, percent: -1, text, started: Date.now(), canceling: false, quiet: useVehicles.getState().selected !== undefined && leftBehind() === undefined,
    cancel() {
      change({ canceling: true, text: 'Canceling' })
      abort.abort()
    },
  }
  useConnects.setState((s) => ({ list: [...s.list, entry] }))
  try {
    return await run(abort.signal, (p) => !abort.signal.aborted && change(p))
  } catch (e) {
    // canceled here, or its link was disconnected meanwhile
    if (!abort.signal.aborted && !isCancel(e)) void showError(failed, e)
    return undefined
  } finally {
    useConnects.setState((s) => ({ list: s.list.filter((x) => x.id !== id) }))
  }
}

/** Connects, showing how it goes, and what went wrong if it fails. True when it connected. */
export async function connect(asked: TransportSpec, label: string, options: ConnectOptions = {}): Promise<boolean> {
  remember(asked)
  // in the Android app the window has the sockets, as it has the radios
  const transport = nativeLinks() ? nativeSpec(asked, label) : asked
  return (await underWay(label, `Opening ${label}`, `Could not connect to ${label}`, async (signal, onProgress) => {
    if (transport.kind === 'ble' || transport.kind === 'winusb' || transport.kind === 'native') await openRadio(transport.id)
    const spec = transport.kind === 'serial' && readSetting('CHK_resetapmonconnect', false) ? { ...transport, reset: true } : transport
    const getParams = options.getParams ?? true
    const vehicle = await link.call('link.connect', { transport: spec, getParams: getParams && !paramsInBackground(), readOnly: options.readOnly ?? false }, { signal, onProgress })
    opened.set(vehicle.linkId, { transport, label, options })
    // as TP does with the link it opened; never away from a vehicle that is chosen already, unless that one is left behind
    const left = leftBehind()
    if (useVehicles.getState().selected === undefined || left !== undefined) await selectVehicle(vehicle.key)
    if (left !== undefined && !options.again) await disconnect(left)
    void afterConnect(vehicle, getParams)
    return true
  })) ?? false
}
/** TP's AUTO: looks for a vehicle on every serial port, and connects to it. */
export async function connectAuto(options: ConnectOptions = useConnectOptions.getState()): Promise<boolean> {
  const found = await underWay('AUTO', 'Waiting for ports', 'AUTO', (signal, onProgress) => link.call('connect.scan', {}, { signal, onProgress }))
  return found ? connect({ kind: 'serial', ...found }, found.path, options) : false
}
/** The port chosen last, as TP's Connect button has it. MainV2.MenuConnect_Click */
export function connectLast(options: ConnectOptions = useConnectOptions.getState()): Promise<boolean> {
  const last = specOf(readSetting('comport', 'AUTO'))
  return last ? connect(last.transport, last.label, options) : connectAuto(options)
}
/**
 * TP MainV2.Connect: asks first when a vehicle on the link is moving, which is a ground speed over 4 m/s. Not of one that
 * nothing comes from any more, by the maintainer: its speed is the last it reported, and there is nothing to lose.
 */
export async function leave(linkId: string): Promise<void> {
  const moving = Object.values(useVehicles.getState().vehicles).some((v) =>
    v.linkId === linkId && (readField('linkqualitygcs', v.key) ?? 0) > 0 && (readField('groundspeed', v.key) ?? 0) > 4)
  if (moving && !(await confirm({ title: 'Disconnect', text: 'Your model is still moving are you sure you want to disconnect?', action: 'Disconnect', danger: true }))) return
  await disconnect(linkId)
}
/** Opens a link that was lost again, as it was. Undefined when it was not opened from here. */
export function reopen(linkId: string): (() => Promise<boolean>) | undefined {
  const was = opened.get(linkId)
  return was && (() => {
    opened.delete(linkId)
    return connect(was.transport, was.label, { ...was.options, again: true })
  })
}

export async function disconnect(linkId: string): Promise<void> {
  opened.delete(linkId)
  try {
    await link.call('link.disconnect', { linkId })
  } catch (e) {
    await showError('Could not disconnect', e)
  }
}

/** The link host died and was started again: its links are opened again, and the person is told. */
export function reopenLinks(): void {
  const again = [...opened.values()]
  opened.clear()
  toast({ tone: 'caution', title: 'The link process stopped and was started again', text: again.length ? `Connecting again to ${again.map((a) => a.label).join(', ')}` : 'Nothing was connected' })
  for (const a of again) void connect(a.transport, a.label, { ...a.options, again: true })
}

/** Percent of the packets that arrived over the last two seconds (LinkInfo.quality), or else since it opened. Undefined before any has. */
export function linkQuality(l: LinkInfo): number | undefined {
  if (l.quality !== undefined) return l.quality
  const all = l.packetsIn + l.packetsLost
  return all > 0 ? Math.round((100 * l.packetsIn) / all) : undefined
}
