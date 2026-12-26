import { createServer, connect, type Socket } from 'node:net'
import { afterEach, expect, it, vi } from 'vitest'
import type { VideoPacket } from '@tgcs/core/api/services-video.ts'
import { playRtsp } from '../../src/video/rtsp.ts'
import { splitNals } from '../../src/video/nal.ts'
import { RtspServer } from '../../src/video/rtsp-server.ts'

const SPS = Buffer.from('Z0LAHtkAoD2wEQAAAwABAAADADwPFi5I', 'base64'), PPS = Buffer.from('aMuMsg==', 'base64')
/** slices: of a key picture, longer than a packet, and of another */
const KEY = Buffer.concat([Buffer.of(0x65, 0x88), Buffer.alloc(9000, 0x5a)]), OTHER = Buffer.concat([Buffer.of(0x41, 0x9a), Buffer.alloc(100, 0x33)])
let server: RtspServer | undefined, timer: NodeJS.Timeout | undefined
const sockets: Socket[] = []
afterEach(async () => {
  clearInterval(timer)
  sockets.splice(0).forEach((s) => s.destroy())
  await server?.close()
  server = undefined
})
const open = async () => (server = await RtspServer.open(0))
/** Fifty pictures a second, a key frame when one is asked for. */
function stream(s: RtspServer): void {
  let key = true
  s.onKey = () => { key = true }
  s.setStream(SPS, PPS, 6_000_000, 30)
  timer = setInterval(() => {
    s.send(key ? [SPS, PPS, KEY] : [OTHER], key, performance.now())
    key = false
  }, 20)
}
const play = async (s: RtspServer, count: number): Promise<VideoPacket[]> => {
  const got: VideoPacket[] = [], end = new AbortController()
  await playRtsp(`rtsp://127.0.0.1:${s.port}/video`, (p) => { got.push(p); if (got.length >= count) end.abort() }, end.signal)
  return got
}
/** What it answers to requests by hand. */
async function ask(port: number, ...requests: string[]): Promise<string> {
  const s = connect(port, '127.0.0.1')
  sockets.push(s)
  let text = ''
  s.setEncoding('latin1').on('data', (d: string) => (text += d)).on('error', () => {})
  requests.forEach((r, i) => s.write(`${r.replace('URL', `rtsp://127.0.0.1:${port}/video`)}\r\nCSeq: ${i + 1}\r\n\r\n`))
  await vi.waitFor(() => { if (text.split('RTSP/1.0 ').length <= requests.length) throw new Error(text) })
  return text
}

it('plays in the app’s own player, whole and from a key frame on', async () => {
  const s = await open(), changed = vi.fn()
  s.onChange = changed
  stream(s)
  expect(s.watching).toBe(0)
  const got = await play(s, 5)
  expect(got[0]).toMatchObject({ t: 'config', codec: 'avc1.42C01E' })
  const [first, second] = got.slice(1) as { key: boolean; data: Uint8Array }[]
  expect(first!.key).toBe(true)
  expect(splitNals(first!.data).at(-1)!.length).toBe(KEY.length)
  expect(Buffer.from(splitNals(first!.data).at(-1)!).equals(KEY)).toBe(true)
  expect(second!.key).toBe(false)
  await vi.waitFor(() => expect(s.watching).toBe(0))
  // there is a stream, one watches, and has gone
  expect(changed.mock.calls.length).toBeGreaterThanOrEqual(3)
})
it('sends the pictures in the connection where that is asked for', async () => {
  const s = await open()
  stream(s)
  const text = await ask(s.port, 'SETUP URL/trackID=0 RTSP/1.0\r\nTransport: RTP/AVP/TCP;unicast;interleaved=4-5', 'PLAY URL RTSP/1.0')
  expect(text).toContain('Transport: RTP/AVP/TCP;unicast;interleaved=4-5')
  await vi.waitFor(() => expect(s.watching).toBe(1))
  let bytes = Buffer.alloc(0)
  sockets[0]!.removeAllListeners('data').on('data', (d: Buffer | string) => { bytes = Buffer.concat([bytes, typeof d === 'string' ? Buffer.from(d, 'latin1') : d]) })
  await vi.waitFor(() => expect(bytes.length).toBeGreaterThan(500))
  // packets on the channel that was asked for, each after its length
  const at = bytes.indexOf(Buffer.of(0x24, 4)), length = bytes.readUInt16BE(at + 2)
  expect(bytes[at + 4]).toBe(0x80)
  expect([...bytes.subarray(at + 4 + length, at + 6 + length)]).toEqual([0x24, 4])
})
it('turns players away while there is no picture, and hangs up on them when it ends', async () => {
  const s = await open()
  expect(await ask(s.port, 'OPTIONS URL RTSP/1.0', 'DESCRIBE URL RTSP/1.0')).toMatch(/200 OK[^]*503 Service Unavailable/)
  stream(s)
  const text = await ask(s.port, 'DESCRIBE URL RTSP/1.0', 'PLAY URL RTSP/1.0', 'SETUP URL RTSP/1.0\r\nTransport: RTP/AVP;multicast', 'RECORD URL RTSP/1.0')
  expect(text).toContain(`sprop-parameter-sets=${SPS.toString('base64')},${PPS.toString('base64')}`)
  expect(text.match(/RTSP\/1\.0 \d+/g)).toEqual(['RTSP/1.0 200', 'RTSP/1.0 455', 'RTSP/1.0 461', 'RTSP/1.0 501'])
  const playing = play(s, 1e9)
  await vi.waitFor(() => expect(s.watching).toBe(1))
  clearInterval(timer)
  s.end()
  await expect(playing).rejects.toThrow()
  expect([s.live, s.watching]).toEqual([false, 0])
})
it('says which port is in use', async () => {
  const other = createServer()
  await new Promise<void>((r) => { other.listen(0, '0.0.0.0', r) })
  const { port } = other.address() as { port: number }
  await expect(RtspServer.open(port)).rejects.toThrow(`Port ${port} is in use`)
  other.close()
})
