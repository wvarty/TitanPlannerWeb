/// <reference types="w3c-web-usb" />
/** USB beneath the serial ports: what devices call themselves, and DFU. See docs/adr for the library. */
import { DfuDevice, dfuInterfaces, parseMemory, type DfuPort } from '@tpn/core/firmware/dfu.ts'

export interface UsbInfo { id: string; vendorId: string; productId: string; product: string; serialNumber: string; dfu: boolean }
export interface DfuHandle { device: DfuDevice; close(): Promise<void> }

const hex4 = (n: number) => n.toString(16).padStart(4, '0')
/** ST's own ids for its ROM */
const isDfu = (d: USBDevice) => (d.vendorId === 0x0483 && d.productId === 0xdf11)
  || d.configurations.some((c) => c.interfaces.some((i) => i.alternates.some((a) => a.interfaceClass === 0xfe && a.interfaceSubclass === 1 && a.interfaceProtocol === 2)))
const idOf = (d: USBDevice) => `${hex4(d.vendorId)}:${hex4(d.productId)}:${d.serialNumber ?? ''}`

/** Loaded when it is first needed: without it on some system, everything but DFU and the boards' names still works. */
const devices = async (): Promise<USBDevice[]> => (await import('usb')).usb.getDevices()

export async function listUsb(): Promise<UsbInfo[]> {
  const all = await devices().catch((): USBDevice[] => [])
  return all.map((d) => ({ id: idOf(d), vendorId: hex4(d.vendorId), productId: hex4(d.productId), product: d.productName ?? '', serialNumber: d.serialNumber ?? '', dfu: isDfu(d) }))
}

export async function openDfu(id: string): Promise<DfuHandle> {
  const device = (await devices()).find((d) => idOf(d) === id)
  if (!device) throw new Error('The board is no longer there. Start it in DFU mode again.')
  return openDfuDevice(device)
}

export async function openDfuDevice(device: USBDevice): Promise<DfuHandle> {
  try {
    await device.open()
  } catch (e) {
    const text = e instanceof Error ? e.message : String(e)
    throw new Error(process.platform === 'win32' ? `Windows has no driver for the board in DFU mode. Install STM32CubeProgrammer, or give the device the WinUSB driver with Zadig. (${text})`
      : process.platform === 'linux' && /permission|access/i.test(text) ? "You don't have permission to use the board. Add a udev rule for the USB device 0483:df11." : `Couldn't open the board: ${text}`, { cause: e })
  }
  try {
    const descriptor = async (value: number, index: number, length: number) => {
      const r = await device.controlTransferIn({ requestType: 'standard', recipient: 'device', request: 6, value, index }, length)
      return r.data ? new Uint8Array(r.data.buffer, r.data.byteOffset, r.data.byteLength) : new Uint8Array()
    }
    const head = await descriptor(0x0200, 0, 9)
    const all = dfuInterfaces(await descriptor(0x0200, 0, head[2]! | (head[3]! << 8)))
    // its alternates are the flash, the option bytes, the one-time memory
    const flash = all.find((i) => i.alternate === 0)
    if (!flash) throw new Error("The board isn't in DFU mode.")
    const name = new TextDecoder('utf-16le').decode((await descriptor(0x0300 | flash.name, 0x0409, 255)).subarray(2))
    await device.claimInterface(flash.number)
    const setup = (request: number, value: number): USBControlTransferParameters => ({ requestType: 'class', recipient: 'interface', request, value, index: flash.number })
    const port: DfuPort = {
      out: async (request, value, data) => {
        const r = await device.controlTransferOut(setup(request, value), data as Uint8Array<ArrayBuffer> | undefined)
        if (r.status !== 'ok') throw new Error(`The board refused a request (${r.status}).`)
      },
      in: async (request, value, length) => {
        const r = await device.controlTransferIn(setup(request, value), length)
        if (r.status !== 'ok' || !r.data) throw new Error(`The board refused a request (${r.status}).`)
        return new Uint8Array(r.data.buffer, r.data.byteOffset, r.data.byteLength)
      },
    }
    return { device: new DfuDevice(port, parseMemory(name), flash.transferSize), close: () => device.close().catch(() => undefined) }
  } catch (e) {
    await device.close().catch(() => undefined)
    throw e
  }
}
