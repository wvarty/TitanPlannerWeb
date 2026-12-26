/**
 * A TitanLRS transmitter for one simulated vehicle: MAVLink over UDP, as the firmware's own on its USB network, passed on to and
 * from the simulator, with the transmitter's report of its link among it. Not in TP. What is heard is all passed on, however far
 * the vehicle is: only the report gets worse.
 */
import { createSocket, type RemoteInfo, type Socket as UdpSocket } from 'node:dgram'
import { connect, type Socket } from 'node:net'
import { TITANLRS_TX_COMPID } from '@tgcs/core/link/vehicle.ts'
import { encodeV2, FrameParser, MAV_AUTOPILOT, type MavFrame } from '@tgcs/core/mavlink/index.ts'
import { distanceOf } from '@tgcs/core/mission/geodesy.ts'
import { RadioLink, type RadioOptions } from '@tgcs/core/propagation/radio-link.ts'

const HOST = '127.0.0.1'
/** TitanLRS options.cpp tlm_report_interval, and tx_mavlink.cpp LINK_INFORMATION_INTERVAL */
const REPORT_MS = 240, INFORMATION_MS = 5000
const AGAIN_MS = 500
/** the most in one packet */
const MOST = 1200

export class SimulatedRadio {
  readonly port: number
  readonly #udp: UdpSocket
  readonly #sitl: number
  readonly #home: { lat: number; lng: number }
  readonly #link: RadioLink
  readonly #parser = new FrameParser()
  readonly #timer: NodeJS.Timeout
  #tcp: Socket | undefined
  #again: NodeJS.Timeout | undefined
  /** who spoke last */
  #peer: RemoteInfo | undefined
  #sysid = 0
  #at: { ground: number; height: number } | undefined
  #informed = -Infinity
  #seq = 0
  #closed = false

  /** `sitl`: the simulator's TCP port. `home`: where the transmitter is. */
  static async open(sitl: number, home: { lat: number; lng: number }, options: RadioOptions): Promise<SimulatedRadio> {
    const udp = createSocket('udp4')
    await new Promise<void>((resolve, reject) => {
      udp.once('error', reject)
      udp.bind(0, HOST, () => {
        udp.off('error', reject)
        resolve()
      })
    })
    return new SimulatedRadio(udp, sitl, home, options)
  }
  private constructor(udp: UdpSocket, sitl: number, home: { lat: number; lng: number }, options: RadioOptions) {
    this.#udp = udp
    this.port = udp.address().port
    this.#sitl = sitl
    this.#home = home
    this.#link = new RadioLink(options)
    udp.on('error', () => {})
    udp.on('message', (data, from) => {
      this.#peer = from
      // the simulator has one place on its port, which stays free for another until somebody is here
      if (!this.#tcp) this.#reach()
      else if (this.#tcp.readyState === 'open') this.#tcp.write(data)
    })
    this.#parser.onUnknown = (bytes) => this.#send(bytes)
    this.#timer = setInterval(() => this.#report(), REPORT_MS)
  }

  #reach(): void {
    const tcp = (this.#tcp = connect(this.#sitl, HOST))
    tcp.setNoDelay(true)
    tcp.on('error', () => {})
    tcp.on('data', (data) => {
      let part: Uint8Array[] = [], size = 0
      const flush = () => {
        if (size) this.#send(Buffer.concat(part))
        part = []
        size = 0
      }
      for (const frame of this.#parser.push(data)) {
        this.#hear(frame)
        if (size + frame.bytes.length > MOST) flush()
        part.push(frame.bytes)
        size += frame.bytes.length
      }
      flush()
    })
    // a vehicle that reboots drops it; the transmitter stays
    tcp.on('close', () => {
      this.#parser.reset()
      if (!this.#closed) this.#again = setTimeout(() => this.#reach(), AGAIN_MS)
    })
  }
  #hear(frame: MavFrame): void {
    if (frame.is('HEARTBEAT')) {
      if (this.#sysid === 0 && frame.as('HEARTBEAT').autopilot !== MAV_AUTOPILOT.INVALID) this.#sysid = frame.sysid
    } else if (frame.is('GLOBAL_POSITION_INT') && frame.sysid === this.#sysid) {
      const { lat, lon, relative_alt } = frame.as('GLOBAL_POSITION_INT')
      // none yet
      if (lat !== 0 || lon !== 0) this.#at = { ground: distanceOf(this.#home, { lat: lat / 1e7, lng: lon / 1e7 }), height: relative_alt / 1000 }
    }
  }
  #report(): void {
    if (!this.#sysid || !this.#at || this.#tcp?.readyState !== 'open') return
    const from = () => ({ sysid: this.#sysid, compid: TITANLRS_TX_COMPID, seq: this.#seq++ & 255 })
    this.#send(encodeV2('MLRS_RADIO_LINK_STATS', this.#link.stats(this.#at.ground, this.#at.height), from()))
    const now = performance.now()
    if (now - this.#informed < INFORMATION_MS) return
    this.#informed = now
    this.#send(encodeV2('MLRS_RADIO_LINK_INFORMATION', this.#link.information(), from()))
  }
  #send(data: Uint8Array): void {
    if (this.#peer && !this.#closed) this.#udp.send(data, this.#peer.port, this.#peer.address, () => {})
  }

  async close(): Promise<void> {
    if (this.#closed) return
    this.#closed = true
    clearInterval(this.#timer)
    clearTimeout(this.#again)
    this.#tcp?.destroy()
    await new Promise<void>((done) => this.#udp.close(() => done()))
  }
}
