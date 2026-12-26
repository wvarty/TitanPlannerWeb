/** Links whose radio only a window can reach: Bluetooth LE (TP CommsBLE.cs) and WinUSB (TP CommsWinUSB.cs). Their bytes go to the link host. */
import { create } from 'zustand'
import { desktop, link } from '../stores/clients.ts'

// What is used of Web Bluetooth and WebUSB; TypeScript's DOM library has neither.
interface Characteristic extends EventTarget {
  value?: DataView
  properties: { writeWithoutResponse: boolean }
  startNotifications(): Promise<Characteristic>
  writeValueWithResponse(data: BufferSource): Promise<void>
  writeValueWithoutResponse(data: BufferSource): Promise<void>
}
export interface BluetoothDevice extends EventTarget {
  id: string
  name?: string
  gatt: {
    connected: boolean
    connect(): Promise<{ getPrimaryService(id: string): Promise<{ getCharacteristic(id: string): Promise<Characteristic> }> }>
    disconnect(): void
  }
}
export interface Bluetooth { getAvailability(): Promise<boolean>; requestDevice(o: object): Promise<BluetoothDevice> }
interface Endpoint { endpointNumber: number; direction: 'in' | 'out'; type: string; packetSize: number }
interface Interface { interfaceNumber: number; alternate: { interfaceClass: number; interfaceSubclass: number; endpoints: Endpoint[] } }
export interface UsbDevice {
  vendorId: number
  productId: number
  productName?: string
  serialNumber?: string
  opened: boolean
  configuration: { configurationValue: number; interfaces: Interface[] } | null
  configurations: { configurationValue: number; interfaces: Interface[] }[]
  open(): Promise<void>
  close(): Promise<void>
  selectConfiguration(n: number): Promise<void>
  claimInterface(n: number): Promise<void>
  controlTransferOut(setup: object, data?: BufferSource): Promise<{ status: string }>
  transferIn(endpoint: number, length: number): Promise<{ status: string; data?: DataView }>
  transferOut(endpoint: number, data: BufferSource): Promise<{ status: string }>
}
export interface Usb extends EventTarget { getDevices(): Promise<UsbDevice[]> }

export interface OpenRadio { write(data: Uint8Array): Promise<void>; close(): Promise<void> | void }
export interface Radio {
  id: string
  label: string
  open(onData: (d: Uint8Array) => void, onLost: (why: string) => void): Promise<OpenRadio>
}
const known = new Map<string, Radio>()
const opened = new Map<string, OpenRadio>()
export const knowRadio = (r: Radio): void => void known.set(r.id, r)

/** Opens it and tells the link host, which may then make a link on it. */
export async function openRadio(id: string): Promise<void> {
  const radio = known.get(id)
  if (!radio) throw new Error('That radio has not been seen since the app was started. Look for it again.')
  if (opened.has(id)) throw new Error(`${radio.label} is already connected`)
  const up = await radio.open(
    (data) => void link.call('radio.data', { id, data }).catch(() => {}), // the link host is being restarted
    (error) => {
      if (opened.delete(id)) void link.call('radio.closed', { id, error }).catch(() => {})
    },
  )
  opened.set(id, up)
  try {
    await link.call('radio.open', { id, label: radio.label })
  } catch (e) {
    await closeRadio(id)
    throw e
  }
}
export async function closeRadio(id: string): Promise<void> {
  const up = opened.get(id)
  opened.delete(id)
  await up?.close()
}
/** The main window has the radios. */
export function followRadios(): void {
  link.on('radioWrite', ({ id, data }) => void opened.get(id)?.write(data))
  link.on('radioClose', ({ id }) => void closeRadio(id))
  link.onAttach((restarted) => {
    // the links on them went with the process that had them
    if (restarted) for (const id of opened.keys()) void closeRadio(id)
  })
}
/** One write after another; a failure loses that packet only, as on any radio. */
export function queue(send: (d: Uint8Array) => Promise<unknown>): (d: Uint8Array) => Promise<void> {
  let last: Promise<unknown> = Promise.resolve()
  let waiting = 0
  return (d) => {
    // a radio that has stopped taking anything must not be owed minutes of old packets
    if (waiting > 200) return Promise.resolve()
    waiting++
    const p = last.then(() => send(d)).catch((e: unknown) => console.warn('A packet was not sent', e)).finally(() => waiting--)
    last = p
    return p.then(() => {})
  }
}

// ---- Bluetooth

/** The Nordic UART service, as ELRS backpacks, ESP32 bridges and others offer MAVLink: written to on one characteristic, heard on the other. */
const NUS = { service: '6e400001-b5a3-f393-e0a9-e50e24dcca9e', write: '6e400002-b5a3-f393-e0a9-e50e24dcca9e', notify: '6e400003-b5a3-f393-e0a9-e50e24dcca9e' }
/** what fits whatever was negotiated, and what fits the usual */
const SMALL = 20
const USUAL = 180

export function bluetoothRadio(d: BluetoothDevice): Radio {
  const label = d.name ? `BLE ${d.name}` : `BLE ${d.id}`
  return {
    id: d.id, label,
    async open(onData, onLost) {
      const gone = () => onLost(`${label} disconnected.`)
      d.addEventListener('gattserverdisconnected', gone, { once: true })
      try {
        const service = await (await d.gatt.connect()).getPrimaryService(NUS.service)
        const [to, from] = [await service.getCharacteristic(NUS.write), await service.getCharacteristic(NUS.notify)]
        from.addEventListener('characteristicvaluechanged', () => {
          const v = from.value!
          onData(new Uint8Array(v.buffer, v.byteOffset, v.byteLength).slice())
        })
        await from.startNotifications()
        let size = USUAL
        const write = queue(async (data) => {
          for (let at = 0; at < data.length;) {
            const part = Uint8Array.from(data.subarray(at, at + size))
            try {
              await to.writeValueWithResponse(part)
              at += part.length
            } catch (e) {
              if (size === SMALL || part.length <= SMALL) throw e
              size = SMALL
            }
          }
        })
        return {
          write,
          close() {
            d.removeEventListener('gattserverdisconnected', gone)
            d.gatt.disconnect()
          },
        }
      } catch (e) {
        d.removeEventListener('gattserverdisconnected', gone)
        d.gatt.disconnect()
        throw new Error(`${label}: ${e instanceof Error ? e.message : String(e)}`, { cause: e })
      }
    },
  }
}
/** The radios a search has found so far, and whether it is going. */
export const useBluetooth = create<{ looking: boolean; found: { id: string; name: string }[] }>(() => ({ looking: false, found: [] }))
let choosing: Promise<BluetoothDevice> | undefined

/** In a browser: its own list, over the page, ends with the radio that was chosen, or with none. */
export async function askBluetooth(bluetooth = (navigator as { bluetooth?: Bluetooth }).bluetooth): Promise<Radio | undefined> {
  if (!bluetooth) throw new Error('This browser has no Web Bluetooth. Use Chrome or Edge, or the desktop app.')
  if (!(await bluetooth.getAvailability())) throw new Error('Bluetooth is off, or this computer has none.')
  try {
    const radio = bluetoothRadio(await bluetooth.requestDevice({ filters: [{ services: [NUS.service] }] }))
    knowRadio(radio)
    return radio
  } catch (e) {
    if (e instanceof DOMException && e.name === 'NotFoundError') return undefined
    throw e
  }
}
/** Looks for radios with the UART service. It goes on until one is chosen or it is stopped. From a press only: the browser insists. */
export async function findBluetooth(bluetooth = (navigator as { bluetooth?: Bluetooth }).bluetooth): Promise<void> {
  if (useBluetooth.getState().looking) return
  if (!bluetooth || !(await bluetooth.getAvailability())) throw new Error('Bluetooth is off, or this computer has none.')
  useBluetooth.setState({ looking: true, found: [] })
  // what main hears of goes into the store; the request itself ends with the choice
  const off = desktop.on('bluetooth', ({ devices }) => useBluetooth.setState({ found: devices }))
  const request = (choosing = bluetooth.requestDevice({ filters: [{ services: [NUS.service] }] }))
  request.catch(() => {}).finally(() => {
    off()
    choosing = undefined
    useBluetooth.setState({ looking: false })
  })
}
/** Ends the search with this one, which can then be connected to; with none, ends it. */
export async function chooseBluetooth(id: string | null): Promise<string | undefined> {
  const request = choosing
  await desktop.call('bluetooth.choose', { id })
  if (id === null || !request) return undefined
  const radio = bluetoothRadio(await request)
  knowRadio(radio)
  return radio.id
}

// ---- WinUSB

const hex = (n: number) => n.toString(16).toUpperCase().padStart(4, '0')
/** CommsWinUSB.cs: the CDC ACM pair of a device whose driver is WinUSB, not a COM port. Undefined when it has none. */
export function cdcOf(d: UsbDevice): { configuration: number; control: number | undefined; data: number; input: Endpoint; output: Endpoint } | undefined {
  for (const c of d.configurations) {
    const data = c.interfaces.find((i) => i.alternate.interfaceClass === 0x0a && i.alternate.endpoints.some((e) => e.type === 'bulk'))
    const input = data?.alternate.endpoints.find((e) => e.type === 'bulk' && e.direction === 'in')
    const output = data?.alternate.endpoints.find((e) => e.type === 'bulk' && e.direction === 'out')
    if (!data || !input || !output) continue
    const control = c.interfaces.find((i) => i.alternate.interfaceClass === 2 && i.alternate.interfaceSubclass === 2)
    return { configuration: c.configurationValue, control: control?.interfaceNumber, data: data.interfaceNumber, input, output }
  }
  return undefined
}
export function usbRadio(d: UsbDevice, baud: () => number = () => 115200): Radio {
  const name = `WINUSB_VID_${hex(d.vendorId)}_PID_${hex(d.productId)}`
  return {
    id: d.serialNumber ? `${name}_${d.serialNumber}` : name, label: name,
    async open(onData, onLost) {
      const cdc = cdcOf(d)
      if (!cdc) throw new Error(`${name} has no serial interface.`)
      await d.open()
      try {
        if (d.configuration?.configurationValue !== cdc.configuration) await d.selectConfiguration(cdc.configuration)
        if (cdc.control !== undefined) await d.claimInterface(cdc.control)
        if (cdc.data !== cdc.control) await d.claimInterface(cdc.data)
        const control = (request: number, value: number, data?: Uint8Array<ArrayBuffer>) =>
          d.controlTransferOut({ requestType: 'class', recipient: 'interface', request, value, index: cdc.control ?? cdc.data }, data)
        // USB CDC PSTN 1.2, SET_LINE_CODING: the speed, one stop bit, no parity, eight bits
        const line = new Uint8Array(7)
        new DataView(line.buffer).setUint32(0, baud(), true)
        line[6] = 8
        await control(0x20, 0, line)
        // SET_CONTROL_LINE_STATE: DTR and RTS on. ArduPilot sends nothing to a port whose DTR is off.
        await control(0x22, 3)
      } catch (e) {
        await d.close()
        throw e
      }
      let open = true
      const lost = (why: unknown) => {
        if (!open) return
        open = false
        onLost(`${name} was unplugged, or stopped working.`)
        console.warn(name, why)
        void d.close().catch(() => {})
      }
      void (async () => {
        while (open) {
          const { status, data } = await d.transferIn(cdc.input.endpointNumber, 4096)
          if (status !== 'ok') throw new Error(status)
          if (open && data?.byteLength) onData(new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice())
        }
      })().catch(lost)
      return {
        write: queue((data) => d.transferOut(cdc.output.endpointNumber, Uint8Array.from(data)).catch((e: unknown) => {
          lost(e)
          throw e
        })),
        async close() {
          open = false
          await d.close().catch(() => {})
        },
      }
    },
  }
}
/** The WinUSB devices with a serial interface, on Windows; elsewhere the system makes those serial ports. Ones that are also COM ports are left out. */
export async function listUsbRadios(ports: readonly { vendorId?: string | undefined; productId?: string | undefined }[], baudOf: (label: string) => number, usb = navigator.userAgent.includes('Windows') ? (navigator as { usb?: Usb }).usb : undefined): Promise<Radio[]> {
  const com = new Set(ports.map((p) => `${p.vendorId}/${p.productId}`.toUpperCase()))
  const devices = await usb?.getDevices().catch((): UsbDevice[] => []) ?? []
  const radios = devices.filter((d) => cdcOf(d) && !com.has(`${hex(d.vendorId)}/${hex(d.productId)}`)).map((d) => {
    const r: Radio = usbRadio(d, () => baudOf(r.label))
    return r
  })
  radios.forEach((r) => opened.has(r.id) || knowRadio(r))
  return radios
}
