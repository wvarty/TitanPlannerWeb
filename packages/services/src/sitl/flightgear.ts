/**
 * Where a simulated vehicle is, by what the simulator sends FlightGear (--enable-fgview): net_fdm.h's FGNetFDM, version
 * 24, big-endian, once for each step, to 127.0.0.1:5503 + 10 × instance. ArduPilot SITL_State_common / sitl.cpp.
 */
import type { CameraPose } from '@tgcs/core/api/services-camera.ts'
import { createSocket } from 'node:dgram'

const VERSION = 24, SIZE = 408
/** poses a second that are passed on, of the simulator's up to 1200 */
const RATE = 100
export const flightGearPort = (instance: number): number => 5503 + 10 * instance

/** `alt`: m above sea level. Undefined for anything that isn't such a packet. */
export function parseFdm(b: Buffer): { lat: number; lng: number; alt: number; roll: number; pitch: number; yaw: number } | undefined {
  if (b.length !== SIZE || b.readUInt32BE(0) !== VERSION) return undefined
  const deg = 180 / Math.PI
  return { lng: b.readDoubleBE(8) * deg, lat: b.readDoubleBE(16) * deg, alt: b.readDoubleBE(24), roll: b.readFloatBE(36), pitch: b.readFloatBE(40), yaw: b.readFloatBE(44) }
}

/** Hears one simulator until the returned function is called. `home`: m above sea level. */
export async function hearFlightGear(instance: number, home: number, take: (poses: CameraPose[]) => void): Promise<() => void> {
  const port = flightGearPort(instance), socket = createSocket('udp4')
  await new Promise<void>((resolve, reject) => {
    socket.once('error', (e: NodeJS.ErrnoException) => { socket.close(); reject(e.code === 'EADDRINUSE' ? new Error(`UDP port ${port} is in use`) : e) })
    socket.bind(port, '127.0.0.1', () => { socket.removeAllListeners('error'); socket.on('error', () => {}); resolve() })
  })
  // its time field stays 0, so the packets are counted; they come in bursts, so what is left out goes by that count
  let step = 0, every = 4, since = performance.now(), from = 0, told = true
  let poses: CameraPose[] = []
  socket.on('message', (b) => {
    const p = parseFdm(b)
    if (!p) return
    step++
    const now = performance.now()
    if (now - since > 500) {
      every = Math.max(1, Math.round(((step - from) / (now - since)) * 1000 / RATE))
      since = now
      from = step
    }
    if (step % every) return
    const { alt, ...at } = p
    poses.push({ step, at: Date.now(), ...at, height: alt - home })
    if (!told) return
    told = false
    setImmediate(() => {
      told = true
      take(poses.splice(0))
    })
  })
  return () => {
    poses = []
    socket.close()
  }
}
