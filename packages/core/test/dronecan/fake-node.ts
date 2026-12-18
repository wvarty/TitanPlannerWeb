/** A node on a bus in memory, as ArduPilot's AP_Periph behaves: parameters, files, its firmware, and its counts. */
import {
  ALLOCATION, BEGIN_FIRMWARE_UPDATE, bytesOf, CAN_STATS, decode, encode, EXECUTE_OPCODE, FILE_DIRECTORY, FILE_READ, FILE_WRITE, GET_NODE_INFO, GET_SET, LOG_MESSAGE, NODE_STATUS, RESTART_NODE, textOf, toFrames,
  TransferReader, typeOf, type CanBus, type CanFrame, type DsdlStruct, type Transfer,
} from '../../src/dronecan/index.ts'
import { Emitter } from '../../src/util/event.ts'

/** Frames between parties, each hearing the others'. */
export class MemoryBus {
  readonly #all: { emitter: Emitter<CanFrame> }[] = []
  party(): CanBus {
    const me = { emitter: new Emitter<CanFrame>() }
    this.#all.push(me)
    return { onFrame: me.emitter.event, send: (f) => queueMicrotask(() => this.#all.forEach((p) => p !== me && p.emitter.emit({ ...f, data: f.data.slice() }))) }
  }
}
export class FakeNode {
  readonly params = new Map<string, number | string>([['CAN_NODE', 0], ['GPS_TYPE', 1], ['NAME', 'x'], ['RATE', 2.5]])
  readonly files = new Map<string, Uint8Array>([['/log.txt', bytesOf('hello')]])
  readonly heard: string[] = []
  saved = 0
  mode = 0
  firmware: Uint8Array | undefined
  silent = false
  uptime = 10
  #reader = new TransferReader()
  #transfer = 0
  #reading: { at: number; parts: Uint8Array[] } | undefined
  readonly #bus: CanBus
  readonly id: number
  constructor(bus: CanBus, id: number) {
    this.#bus = bus
    this.id = id
    bus.onFrame((f) => {
      const t = this.#reader.add(f)
      if (t && !this.silent) this.#take(t)
    })
  }
  send(type: string, kind: Transfer['kind'], dest: number, data: DsdlStruct, transferId = this.#transfer++ & 31): void {
    const t = typeOf(type)
    for (const f of toFrames({ type: t, kind, source: this.id, dest, priority: 20, transferId, payload: encode(kind === 'response' ? t.response : t.request, data), fd: false })) this.#bus.send(f)
  }
  second(): void {
    if (this.silent) return
    this.uptime++
    this.send(NODE_STATUS, 'message', 0, { uptime_sec: this.uptime, health: 0, mode: this.mode, sub_mode: 0, vendor_specific_status_code: 7 })
  }
  log(text: string): void {
    this.send(LOG_MESSAGE, 'message', 0, { level: { value: 2 }, source: bytesOf('gps'), text: bytesOf(text) })
  }
  stats(): void {
    this.send(CAN_STATS, 'message', 0, { interface: 0, tx_requests: 5, tx_success: 4, rx_received: 99, rx_errors: 1 })
  }
  #take(t: Transfer): void {
    if (t.kind === 'message' ? t.type.name !== ALLOCATION : t.dest !== this.id) return
    const data = decode(t.kind === 'response' ? t.type.response : t.type.request, t.payload)
    const answer = (r: DsdlStruct) => this.send(t.type.name, 'response', t.source, r, t.transferId)
    this.heard.push(t.type.name)
    switch (t.type.name) {
      case GET_NODE_INFO:
        return answer({
          status: { uptime_sec: this.uptime, health: 0, mode: this.mode, sub_mode: 0, vendor_specific_status_code: 7 }, name: bytesOf('org.ardupilot.MatekL431-GPS'),
          software_version: { major: 1, minor: 7, optional_field_flags: 1, vcs_commit: 0xabcdef01 }, hardware_version: { major: 4, minor: 19, unique_id: Uint8Array.from({ length: 16 }, (_, i) => i) },
        })
      case GET_SET: {
        const asked = textOf(data.name as Uint8Array)
        const name = asked || [...this.params.keys()][Number(data.index)]
        if (!name || !this.params.has(name)) return answer({})
        const v = data.value as Record<string, unknown>
        if (asked && !('empty' in v)) this.params.set(name, v.string_value instanceof Uint8Array ? textOf(v.string_value) : Number(v.integer_value ?? v.real_value ?? v.boolean_value))
        const now = this.params.get(name)!
        const wire = (x: number | string): DsdlStruct => typeof x === 'string' ? { string_value: bytesOf(x) } : name === 'RATE' ? { real_value: x } : { integer_value: BigInt(x) }
        return answer({ name: bytesOf(name), value: wire(now), ...(name === 'CAN_NODE' && { default_value: { integer_value: 0n }, min_value: { integer_value: 0n }, max_value: { integer_value: 127n } }) })
      }
      case EXECUTE_OPCODE:
        this.saved++
        return answer({ argument: 0n, ok: true })
      case RESTART_NODE:
        this.uptime = 0
        return answer({ ok: true })
      case FILE_DIRECTORY: {
        const f = [...this.files.keys()][Number(data.entry_index)]
        return answer(f ? { error: { value: 0 }, entry_type: { flags: 1 }, entry_full_path: { path: bytesOf(f) } } : { error: { value: 2 } })
      }
      case FILE_READ: {
        if (t.kind === 'response') {
          const part = data.data as Uint8Array
          if (!this.#reading) return
          this.#reading.parts.push(part)
          this.#reading.at += part.length
          if (part.length === 256) return this.#ask(t.source)
          this.firmware = Uint8Array.from(this.#reading.parts.flatMap((p) => [...p]))
          this.mode = 0
          return
        }
        const f = this.files.get(textOf((data.path as { path: Uint8Array }).path))
        return answer(f ? { error: { value: 0 }, data: f.subarray(Number(data.offset), Number(data.offset) + 256) } : { error: { value: 2 } })
      }
      case FILE_WRITE: {
        const path = textOf((data.path as { path: Uint8Array }).path), piece = data.data as Uint8Array
        this.files.set(path, Uint8Array.from([...(Number(data.offset) === 0 ? [] : this.files.get(path)!), ...piece]))
        return answer({ error: { value: 0 } })
      }
      case BEGIN_FIRMWARE_UPDATE:
        answer({ error: 0 })
        this.mode = 3
        this.#reading = { at: 0, parts: [] }
        return this.#ask(t.source)
    }
  }
  #ask(from: number): void {
    this.send(FILE_READ, 'request', from, { offset: BigInt(this.#reading!.at), path: { path: bytesOf('fw.bin') } })
  }
}
