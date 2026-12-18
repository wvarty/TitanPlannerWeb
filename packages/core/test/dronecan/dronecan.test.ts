import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import signatures from './signatures.json' with { type: 'json' }
import {
  ALLOCATION, BEGIN_FIRMWARE_UPDATE, bytesOf, crc16, decode, DroneCan, encode, frameLine, fromFloat16, getParams, GET_NODE_INFO, listFiles, parseLine, readFile, RTCM_STREAM, setParam, textOf, toFloat16, toFrames, TransferReader,
  typeNames, typeOf, updateFirmware, writeFile, type CanFrame, type Transfer,
} from '../../src/dronecan/index.ts'
import { FakeNode, MemoryBus } from './fake-node.ts'

describe('messages and frames', () => {
  it('knows the types by the numbers and signatures TP has', () => {
    const wrong = Object.entries(signatures as unknown as Record<string, [number, string]>).filter(([name, [id, s]]) => {
      // a service's two halves have one
      const t = typeOf(name.replace(/_re[qs]$/, ''))
      return t.id !== id || t.signature !== BigInt(`0x${s}`)
    })
    expect(wrong).toEqual([])
    expect(typeNames().length).toBeGreaterThan(130)
  })
  it('checks with CRC-16-CCITT-FALSE', () => expect(crc16(bytesOf('123456789'))).toBe(0x29b1))
  it('has half precision numbers', () => {
    for (const [v, h] of [[1, 0x3c00], [-2, 0xc000], [65504, 0x7bff], [0.5, 0x3800], [0, 0], [Infinity, 0x7c00]] as const) {
      expect(toFloat16(v)).toBe(h)
      expect(fromFloat16(h)).toBe(v)
    }
  })
  it('splits long messages, and puts them together again in spite of others between', () => {
    const t = typeOf(RTCM_STREAM)
    const make = (source: number, n: number): CanFrame[] => toFrames({ type: t, kind: 'message', source, dest: 0, priority: 30, transferId: 3, payload: encode(t.request, { protocol_id: 3, data: Uint8Array.from({ length: n }, (_, i) => i) }), fd: false })
    const [a, b] = [make(10, 100), make(11, 60)]
    const reader = new TransferReader()
    const got: Transfer[] = []
    for (let i = 0; i < a.length; i++) for (const f of [a[i], b[i]]) if (f) got.push(...[reader.add(f)].filter((x) => x !== undefined))
    expect(got.map((g) => [g.source, (decode(t.request, g.payload).data as Uint8Array).length])).toEqual([[11, 60], [10, 100]])
    a[2]!.data[0]! ^= 1
    expect(a.map((f) => reader.add(f)).filter(Boolean)).toEqual([])
    expect(reader.errors).toBe(1)
  })
  it('writes SLCAN as the adapters have it', () => {
    const f = { id: 0x1e015501, fd: false, data: Uint8Array.of(1, 2, 0xc0) }
    expect(frameLine(f)).toBe('T1E01550130102C0')
    expect(parseLine('T1E01550130102C0')).toEqual(f)
    expect(parseLine('T1E01550130102C0ABCD')).toEqual(f)
    expect(parseLine('T1E0155013010')).toBeUndefined()
  })
})

describe('a node on the bus', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())
  function start() {
    const wire = new MemoryBus()
    const can = new DroneCan(wire.party(), { identity: { name: 'planner', major: 1, minor: 0 }, clock: () => Date.now() })
    const node = new FakeNode(wire.party(), 42)
    const timer = setInterval(() => node.second(), 1000)
    return { wire, can, node, stop: () => (clearInterval(timer), can.stop()) }
  }
  const run = async <T>(p: Promise<T>, ms = 30_000): Promise<T> => {
    const settled = p.then((v) => ({ v }), (e: unknown) => ({ e }))
    await vi.advanceTimersByTimeAsync(ms)
    const r = await settled
    if ('e' in r) throw r.e
    return r.v
  }

  it('is found and named, and its silence shows', async () => {
    const { can, node, stop } = start()
    await vi.advanceTimersByTimeAsync(2500)
    expect(can.nodes.get(42)).toMatchObject({ status: { mode: 0, vendor_specific_status_code: 7 }, info: { name: 'org.ardupilot.MatekL431-GPS', hardware: '4.19', softwareMajor: 1, softwareMinor: 7, commit: 'abcdef01' } })
    node.silent = true
    await vi.advanceTimersByTimeAsync(6000)
    expect(can.now() - can.nodes.get(42)!.seen).toBeGreaterThan(5000)
    stop()
  })
  it('gives its parameters, takes one, and saves', async () => {
    const { can, node, stop } = start()
    await vi.advanceTimersByTimeAsync(1500)
    const { params, complete } = await run(getParams(can, 42))
    expect(complete).toBe(true)
    expect(params.map((p) => [p.name, p.type, p.value])).toEqual([['CAN_NODE', 'integer', 0], ['GPS_TYPE', 'integer', 1], ['NAME', 'string', 'x'], ['RATE', 'real', 2.5]])
    expect(params[0]).toMatchObject({ default: 0, min: 0, max: 127 })
    expect((await run(setParam(can, 42, 'GPS_TYPE', 'integer', 9))).value).toBe(9)
    expect(node.params.get('GPS_TYPE')).toBe(9)
    expect(await run(can.saveConfig(42))).toBe(true)
    expect(node.saved).toBe(1)
    await expect(run(setParam(can, 42, 'NOPE', 'integer', 1))).rejects.toThrow('has no NOPE')
    node.silent = true
    await expect(run(getParams(can, 42))).rejects.toThrow('Node 42 doesn’t answer')
    stop()
  })
  it('has files read and written', async () => {
    const { can, node, stop } = start()
    await vi.advanceTimersByTimeAsync(1500)
    expect((await run(listFiles(can, 42, '/'))).map((f) => f.path)).toEqual(['/log.txt'])
    expect(textOf(await run(readFile(can, 42, '/log.txt')))).toBe('hello')
    const data = Uint8Array.from({ length: 1000 }, (_, i) => i & 255)
    await run(writeFile(can, 42, '/new.bin', data))
    expect(node.files.get('/new.bin')).toEqual(data)
    expect(await run(readFile(can, 42, '/new.bin'))).toEqual(data)
    await expect(run(readFile(can, 42, '/none'))).rejects.toThrow('there is no such file')
    stop()
  })
  it('reads its new firmware', async () => {
    const { can, node, stop } = start()
    await vi.advanceTimersByTimeAsync(1500)
    for (const size of [5000, 512]) {
      const image = Uint8Array.from({ length: size }, (_, i) => (i * 7) & 255)
      const parts: number[] = []
      expect(await run(updateFirmware(can, 42, image, { onProgress: (p) => parts.push(p) }))).toBe('sent')
      expect(node.firmware).toEqual(image)
      expect(parts.at(-1)).toBe(1)
    }
    expect(node.heard).toContain(BEGIN_FIRMWARE_UPDATE)
    node.silent = true
    expect(await run(updateFirmware(can, 42, new Uint8Array(10), {}), 70_000)).toBe('no answer')
    stop()
  })
  it('restarts, asked once', async () => {
    const { can, node, stop } = start()
    await vi.advanceTimersByTimeAsync(3500)
    expect(await run(can.restart(42))).toBe(true)
    expect(node.heard.filter((t) => t.endsWith('RestartNode'))).toHaveLength(1)
    stop()
  })
  it('gets an id from here when it has none', async () => {
    const { wire, can, stop } = start()
    const bus = wire.party()
    const type = typeOf(ALLOCATION)
    const reader = new TransferReader()
    const answers: { node_id: number; unique_id: Uint8Array }[] = []
    const id = Uint8Array.from({ length: 16 }, (_, i) => i + 100)
    // anonymous: its id has 14 bits of noise, two of the type, and no source
    const ask = (part: Uint8Array, first: boolean) => {
      const payload = encode(type.request, { node_id: 0, first_part_of_unique_id: first, unique_id: part })
      bus.send({ id: (30 << 24) | (0x1234 << 10) | ((type.id & 3) << 8), fd: false, data: Uint8Array.from([...payload, 0xc0]) })
    }
    bus.onFrame((f) => {
      const t = reader.add(f)
      if (t?.type === type) answers.push(decode(type.request, t.payload) as never)
    })
    for (const [from, to] of [[0, 6], [6, 12], [12, 16]] as const) {
      ask(id.subarray(from, to), from === 0)
      await vi.advanceTimersByTimeAsync(100)
    }
    expect(answers.map((a) => a.unique_id.length)).toEqual([6, 12, 16])
    expect(answers.at(-1)!.node_id).toBeGreaterThan(0)
    expect([42, 127]).not.toContain(answers.at(-1)!.node_id)
    expect(can.nodes.has(answers.at(-1)!.node_id)).toBe(false)
    stop()
  })
  it('says what this computer is', async () => {
    const { wire, stop } = start()
    const bus = wire.party()
    const t = typeOf(GET_NODE_INFO)
    const reader = new TransferReader()
    let name = ''
    bus.onFrame((f) => {
      const got = reader.add(f)
      if (got?.type === t && got.kind === 'response' && got.dest === 9) name = textOf(decode(t.response, got.payload).name)
    })
    for (const f of toFrames({ type: t, kind: 'request', source: 9, dest: 127, priority: 30, transferId: 0, payload: new Uint8Array(), fd: false })) bus.send(f)
    await vi.advanceTimersByTimeAsync(10)
    expect(name).toBe('planner')
    stop()
  })
})
