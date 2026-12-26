import { networkInterfaces } from 'node:os'
import { isIPv4 } from 'node:net'
import { Bonjour, type Service } from 'bonjour-service'
import type { NetworkService } from '@tgcs/core/api/connect.ts'

const EVERY = 30_000
/** What a service says of itself, as something to connect to. Undefined without an address. ZeroConf.cs, MainV2.cs. */
export function asNetworkService(kind: NetworkService['kind'], s: Pick<Service, 'name' | 'host' | 'port' | 'addresses' | 'referer' | 'txt'>): NetworkService | undefined {
  const host = [s.referer?.address, ...(s.addresses ?? [])].find((a) => a !== undefined && isIPv4(a))
  if (!host || !s.port) return undefined
  const path = (s.txt as Record<string, unknown> | undefined)?.['path']
  return { kind, id: `${kind}:${host}:${s.port}`, name: s.name, host, port: s.port, ...(typeof path === 'string' && { path }) }
}
const addresses = (): string[] => Object.values(networkInterfaces()).flatMap((l) => l ?? []).filter((a) => a.family === 'IPv4').map((a) => a.address)

/** Asks every network this computer is on, now and every 30 s, who offers MAVLink or an RTSP stream. */
export class Discovery {
  readonly found = new Map<string, NetworkService>()
  readonly #onFound: (s: NetworkService) => void
  readonly #asking = new Map<string, Bonjour>()
  readonly #timer: NodeJS.Timeout

  constructor(onFound: (s: NetworkService) => void) {
    this.#onFound = onFound
    this.#look()
    this.#timer = setInterval(() => this.#look(), EVERY)
  }
  #look(): void {
    const now = new Set(addresses())
    for (const [address, b] of this.#asking) {
      if (now.delete(address)) continue
      b.destroy()
      this.#asking.delete(address)
    }
    // only the new ones are left in `now`; a library instance sends by one interface
    for (const address of now) {
      const b = new Bonjour({ interface: address, bind: '0.0.0.0' } as object, () => {
        // the network went, or the port is taken: the rest go on
      })
      this.#asking.set(address, b)
      for (const kind of ['mavlink', 'rtsp'] as const) {
        const browser = b.find({ type: kind, protocol: 'udp' }, (s) => {
          const service = asNetworkService(kind, s)
          if (!service || this.found.has(service.id)) return
          this.found.set(service.id, service)
          this.#onFound(service)
        })
        const again = setInterval(() => browser.update(), EVERY)
        b.destroy = ((destroy) => (cb?: () => void) => {
          clearInterval(again)
          destroy(cb)
        })(b.destroy.bind(b))
      }
    }
  }
  stop(): void {
    clearInterval(this.#timer)
    for (const b of this.#asking.values()) b.destroy()
    this.#asking.clear()
  }
}
