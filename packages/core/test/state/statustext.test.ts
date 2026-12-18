import { describe, expect, it } from 'vitest'
import { CHUNK_SIZE, CHUNK_TIMEOUT, StatusTextAssembler, type StatusTextPacket } from '../../src/state/statustext.ts'
import { frames, Rig } from './vehicle.ts'

/** TP MissionPlannerTests/Mavlink/StatusTextChunkTests.cs */
describe('StatusTextChunkTests', () => {
  // 59 characters, so two chunks: "...Wait " and "or reboot"
  const Long = 'PreArm: AHRS: EKF3 Yaw inconsistent 140 deg. Wait or reboot'
  const Start = Date.UTC(2026, 0, 1)
  const HOUR = 3600_000

  // as ArduPilot's GCS::send_textv splits it: text that fits has id 0, anything longer goes as 50 byte chunks sharing
  // an id, ending on one that is not full
  const Chunks = (text: string, id: number, severity = 2): StatusTextPacket[] => {
    const bytes = new TextEncoder().encode(text)
    const chunks: StatusTextPacket[] = []
    if (bytes.length <= CHUNK_SIZE) id = 0
    for (let offset = 0; ; offset += CHUNK_SIZE) {
      const part = bytes.subarray(offset, offset + CHUNK_SIZE)
      const chunk = new Uint8Array(CHUNK_SIZE)
      chunk.set(part)
      chunks.push({ severity, text: chunk, id, chunk_seq: chunks.length })
      if (part.length < CHUNK_SIZE || id === 0) return chunks
    }
  }

  it('SplitMessageIsReturnedWholeOnItsLastChunk', () => {
    const assembler = new StatusTextAssembler()
    const chunks = Chunks(Long, 7)
    expect(chunks).toHaveLength(2)
    expect(assembler.add(1, 1, chunks[0]!, Start)).toBeNull()
    expect(assembler.hasPending).toBe(true)
    expect(assembler.add(1, 1, chunks[1]!, Start)).toBe(Long)
    expect(assembler.hasPending).toBe(false)
    expect(assembler.takeExpired(Start + HOUR)).toEqual([])
  })
  it('UnchunkedMessagesPassStraightThrough', () => {
    const assembler = new StatusTextAssembler()
    for (const text of ['', 'PreArm: RC not found', 'x'.repeat(50)]) {
      const chunks = Chunks(text, 7)
      expect(chunks).toHaveLength(1)
      expect(chunks[0]!.id).toBe(0)
      expect(assembler.add(1, 1, chunks[0]!, Start)).toBe(text)
      expect(assembler.hasPending).toBe(false)
    }
    // a sender that sets an id on a message that fits in one packet
    expect(assembler.add(1, 1, { ...Chunks('short', 0)[0]!, id: 9 }, Start)).toBe('short')
    expect(assembler.hasPending).toBe(false)
  })
  it('ExactMultipleOfChunkSizeEndsOnAnEmptyChunk', () => {
    const assembler = new StatusTextAssembler()
    const text = 'a'.repeat(50) + 'b'.repeat(50)
    const chunks = Chunks(text, 7)
    expect(chunks).toHaveLength(3)
    expect(assembler.add(1, 1, chunks[0]!, Start)).toBeNull()
    expect(assembler.add(1, 1, chunks[1]!, Start)).toBeNull()
    expect(assembler.add(1, 1, chunks[2]!, Start)).toBe(text)
  })
  it('ChunksCanArriveOutOfOrderAndInterleavedBetweenSenders', () => {
    const assembler = new StatusTextAssembler()
    const a = 'a'.repeat(60) + 'b'.repeat(60)
    const b = 'c'.repeat(70)
    const first = Chunks(a, 7)
    // the same id is also in use by another system and by another component
    const second = Chunks(b, 7)
    expect(first).toHaveLength(3)
    expect(assembler.add(1, 1, first[2]!, Start)).toBeNull()
    expect(assembler.add(2, 1, second[1]!, Start)).toBeNull()
    expect(assembler.add(1, 2, second[0]!, Start)).toBeNull()
    expect(assembler.add(1, 1, first[0]!, Start)).toBeNull()
    expect(assembler.add(2, 1, second[0]!, Start)).toBe(b)
    expect(assembler.add(1, 2, second[1]!, Start)).toBe(b)
    // a repeated chunk changes nothing
    expect(assembler.add(1, 1, first[0]!, Start)).toBeNull()
    expect(assembler.add(1, 1, first[1]!, Start)).toBe(a)
    expect(assembler.hasPending).toBe(false)
  })
  it('CharacterSplitAcrossChunksIsDecodedOnce', () => {
    const assembler = new StatusTextAssembler()
    // the two bytes of the e-acute land either side of the chunk boundary
    const text = 'a'.repeat(49) + '\u00e9 tail'
    const chunks = Chunks(text, 7)
    expect(chunks).toHaveLength(2)
    expect(assembler.add(1, 1, chunks[0]!, Start)).toBeNull()
    expect(assembler.add(1, 1, chunks[1]!, Start)).toBe(text)
  })
  it('IncompleteMessagesAreReleasedAfterTheTimeout', () => {
    const assembler = new StatusTextAssembler()
    const chunks = Chunks(Long, 7, 4)
    const three = Chunks('a'.repeat(50) + 'b'.repeat(50) + 'c'.repeat(10), 8, 6)
    // last chunk lost
    expect(assembler.add(1, 1, chunks[0]!, Start)).toBeNull()
    // first chunk lost, the wait runs from the most recent chunk
    expect(assembler.add(2, 1, chunks[1]!, Start + 200)).toBeNull()
    // middle chunk lost
    expect(assembler.add(3, 1, three[0]!, Start + 400)).toBeNull()
    expect(assembler.add(3, 1, three[2]!, Start + 600)).toBeNull()
    expect(assembler.takeExpired(Start + 1000)).toEqual([])
    expect(assembler.takeExpired(Start + 1100)).toEqual([{ sysid: 1, compid: 1, severity: 4, text: Long.slice(0, 50) }])
    expect(assembler.hasPending).toBe(true)
    expect(assembler.takeExpired(Start + 2000)).toEqual([
      { sysid: 2, compid: 1, severity: 4, text: ` ... ${Long.slice(50)}` },
      { sysid: 3, compid: 1, severity: 6, text: `${'a'.repeat(50)} ... ${'c'.repeat(10)}` },
    ])
    expect(assembler.hasPending).toBe(false)
    expect(assembler.takeExpired(Start + HOUR)).toEqual([])
    // a late chunk still completes its message while it is being held
    expect(assembler.add(1, 1, chunks[1]!, Start)).toBeNull()
    expect(assembler.add(1, 1, chunks[0]!, Start + 900)).toBe(Long)
  })

  const texts = (rig: Rig): string[] => rig.cs.messages.map((m) => m.message)
  // an ASCII text's bytes are its characters, so the packet's string field will do
  const send = (rig: Rig, p: StatusTextPacket, v1 = false) =>
    rig.read('STATUSTEXT', { ...p, text: new TextDecoder().decode(p.text).replace(/\0+$/, '') }, 0, { v1 })

  it('SplitStatusTextIsOneEntryInTheMessageList', () => {
    const rig = new Rig((v) => (v.playback = true))
    const chunks = Chunks(Long, 7)
    send(rig, Chunks('PreArm: RC not found', 0)[0]!)
    send(rig, chunks[0]!)
    // nothing is shown for the first half on its own
    expect(texts(rig)).toEqual(['PreArm: RC not found'])
    send(rig, chunks[1]!)
    expect(texts(rig)).toEqual(['PreArm: RC not found', Long])
  })
  it('Mavlink1StatusTextIsShownAsReceived', () => {
    // MAVLink 1 leaves the extension fields off the wire, so with nothing to join the chunks by they are shown as they arrive
    const rig = new Rig()
    const v1 = (p: StatusTextPacket) => {
      const frame = frames('STATUSTEXT', { ...p, id: 0, chunk_seq: 0, text: new TextDecoder().decode(p.text).replace(/\0+$/, '') }, { v1: true })
      rig.cs.handle(frame[0]!)
    }
    const chunks = Chunks(Long, 7)
    v1(chunks[0]!)
    expect(texts(rig)).toEqual([Long.slice(0, 50)])
    v1(chunks[1]!)
    expect(texts(rig)).toEqual([Long.slice(0, 50), Long.slice(50)])
  })
  it('IncompleteStatusTextIsShownOnceItTimesOut', () => {
    const released = new Rig()
    const overtaken = new Rig()
    for (const rig of [released, overtaken]) {
      rig.heartbeat(false)
      send(rig, Chunks(Long, 7)[0]!)
      rig.heartbeat(false)
      // the last chunk never arrives, nothing is shown while it could still turn up
      expect(texts(rig)).toEqual([])
      rig.vehicle.time += CHUNK_TIMEOUT + 200
    }
    // then any packet releases what did arrive, another vehicle's too
    released.read('HEARTBEAT', {}, 0, { sysid: 9 })
    expect(texts(released)).toEqual([Long.slice(0, 50)])
    // and it is listed ahead of a newer message
    send(overtaken, Chunks('PreArm: RC not found', 0)[0]!)
    expect(texts(overtaken)).toEqual([Long.slice(0, 50), 'PreArm: RC not found'])
  })
})

describe('status texts in messageHigh (TP MAVLinkInterface ProcessStatusText)', () => {
  const read = (rig: Rig, severity: number, text: string, from = {}) => rig.read('STATUSTEXT', { severity, text }, 0, from)

  it('takes warnings and worse, and PreArm, Arm and Tuning of any severity', () => {
    const rig = new Rig()
    read(rig, 6, 'EKF3 IMU0 is using GPS')
    expect(rig.cs.message).toBe('EKF3 IMU0 is using GPS')
    expect(rig.cs.messageHigh).toBe('')
    read(rig, 4, 'GPS Glitch')
    expect(rig.cs.messageHigh).toBe('GPS Glitch')
    expect(rig.cs.messageHighSeverity).toBe(4)
    read(rig, 6, 'PreArm: RC not found')
    expect(rig.cs.messageHigh).toBe('PreArm: RC not found')
    expect(rig.cs.messageHighSeverity).toBe(0)
    rig.cs.options.severity = 6
    read(rig, 6, 'Arming motors')
    expect(rig.cs.messageHigh).toBe('Arming motors')
  })
  it('goes after 10 seconds, and only printable characters show', () => {
    const rig = new Rig()
    read(rig, 2, 'Crash\u00e9\t: Disarming')
    expect(rig.cs.messageHigh).toBe('Crash: Disarming')
    rig.vehicle.time += 10_000
    expect(rig.cs.messageHigh).toBe('Crash: Disarming')
    rig.vehicle.time += 1
    expect(rig.cs.messageHigh).toBe('')
  })
  it("leaves another component's to the host, which shows them under the vehicle with its number", () => {
    const rig = new Rig()
    read(rig, 2, 'Gimbal lost', { compid: 154 })
    expect(rig.cs.messages).toEqual([])
    rig.cs.addComponentText(154, 2, 'Gimbal lost')
    expect(rig.cs.message).toBe('154 : Gimbal lost')
    expect(rig.cs.messageHigh).toBe('154 : Gimbal lost')
    expect(rig.cs.messageHighSeverity).toBe(2)
  })
  it('keeps the last 1000', () => {
    const rig = new Rig()
    for (let i = 0; i < 1005; i++) rig.cs.addStatusText(6, `m${i}`)
    expect(rig.cs.messages).toHaveLength(1000)
    expect(rig.cs.messages[0]!.message).toBe('m5')
  })
  it('raises each whole text, and speaks the serious ones but not PreArm', () => {
    const rig = new Rig()
    const heard: string[] = []
    const spoken: string[] = []
    rig.cs.onStatusText((e) => heard.push(`${e.severity} ${e.text}`))
    Object.assign(rig.cs.options, { speechenable: true, speak: (t: string) => spoken.push(t) })
    read(rig, 2, 'Battery 1 is low')
    read(rig, 2, 'PreArm: RC not found')
    read(rig, 6, 'Arming motors')
    expect(heard).toEqual(['2 Battery 1 is low', '2 PreArm: RC not found', '6 Arming motors'])
    expect(spoken).toEqual(['Battery 1 is low'])
  })
})
