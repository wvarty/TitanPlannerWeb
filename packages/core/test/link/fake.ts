/** A transport and a scripted vehicle behind it, for driving a Link without sockets. */
import { Emitter } from '../../src/util/event.ts'
import type { Transport, TransportState } from '../../src/link/transport.ts'
import { encodeV2, FrameParser, type EncodeOptions, type MavFrame, type MavMessageName, type MavMessages } from '../../src/mavlink/index.ts'
import { Link, type LinkOptions } from '../../src/link/link.ts'

export class FakeTransport implements Transport {
  readonly id = 'test'
  readonly label = 'Test'
  readonly kind = 'test' as const
  readonly stats = { bytesIn: 0, bytesOut: 0 }
  readonly #data = new Emitter<Uint8Array>()
  readonly #state = new Emitter<TransportState>()
  readonly onData = this.#data.event
  readonly onState = this.#state.event
  readonly sent: MavFrame[] = []
  onSend: ((f: MavFrame) => void) | undefined
  openError: string | undefined
  readonly #parser = new FrameParser()
  async open() {
    if (this.openError) throw new Error(this.openError)
  }
  async close() {}
  async write(b: Uint8Array) {
    for (const f of this.#parser.push(b)) {
      this.sent.push(f)
      this.onSend?.(f)
    }
  }
  feed(b: Uint8Array) { this.#data.emit(b) }
  fail(error: string) { this.#state.emit({ error }) }
  names() { return this.sent.map((f) => f.name) }
  of<N extends MavMessageName>(name: N): MavMessages[N][] { return this.sent.filter((f) => f.is(name)).map((f) => f.as(name)) }
}

export function openLink(o: Partial<LinkOptions> = {}) {
  const t = new FakeTransport()
  const link = new Link({ id: 'L', label: 'Test', kind: 'test', transport: t, ...o })
  // as after connect(), without its waiting
  link.state = 'open'
  t.onData((d) => link.receive(d))
  t.onState((s) => typeof s === 'object' && void link.close(s.error))
  let seq = 0
  const say = <N extends MavMessageName>(name: N, d: Partial<MavMessages[N]>, e: EncodeOptions = {}) =>
    t.feed(encodeV2(name, d, { sysid: 1, compid: 1, seq: seq++ & 255, ...e }))
  const heartbeat = (type = 2, e: EncodeOptions = {}) => say('HEARTBEAT', { type, autopilot: 3, base_mode: 81, custom_mode: 0, system_status: 3, mavlink_version: 3 }, e)
  return { t, link, say, heartbeat, vehicle: () => link.vehicle(1, 1) }
}
