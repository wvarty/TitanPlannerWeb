/**
 * This computer as a node on a DroneCAN bus: it says it is there, keeps a list of the others, gives out node ids, and asks the
 * others things. TP ExtLibs/DroneCAN/DroneCAN.cs.
 */
import { Emitter } from '../util/event.ts'
import { Allocator } from './allocator.ts'
import { bytesOf, decode, encode, textOf, typeOf, type DsdlStruct } from './dsdl.ts'
import { toFrames, TransferReader, type CanBus, type Transfer } from './frame.ts'
import { ALLOCATION, EXECUTE_OPCODE, GET_NODE_INFO, HEALTH, MODE, NODE_STATUS, RESTART_NODE, type Allocation, type GetNodeInfoResponse, type NodeStatus } from './messages.ts'

export interface Received {
  type: string
  kind: Transfer['kind']
  source: number
  dest: number
  transferId: number
  data: DsdlStruct
  /** bytes, without the checksum */
  size: number
}
export interface NodeInfo {
  name: string
  /** "1.7" */
  hardware: string
  hardwareMajor: number
  hardwareMinor: number
  softwareMajor: number
  softwareMinor: number
  /** 8 hex digits, undefined where it doesn't say */
  commit: string | undefined
  imageCrc: bigint | undefined
  /** 32 hex digits */
  uniqueId: string
}
export interface CanNode {
  id: number
  status: NodeStatus
  /** when its last status came, on the clock the node was made with */
  seen: number
  info: NodeInfo | undefined
}
export interface Identity { name: string; major: number; minor: number }

export class NoAnswer extends Error {
  constructor(node: number, what: string) {
    super(`Node ${node} doesn’t answer: ${what}.`)
    this.name = 'NoAnswer'
  }
}

const toHex = (b: ArrayLike<number>): string => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')

export class DroneCan {
  /** TP's id of the planner, SourceNode */
  readonly id: number
  readonly nodes = new Map<number, CanNode>()
  readonly reader = new TransferReader()
  #bus: CanBus
  #identity: Identity
  #clock: () => number
  #started: number
  #transferId = 0
  #nextInfo = 0
  #seconds = 0
  #message = new Emitter<Received>()
  #nodesChanged = new Emitter<void>()
  #offs: (() => void)[]
  #timer: TimerHandle
  #stopped = new AbortController()
  #allocator: Allocator
  #othersAllocate = false
  /** every message, those this computer sends too */
  readonly onMessage = this.#message.event
  readonly onNodes = this.#nodesChanged.event

  constructor(bus: CanBus, o: { identity: Identity; id?: number; clock?: () => number }) {
    this.#bus = bus
    this.id = o.id ?? 127
    this.#identity = o.identity
    this.#clock = o.clock ?? (() => performance.now())
    this.#started = this.#clock()
    this.#allocator = new Allocator((id) => id === this.id || this.nodes.has(id))
    this.#offs = [bus.onFrame((frame) => {
      const t = this.reader.add(frame)
      if (t) this.#received(t)
    })]
    this.#timer = setInterval(() => this.#everySecond(), 1000)
    this.#everySecond()
  }
  stop(): void {
    clearInterval(this.#timer)
    for (const off of this.#offs) off()
    this.#stopped.abort()
  }
  now(): number {
    return this.#clock()
  }

  // ---- sending ----

  #send(type: string, kind: Transfer['kind'], dest: number, data: DsdlStruct, transferId: number, priority: number): void {
    const t = typeOf(type)
    const payload = encode(kind === 'response' ? t.response : t.request, data)
    const source = this.id
    for (const frame of toFrames({ type: t, kind, source, dest, priority, transferId, payload, fd: false })) this.#bus.send(frame)
    this.#message.emit({ type, kind, source, dest, transferId, data, size: payload.length })
  }
  #nextTransferId = (): number => (this.#transferId = (this.#transferId + 1) & 0x1f)
  broadcast(type: string, data: DsdlStruct, priority = 30): void {
    this.#send(type, 'message', 0, data, this.#nextTransferId(), priority)
  }
  respond(to: Received, data: DsdlStruct): void {
    this.#send(to.type, 'response', to.source, data, to.transferId, 30)
  }
  /**
   * Asks a node, again every `every` ms up to `tries` times. TP takes any answer of the type for its own; this one takes only the
   * node's answer to what was asked.
   */
  call(node: number, type: string, data: DsdlStruct, o: { what: string; every?: number; tries?: number; signal?: AbortSignal | undefined }): Promise<DsdlStruct> {
    const { what, every = 1000, tries = 4, signal } = o
    return new Promise((resolve, reject) => {
      const asked = new Set<number>()
      let left = tries
      let timer: TimerHandle | undefined
      const finish = (f: () => void) => {
        clearTimeout(timer)
        off()
        signal?.removeEventListener('abort', canceled)
        this.#stopped.signal.removeEventListener('abort', closed)
        f()
      }
      const canceled = () => finish(() => reject(new Error('Canceled')))
      const closed = () => finish(() => reject(new Error('The CAN bus was disconnected')))
      const ask = () => {
        if (left-- === 0) return finish(() => reject(new NoAnswer(node, what)))
        const id = this.#nextTransferId()
        asked.add(id)
        timer = setTimeout(ask, every)
        this.#send(type, 'request', node, data, id, 30)
      }
      const off = this.#message.event((m) => {
        if (m.kind === 'response' && m.type === type && m.source === node && m.dest === this.id && asked.has(m.transferId)) finish(() => resolve(m.data))
      })
      signal?.addEventListener('abort', canceled, { once: true })
      this.#stopped.signal.addEventListener('abort', closed, { once: true })
      if (signal?.aborted) canceled()
      else if (this.#stopped.signal.aborted) closed()
      else ask()
    })
  }

  // ---- the others ----

  #status(): NodeStatus {
    const uptime = Math.floor((this.#clock() - this.#started) / 1000)
    return { uptime_sec: uptime, health: HEALTH.OK, mode: MODE.OPERATIONAL, sub_mode: 0, vendor_specific_status_code: 0 }
  }
  askInfo(node: number): void {
    this.#send(GET_NODE_INFO, 'request', node, {}, this.#nextTransferId(), 30)
  }
  #everySecond(): void {
    this.broadcast(NODE_STATUS, this.#status())
    // one of them every 10 s, in turn
    if (this.#seconds++ % 10 !== 9) return
    const others = [...this.nodes.keys()].filter((n) => n !== this.id)
    const node = others[this.#nextInfo++ % Math.max(others.length, 1)]
    if (node !== undefined) this.askInfo(node)
  }
  #received(t: Transfer): void {
    const { type, kind, source, dest, transferId, payload, fd } = t
    const data = decode(kind === 'response' ? type.response : type.request, payload, fd)
    const m: Received = { type: type.name, kind, source, dest, transferId, data, size: payload.length }
    // another planner's traffic with the nodes is its own
    if (kind === 'message' || dest === this.id) this.#handle(m)
    this.#message.emit(m)
  }
  #handle(m: Received): void {
    if (m.type === NODE_STATUS && m.source !== 0) {
      const status = m.data as NodeStatus
      const before = this.nodes.get(m.source)
      // one that has started again may have other firmware
      const restarted = before !== undefined && status.uptime_sec < before.status.uptime_sec
      this.nodes.set(m.source, { id: m.source, status, seen: this.#clock(), info: before?.info })
      if (m.source !== this.id && (!before?.info || restarted)) this.askInfo(m.source)
      this.#nodesChanged.emit()
    } else if (m.type === GET_NODE_INFO && m.kind === 'request') {
      const { name, major, minor } = this.#identity
      this.respond(m, {
        status: this.#status(), name: bytesOf(name), software_version: { major, minor }, hardware_version: { unique_id: bytesOf(name.padEnd(16, '\0').slice(0, 16)) },
      })
    } else if (m.type === GET_NODE_INFO && m.kind === 'response') {
      const r = m.data as GetNodeInfoResponse
      const info = nodeInfo(r)
      this.#allocator.known(m.source, info.uniqueId)
      this.nodes.set(m.source, { id: m.source, status: r.status, seen: this.#clock(), info })
      this.#nodesChanged.emit()
    } else if (m.type === ALLOCATION && m.source !== 0) {
      // the autopilot, or another one, gives out the ids here; two would give a node two. TP answers all the same.
      this.#othersAllocate = true
    } else if (m.type === ALLOCATION && !this.#othersAllocate) {
      const answer = this.#allocator.request(m.data as Allocation)
      if (answer) this.#send(ALLOCATION, 'message', 0, answer, m.transferId, 30)
    }
  }

  // ---- a node's commands ----

  /** Has it keep its parameters. False where it says it couldn't. */
  async saveConfig(node: number): Promise<boolean> {
    const r = await this.call(node, EXECUTE_OPCODE, { opcode: typeOf(EXECUTE_OPCODE).constants.get('OPCODE_SAVE')! }, { what: 'save its parameters' })
    return r.ok === true
  }
  /**
   * Asked for once. It may restart before it answers, and then its uptime tells. TP asks up to four times, which can restart it
   * again once it is back.
   */
  async restart(node: number): Promise<boolean> {
    const before = this.nodes.get(node)?.status.uptime_sec ?? 0
    const asked = new AbortController()
    const back = new Promise<boolean>((resolve) => {
      const off = this.onNodes(() => {
        const now = this.nodes.get(node)
        if (now && now.status.uptime_sec < before) resolve(true)
      })
      asked.signal.addEventListener('abort', off, { once: true })
    })
    try {
      const magic = typeOf(RESTART_NODE).constants.get('MAGIC_NUMBER')!
      return await Promise.race([back, this.call(node, RESTART_NODE, { magic_number: magic }, { what: 'restart', every: 4000, tries: 1, signal: asked.signal }).then((r) => r.ok === true)])
    } finally {
      asked.abort()
    }
  }
}

export function nodeInfo(r: GetNodeInfoResponse): NodeInfo {
  const { software_version: sw, hardware_version: hw } = r
  const flags = typeOf('uavcan.protocol.SoftwareVersion').constants
  const has = (flag: string) => (sw.optional_field_flags & flags.get(flag)!) !== 0
  return {
    name: textOf(r.name), hardware: `${hw.major}.${hw.minor}`, hardwareMajor: hw.major, hardwareMinor: hw.minor, softwareMajor: sw.major, softwareMinor: sw.minor,
    // some leave the flags out
    commit: has('OPTIONAL_FIELD_FLAG_VCS_COMMIT') || sw.vcs_commit !== 0 ? sw.vcs_commit.toString(16).padStart(8, '0') : undefined,
    imageCrc: has('OPTIONAL_FIELD_FLAG_IMAGE_CRC') || sw.image_crc !== 0n ? sw.image_crc : undefined,
    uniqueId: toHex(hw.unique_id),
  }
}
export { toHex }
