/** Finding a TitanLRS TX on a phone, waking it, and holding on to it. spec/docs/13-mobile.md, "On its own: the link" */
import { create } from 'zustand'
import { encodeV2, FrameParser } from '@tgcs/core/mavlink/frame.ts'
import { MAV_AUTOPILOT, MAV_TYPE } from '@tgcs/core/mavlink/generated/enums.ts'
import { showError } from '../components/dialogs.tsx'
import { navigate } from '../shell/navigation.ts'
import { afterConnect } from '../stores/after-connect.ts'
import { baudKey, connect, reopen, useConnectOptions } from '../stores/connect.ts'
import { readSetting, writeSetting } from '../stores/settings.ts'
import { readField, selectVehicle, useLinks, useVehicles, vehicleName } from '../stores/vehicles.ts'
import { joinedToLaptop } from './laptop.ts'
import { native, nativeRadio, type NativeHost, type NativePort } from './native-radio.ts'
import { knowRadio } from './radios.ts'

/** The USB ids a module's serial port has: CP210x, CH34x, Espressif's own, FTDI, STM32. Only these are sent anything unasked. */
const moduleIds: readonly (readonly [number, number?])[] = [[0x10c4, 0xea60], [0x1a86], [0x303a], [0x0403], [0x0483, 0x5740]]
export const looksLikeModule = (p: Pick<NativePort, 'vendorId' | 'productId'>): boolean => moduleIds.some(([v, d]) => v === p.vendorId && (d === undefined || d === p.productId))
/** The module's own speed first (`uart_baud`), then those of TP's AUTO. */
const SPEEDS = [460800, 115200, 57600, 38400, 19200, 9600]
/** An STM32 module's network adapter: MAVLink over UDP. lib/USBConfig of TitanLRS. */
const MODULE = { host: '10.73.1.1', port: 14555, own: '10.73.1.2', localPort: 14550 }

export interface FoundPort { id: string; label: string; net: boolean; usb?: NativePort }
export const useNativePorts = create<{ ports: readonly FoundPort[]; busy: string | undefined }>(() => ({ ports: [], busy: undefined }))

/** One that is plugged in again has another device path: it is known by what it is. */
export function portsOf(ports: readonly NativePort[], addresses: readonly string[]): FoundPort[] {
  const seen = new Map<string, number>()
  const usb = ports.map((p): FoundPort => {
    const name = p.name.trim() || 'USB serial', base = `${p.vendorId.toString(16)}:${p.productId.toString(16)}:${p.port}`, n = seen.get(base) ?? 0
    seen.set(base, n + 1)
    return { id: n ? `${base}:${n}` : base, label: `${name}${p.port ? ` ${p.port + 1}` : ''}${n ? ` (${n + 1})` : ''}`, net: false, usb: p }
  })
  return addresses.includes(MODULE.own) ? [{ id: 'module-net', label: 'TitanLRS TX', net: true }, ...usb] : usb
}
async function look(): Promise<readonly FoundPort[]> {
  const { ports, addresses } = (await native()?.list()) ?? { ports: [], addresses: [] }
  const found = portsOf(ports, addresses)
  useNativePorts.setState({ ports: found })
  return found
}

/**
 * The speed at which something answers. A module without a handset is silent until a MAVLink packet comes in, so a heartbeat goes out
 * each half second, as a link that is being connected sends them. Undefined when nothing did.
 */
export async function findSpeed(host: Pick<NativeHost, 'open'>, usb: NativePort, speeds: readonly number[], gcs = 255, each = 2500): Promise<number | undefined> {
  for (const baud of speeds) {
    let heard = (): void => undefined
    const answer = new Promise<boolean>((resolve) => { heard = () => resolve(true) })
    const parser = new FrameParser()
    const up = await host.open({ kind: 'usb', device: usb.device, port: usb.port, baud }, (d) => { if (parser.push(d).length) heard() }, () => undefined)
    let seq = 0
    const wake = () => void up.write(encodeV2('HEARTBEAT', { type: MAV_TYPE.GCS, autopilot: MAV_AUTOPILOT.INVALID, mavlink_version: 3 }, { sysid: gcs, compid: 190, seq: seq++ })).catch(() => undefined)
    wake()
    const beat = setInterval(wake, 500)
    let late: ReturnType<typeof setTimeout> | undefined
    try {
      if (await Promise.race([answer, new Promise<boolean>((resolve) => { late = setTimeout(() => resolve(false), each) })])) return baud
    } finally {
      clearInterval(beat)
      clearTimeout(late)
      await up.close()
    }
  }
  return undefined
}

export async function connectNative(p: FoundPort): Promise<boolean> {
  const host = native()
  if (!host || joinedToLaptop() || useNativePorts.getState().busy !== undefined) return false
  useNativePorts.setState({ busy: p.id })
  try {
    const { usb } = p
    let baud = readSetting(baudKey(p.label), 0)
    if (usb && looksLikeModule(usb)) {
      const speeds = [...new Set([baud, ...SPEEDS])].filter((b) => b > 0), found = await findSpeed(host, usb, useConnectOptions.getState().readOnly ? [] : speeds, readSetting('gcsid', 255))
      baud = found ?? (baud || SPEEDS[0]!)
      if (found) writeSetting(baudKey(p.label), found)
    }
    knowRadio(nativeRadio(p.id, p.label, async () => {
      if (!usb) return { kind: 'udpcl', host: MODULE.host, port: MODULE.port, localPort: MODULE.localPort }
      // it may have been plugged in again since
      const now = (await look()).find((x) => x.id === p.id)?.usb ?? usb
      return { kind: 'usb', device: now.device, port: now.port, baud: baud || 115200 }
    }))
    return await connect({ kind: 'native', id: p.id, label: p.label }, p.label, useConnectOptions.getState())
  } catch (e) {
    await showError(`Could not connect to ${p.label}`, e)
    return false
  } finally {
    useNativePorts.setState({ busy: undefined })
  }
}

/** The main window of the Android app: what is plugged in, the aircraft behind the module, and Android's leave to go on. */
export function followNative(): void {
  const host = native()
  if (!host) return
  const reopening = new Set<string>()
  const plugged = async () => {
    const found = await look()
    // the cable is back: the same link on the same device, once
    if (joinedToLaptop()) return
    for (const l of Object.values(useLinks.getState().links)) {
      if (l.state !== 'closed' || reopening.has(l.id) || !found.some((p) => p.label === l.label)) continue
      const again = reopen(l.id)
      if (!again) continue
      reopening.add(l.id)
      void again().finally(() => reopening.delete(l.id))
    }
  }
  const see = () => void plugged().catch((e: unknown) => console.error('The USB devices were not listed', e))
  host.onUsb(see)
  // a module's network adapter comes up some seconds after it is plugged in, and nothing says so
  setInterval(() => { if (!Object.values(useLinks.getState().links).some((l) => l.state === 'open')) see() }, 3000)
  see()

  // the module is heard first, the aircraft behind it later
  let choosing = false
  useVehicles.subscribe(({ selected, vehicles }) => {
    const now = selected === undefined ? undefined : vehicles[selected]
    const craft = now?.radio && Object.values(vehicles).find((v) => !v.radio && v.linkId === now.linkId)
    // a joined laptop chooses and asks for itself
    if (!craft || choosing || joinedToLaptop()) return
    choosing = true
    void selectVehicle(craft.key).then(() => {
      navigate('fly')
      return afterConnect(craft, useConnectOptions.getState().getParams)
    }).finally(() => { choosing = false })
  })

  let running = '', lit = false
  setInterval(() => {
    const open = Object.values(useLinks.getState().links).filter((l) => l.state === 'open'), { selected, vehicles } = useVehicles.getState(), v = selected === undefined ? undefined : vehicles[selected]
    const text = open.length ? `${v ? `${vehicleName(v)}, ` : ''}${open[0]!.label}` : ''
    if (text !== running) {
      running = text
      void host.keepRunning(text !== '', text).catch((e: unknown) => console.error('Android may stop the link with the screen off', e))
    }
    const armed = v !== undefined && open.length > 0 && readField<boolean>('armed', v.key) === true
    if (armed !== lit) {
      lit = armed
      void host.keepScreenOn(armed).catch(console.error)
    }
  }, 1000)
}
