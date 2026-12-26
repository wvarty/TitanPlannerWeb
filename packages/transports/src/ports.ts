import { readdir, realpath } from 'node:fs/promises'
import { SerialPort } from 'serialport'
import type { SerialPortInfo } from '@tgcs/core/api/link.ts'

type Found = Awaited<ReturnType<typeof SerialPort.list>>[number] & { friendlyName?: string }

/** What the listing reads of the system; replaceable in tests. */
export interface PortSources {
  platform: NodeJS.Platform
  list(): Promise<Found[]>
  /** names in a directory, none if there isn't one */
  dir(path: string): Promise<string[]>
  real(path: string): Promise<string>
}

/** A stalled driver can hold up the system's list. TP GetSystemPortNames: go on with the one before, and don't ask again meanwhile. */
const LIST_TIMEOUT = 2000
let running: Promise<Found[]> | undefined
let last: Found[] = []
async function systemPorts(): Promise<Found[]> {
  if (running) return last
  const p = (running = SerialPort.list())
  const done = p.then((l) => (last = l), () => last).finally(() => (running = undefined))
  let timer: NodeJS.Timeout | undefined
  const late = new Promise<Found[]>((resolve) => (timer = setTimeout(() => resolve(last), LIST_TIMEOUT)))
  return Promise.race([done, late]).finally(() => clearTimeout(timer))
}

const system: PortSources = {
  platform: process.platform,
  list: systemPorts,
  dir: (path) => readdir(path).catch(() => []),
  real: (path) => realpath(path).catch(() => path),
}

/**
 * The serial ports there are, as TP's port list. CommsSerialPort.cs GetPortNames, and Program.cs SerialPort_GetDeviceName
 * for the names. On macOS the cu.* device of each port only: opening its tty.* twin waits for a carrier.
 */
export async function listSerialPorts(from: PortSources = system): Promise<SerialPortInfo[]> {
  const found = await from.list().catch((): Found[] => [])
  const out = new Map<string, SerialPortInfo>()
  const add = (path: string, f?: Found) => {
    const old = out.get(path)
    if (old && !f) return
    out.set(path, {
      path, description: f?.friendlyName || f?.manufacturer || old?.description || '',
      ...(f?.pnpId && /MI_[0-9A-F]{2}/i.test(f.pnpId) && { interface: parseInt(/MI_([0-9A-F]{2})/i.exec(f.pnpId)![1]!, 16) }),
      vendorId: f?.vendorId, productId: f?.productId, serialNumber: f?.serialNumber,
    })
  }
  if (from.platform === 'win32') for (const f of found) add(fixBluetoothName(f.path), f)
  else if (from.platform === 'darwin') {
    const byPath = new Map(found.map((f) => [f.path.replace('/dev/tty.', '/dev/cu.'), f]))
    for (const n of await from.dir('/dev')) if (n.startsWith('cu.')) add(`/dev/${n}`, byPath.get(`/dev/${n}`))
    for (const [path, f] of byPath) add(path, f)
  } else {
    const byPath = new Map(found.map((f) => [f.path, f]))
    for (const n of await from.dir('/dev/serial/by-id')) {
      const path = `/dev/serial/by-id/${n}`
      add(path, byPath.get(await from.real(path)))
    }
    const names = await from.dir('/dev')
    for (const like of [/^ttyACM/, /^ttyUSB/, /^rfcomm/, /usb(?!mon|$)/])
      for (const n of names) if (like.test(n)) add(`/dev/${n}`, byPath.get(`/dev/${n}`))
    for (const f of found) add(f.path, f)
  }
  return [...out.values()]
}

/** Windows gives some Bluetooth ports a stray character at the end: "COM10c". TP FixBlueToothPortNameBug. */
const fixBluetoothName = (path: string): string =>
  path.startsWith('COM') ? `COM${path.slice(3, 6).replace(/\D/g, '')}` : path
