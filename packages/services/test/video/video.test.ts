import { execFileSync, spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { createServer, type Server } from 'node:http'
import { createServer as createTcp } from 'node:net'
import { createSocket } from 'node:dgram'
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { VideoPacket, VideoStatus } from '@tgcs/core/api/services-video.ts'
import type { VideoSource } from '@tgcs/core/camera/stream.ts'
import { downloadDefinition, redirectAddress } from '../../src/video/definition.ts'
import { Multipart } from '../../src/video/http.ts'
import { Video } from '../../src/video/index.ts'
import { AnnexB, codecString, join as concat, Pictures, splitNals } from '../../src/video/nal.ts'
import { forPort, words } from '../../src/video/pipeline.ts'
import { jpegHead, parseRtp, RtpReceiver } from '../../src/video/rtp.ts'
import { inOrder } from '../../src/video/sps.ts'
import { authorization, credentials, sdpVideo } from '../../src/video/rtsp.ts'

const has = (program: string): boolean => { try { execFileSync(program, [program === 'ffmpeg' ? '-version' : '--version'], { stdio: 'ignore' }); return true } catch { return false } }
const ffmpeg = has('ffmpeg'), gst = has('gst-launch-1.0')
const freePort = (): Promise<number> => new Promise((resolve) => { const s = createSocket('udp4'); s.bind(0, () => { const { port } = s.address(); s.close(() => { resolve(port) }) }) })
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

const bytes = (...b: number[]): Uint8Array => Uint8Array.from(b)
const SPS = bytes(0x67, 0x64, 0, 0x28, 1, 2), PPS = bytes(0x68, 1, 2, 3), IDR = bytes(0x65, 0x88, 1, 2, 3, 4, 5, 6, 7, 8), P = bytes(0x41, 0x9a, 9, 8, 7)
const rtp = (seq: number, time: number, marker: boolean, payload: Uint8Array): Uint8Array =>
  concat([bytes(0x80, (marker ? 128 : 0) | 96, seq >> 8, seq & 255, 0, 0, time >> 8, time & 255, 0, 0, 0, 7), payload])
const units = (p: VideoPacket[]): string[] => p.map((x) => (x.t === 'unit' ? `${x.key ? 'key' : 'delta'}:${splitNals(x.data).map((n) => n[0]!.toString(16)).join(',')}` : x.t === 'config' ? x.codec : x.t))

describe('RTP', () => {
  it('reads the header with CSRC, extension and padding, and leaves RTCP', () => {
    const b = concat([bytes(0xb1, 0xe0, 0, 5, 0, 0, 0, 9, 0, 0, 0, 1, 1, 1, 1, 1, 0, 0, 0, 1, 2, 2, 2, 2), bytes(7, 8, 9), bytes(0, 2)])
    expect(parseRtp(b)).toMatchObject({ seq: 5, marker: true, time: 9, ssrc: 1, type: 96 })
    expect([...parseRtp(b)!.payload]).toEqual([7, 8, 9])
    expect(parseRtp(concat([bytes(0x80, 200), new Uint8Array(20)]))).toBeNull()
  })
  it('puts STAP-A, FU-A and single units into pictures', () => {
    const out: VideoPacket[] = [], r = new RtpReceiver('H264', (p) => out.push(p))
    r.push(rtp(1, 1, false, concat([bytes(0x78, 0, SPS.length), SPS, bytes(0, PPS.length), PPS])))
    r.push(rtp(2, 1, false, concat([bytes(0x7c, 0x85), IDR.subarray(1, 5)])))
    r.push(rtp(3, 1, true, concat([bytes(0x7c, 0x45), IDR.subarray(5)])))
    r.push(rtp(4, 2, true, P))
    expect(units(out)).toEqual(['avc1.640028', 'key:67,68,65', 'delta:41'])
    expect(splitNals((out[1] as { data: Uint8Array }).data)[2]).toEqual(IDR)
  })
  it('orders late packets and drops only the picture that lost one', async () => {
    const out: VideoPacket[] = [], r = new RtpReceiver('H264', (p) => out.push(p), [SPS, PPS])
    r.push(rtp(0xfffe, 1, true, IDR))
    r.push(rtp(0, 3, true, P)); r.push(rtp(0xffff, 2, true, P))
    expect(units(out)).toEqual(['avc1.640028', 'key:67,68,65', 'delta:41', 'delta:41'])
    r.push(rtp(1, 4, false, concat([bytes(0x5c, 0x81), P.subarray(1)]))); r.push(rtp(3, 4, true, concat([bytes(0x5c, 0x41), P.subarray(1)]))); r.push(rtp(4, 5, true, P))
    expect(out).toHaveLength(4)
    await wait(100)
    expect(out).toHaveLength(5)
    expect(r.lost).toBe(1)
  })
  it('has whole Huffman tables for JPEG', () => {
    const h = jpegHead(1, 16, 16, new Uint8Array(128).fill(1), 0)
    expect(h.length).toBe(2 + 2 * 69 + 19 + 2 * (33 + 183) + 14)
  })
})

describe('NAL units', () => {
  it('finds them in a stream cut anywhere, and pictures by their first slice', () => {
    const whole = concat([SPS, PPS, IDR, P, P, P].flatMap((n) => [bytes(0, 0, 0, 1), n]))
    for (const step of [1, 2, 3, 7, 1000]) {
      const out: VideoPacket[] = [], a = new AnnexB(new Pictures(null, (p) => out.push(p)))
      for (let i = 0; i < whole.length; i += step) a.push(whole.subarray(i, i + step))
      expect(units(out)).toEqual(['avc1.640028', 'key:67,68,65', 'delta:41'])
    }
  })
  it('describes H.265', () => {
    // Main, level 4.0, from x265
    expect(codecString('H265', bytes(0x42, 1, 1, 1, 0x60, 0, 0, 3, 0, 0x90, 0, 0, 3, 0, 0, 3, 0, 0x78, 0xa0))).toBe('hev1.1.6.L120.90')
  })
})

describe('H.264 without a word about reordering', () => {
  const sets = (...args: string[]): Uint8Array => splitNals(execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=1920x1080:rate=30', '-frames:v', '2', ...args, '-f', 'h264', '-'], { maxBuffer: 1 << 28 })).find((n) => (n[0]! & 31) === 7)!
  const says = (sps: Uint8Array): string => {
    const pps = bytes(0x68, 0xee, 0x3c, 0x80), b = concat([bytes(0, 0, 0, 1), sps, bytes(0, 0, 0, 1), pps])
    const r = spawnSync('ffmpeg', ['-v', 'trace', '-f', 'h264', '-i', '-', '-c', 'copy', '-bsf:v', 'trace_headers', '-f', 'null', '-'], { input: b })
    const text = r.stderr.toString()
    return ['pic_width_in_mbs_minus1', 'vui_parameters_present_flag', 'timing_info_present_flag', 'bitstream_restriction_flag', 'max_num_reorder_frames', 'max_dec_frame_buffering'].map((k) => new RegExp(`${k}\\s+\\S+ = (\\d+)`).exec(text)?.[1] ?? '-').join()
  }
  it.runIf(ffmpeg)('gets it, and one that says so stays', () => {
    const x264 = sets('-c:v', 'libx264', '-bf', '0')
    expect(inOrder(x264)).toEqual(x264)
    expect(says(x264)).toBe('119,1,1,1,0,3')
  })
  it.runIf(ffmpeg && process.platform === 'darwin')('for a set without VUI', () => {
    const s = sets('-c:v', 'h264_videotoolbox', '-profile:v', 'high', '-bf', '0')
    expect(says(s)).toMatch(/^119,0,/)
    expect(says(inOrder(s))).toMatch(/^119,1,0,1,0,\d$/)
    expect(inOrder(inOrder(s))).toEqual(inOrder(s))
  })
})

describe('RTSP', () => {
  it('answers Basic and Digest challenges', () => {
    expect(authorization('Basic realm="x"', 'a', 'b', 'DESCRIBE', 'rtsp://h/')).toBe('Basic YTpi')
    // RFC 2069 as corrected
    expect(authorization('Digest realm="testrealm@host.com", nonce="dcd98b7102dd2f0e8b11d0f600bfb0c093"', 'Mufasa', 'CircleOfLife', 'GET', '/dir/index.html')).toContain('response="1949323746fe6a43ef61f9606e7febea"')
  })
  it('takes the credentials out of an address', () => {
    expect(credentials('rtsp://us%40er:p:w@host:1/a@b')).toEqual({ url: 'rtsp://host:1/a@b', user: 'us@er', password: 'p:w' })
    expect(credentials('rtsp://host/a?x=1')).toEqual({ url: 'rtsp://host/a?x=1', user: '', password: '' })
  })
  it('finds the video in an SDP', () => {
    const sdp = 'v=0\r\nm=audio 0 RTP/AVP 0\r\na=control:a\r\nm=video 0 RTP/AVP 96\r\na=rtpmap:96 H264/90000\r\na=fmtp:96 packetization-mode=1; sprop-parameter-sets=Z2QAKA==,aO48\r\na=control:stream=0\r\n'
    expect(sdpVideo(sdp)).toMatchObject({ control: 'stream=0', codec: 'H264' })
    expect(sdpVideo(sdp.replace('H264', 'VP8'))).toContain('VP8')
    expect(sdpVideo('v=0\r\n')).toBe('The stream has no video')
  })
})

describe('MJPEG', () => {
  const jpeg = Buffer.from([0xff, 0xd8, 1, 2, 3, 0xff, 0xd9])
  it.each([true, false])('splits the parts, Content-Length %s', (length) => {
    const body = Buffer.concat([0, 1, 2].flatMap(() => [Buffer.from(`--b\r\nContent-Type: image/jpeg\r\n${length ? 'Content-Length: 7\r\n' : ''}\r\n`), jpeg, Buffer.from('\r\n')]))
    for (const step of [1, 5, 1000]) {
      const out: Uint8Array[] = [], m = new Multipart('b', (p) => out.push(p))
      for (let i = 0; i < body.length; i += step) m.push(body.subarray(i, i + step))
      expect(out.length).toBe(length ? 3 : 2)
      expect([...out[0]!.subarray(0, 7)]).toEqual([...jpeg])
    }
  })
})

describe('camera definitions', () => {
  it('HttpRedirectsRejectDowngradesAndNonHttpSchemes', () => {
    expect(redirectAddress('https://camera.test/old.xml', 'new.xml')).toBe('https://camera.test/new.xml')
    expect(redirectAddress('http://camera.test/old.xml', 'https://cdn.test/camera.xml')).toBe('https://cdn.test/camera.xml')
    expect(redirectAddress('http://camera.test/old.xml', '/new.xml')).toBe('http://camera.test/new.xml')
    expect(() => redirectAddress('https://camera.test/old.xml', 'http://camera.test/new.xml')).toThrow()
    expect(() => redirectAddress('https://camera.test/old.xml', 'file:///camera.xml')).toThrow()
    expect(() => redirectAddress('http://camera.test/old.xml', 'ftp://camera.test/camera.xml')).toThrow()
  })
  it('follows redirects up to five, and stops at 4 MB', async () => {
    const server = createServer((q, r) => {
      const n = Number(q.url!.slice(1))
      if (n > 0) r.writeHead(302, { Location: `/${n - 1}` }).end(); else if (n === 0) r.end('<xml/>'); else r.end(Buffer.alloc(5 << 20))
    })
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    const at = `http://127.0.0.1:${(server.address() as { port: number }).port}`, never = new AbortController().signal
    expect(Buffer.from(await downloadDefinition(fetch, `${at}/5`, never)).toString()).toBe('<xml/>')
    await expect(downloadDefinition(fetch, `${at}/6`, never)).rejects.toThrow('too often')
    await expect(downloadDefinition(fetch, `${at}/-1`, never)).rejects.toThrow('too large')
    server.close()
  })
})

it('sends the pictures of a TP pipeline to a port', () => {
  expect(forPort('videotestsrc ! video/x-raw,format=BGRA ! appsink name=outsink sync=false', 7)).toBe('videotestsrc ! videoconvert ! video/x-raw,format=I420 ! y4menc ! tcpclientsink host=127.0.0.1 port=7 sync=false')
  expect(forPort('a ! tee name=t ! appsink sync=false name=outsink t. ! fakesink', 7)).toContain('port=7 sync=false t. ! fakesink')
  expect(() => forPort('videotestsrc ! fakesink', 7)).toThrow('outsink')
  expect(words('rtspsrc location="rtsp://a/b c" latency=0 ! x')).toEqual(['rtspsrc', 'location="rtsp://a/b c"', 'latency=0', '!', 'x'])
})

describe('sources', () => {
  let dir: string, video: Video, states: VideoStatus[], senders: ChildProcess[], servers: Server[]
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'tgcs-video-'))
    states = []; senders = []; servers = []
    video = new Video({ dataDir: dir, logDir: join(dir, 'logs'), fetch, emit: (_, s) => states.push(s) })
  })
  afterEach(async () => {
    for (const s of senders) s.kill('SIGKILL')
    for (const s of servers) { s.closeAllConnections(); s.close() }
    await video.close()
    await rm(dir, { recursive: true, force: true })
  })
  const send = (program: string, args: string[]): void => { senders.push(spawn(program, args, { stdio: 'ignore' })) }
  const test = (...out: string[]): void => { send('ffmpeg', ['-v', 'error', '-re', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=30', ...out]) }
  const h264 = ['-c:v', 'libx264', '-preset', 'ultrafast', '-tune', 'zerolatency', '-g', '15', '-pix_fmt', 'yuv420p']
  const watch = (): VideoPacket[] => {
    const got: VideoPacket[] = []
    void video.handlers['video.watch']({ channel: 'hud', watcher: 'w' }, { signal: new AbortController().signal, progress: (p: VideoPacket) => { got.push(p); if (p.t !== 'clear') queueMicrotask(() => { void video.handlers['video.ack']({ watcher: 'w', count: 1 }, undefined as never) }) } } as never)
    return got
  }
  const plays = async (source: VideoSource, kind: VideoPacket['t'], codec?: RegExp): Promise<VideoPacket[]> => {
    const got = watch()
    await video.start('hud', source)
    await expect.poll(() => got.filter((p) => p.t === kind).length, { timeout: 15_000 }).toBeGreaterThan(20)
    if (codec) expect(got.find((p) => p.t === 'config')?.codec).toMatch(codec)
    expect(states.at(-1)).toMatchObject({ state: 'playing', error: '' })
    return got
  }

  it.runIf(ffmpeg)('plays H.264 over RTP', async () => {
    const port = await freePort()
    test(...h264, '-f', 'rtp', `rtp://127.0.0.1:${port}`)
    await plays({ kind: 'rtp', port, codec: 'H264' }, 'unit', /^avc1\.42/)
  })
  it.runIf(ffmpeg)('plays H.265 over RTP', async () => {
    const port = await freePort()
    test('-c:v', 'libx265', '-preset', 'ultrafast', '-tune', 'zerolatency', '-x265-params', 'keyint=15:log-level=none', '-pix_fmt', 'yuv420p', '-f', 'rtp', `rtp://127.0.0.1:${port}`)
    await plays({ kind: 'rtp', port, codec: 'H265' }, 'unit', /^hev1\.1\.6\.L/)
  })
  it.runIf(ffmpeg)('plays MPEG-TS over UDP', async () => {
    const port = await freePort()
    test(...h264, '-f', 'mpegts', `udp://127.0.0.1:${port}?pkt_size=1316`)
    await plays({ kind: 'mpegts', port }, 'unit', /^avc1/)
  })
  it.runIf(ffmpeg)('plays H.264 from a TCP server', async () => {
    const port = await freePort()
    test(...h264, '-f', 'h264', `tcp://127.0.0.1:${port}?listen=1`)
    await wait(1000)
    await plays({ kind: 'tcp', host: '127.0.0.1', port }, 'unit', /^avc1/)
  })
  it.runIf(ffmpeg)('plays MJPEG, and takes it up again when the server was away', async () => {
    const port = await freePort(), source = { kind: 'mjpeg', url: `http://127.0.0.1:${port}/x` } as const
    const got = watch()
    await video.start('hud', source)
    await expect.poll(() => states.at(-1)?.error).toContain('refuses')
    expect(states.at(-1)?.state).toBe('connecting')
    const server = createServer((_, r) => {
      r.writeHead(200, { 'Content-Type': 'multipart/x-mixed-replace; boundary="ffmpeg"' })
      const f = spawn('ffmpeg', ['-v', 'error', '-re', '-f', 'lavfi', '-i', 'testsrc2=size=320x240:rate=30', '-c:v', 'mjpeg', '-f', 'mpjpeg', '-'], { stdio: ['ignore', 'pipe', 'ignore'] })
      senders.push(f); f.stdout.pipe(r)
    }).listen(port, '127.0.0.1')
    servers.push(server)
    await expect.poll(() => got.filter((p) => p.t === 'jpeg').length, { timeout: 10_000 }).toBeGreaterThan(20)
    expect(states.at(-1)).toMatchObject({ state: 'playing', error: '' })
  })
  it.runIf(ffmpeg)('plays HLS at its own pace', async () => {
    const hls = join(dir, 'hls')
    execFileSync('mkdir', [hls])
    test(...h264, '-f', 'hls', '-hls_time', '1', '-hls_list_size', '4', join(hls, 'live.m3u8'))
    const server = createServer((q, r) => { readFile(join(hls, q.url!.slice(1))).then((d) => r.end(d), () => r.writeHead(404).end()) })
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    servers.push(server)
    await expect.poll(() => existsSync(join(hls, 'live.m3u8')) && readdir(hls).then((f) => f.length), { timeout: 10_000 }).toBeGreaterThan(2)
    const got = await plays({ kind: 'hls', url: `http://127.0.0.1:${(server.address() as { port: number }).port}/live.m3u8` }, 'unit', /^avc1/)
    const count = (): number => got.filter((p) => p.t === 'unit').length, before = count()
    await wait(2000)
    expect(count() - before).toBeGreaterThan(40)
    expect(count() - before).toBeLessThan(80)
  })
  it.runIf(gst)('runs a GStreamer pipeline, and ends it with Stop', async () => {
    const got = await plays({ kind: 'pipeline', text: 'videotestsrc is-live=true ! video/x-raw,width=322,height=242,framerate=30/1 ! videoconvert ! video/x-raw,format=BGRA ! appsink name=outsink' }, 'i420')
    expect(got.find((p) => p.t === 'i420')).toMatchObject({ width: 322, height: 242, data: { length: 322 * 242 * 1.5 } })
    await video.stop('hud')
    expect(states.at(-1)?.state).toBe('off')
    await video.start('hud', { kind: 'pipeline', text: 'nosuchthing ! appsink name=outsink' })
    await expect.poll(() => states.at(-1)?.error, { timeout: 10_000 }).toContain('nosuchthing')
  })

  it('reports an address that does not work, and is not asked again', async () => {
    await video.start('hud', { kind: 'rtsp', url: `rtsp://127.0.0.1:${await freePort()}/x` })
    await expect.poll(() => states.at(-1)?.state).toBe('error')
    expect(states.at(-1)?.error).toContain('refuses')
  })
  it('keeps to the last of quick starts and stops', async () => {
    const port = await freePort(), source = { kind: 'rtp', port, codec: 'H264' } as const
    await Promise.all([video.start('hud', source), video.stop('hud'), video.start('hud', source), video.start('hud', source)])
    expect(states.at(-1)).toMatchObject({ state: 'connecting' })
    await Promise.all([video.start('hud', source), video.stop('hud')])
    expect(states.at(-1)).toMatchObject({ state: 'off' })
    // the port is free again
    await new Promise<void>((resolve, reject) => { const s = createSocket('udp4'); s.once('error', reject); s.bind(port, () => { s.close(() => { resolve() }) }) })
  })
  it('stops while it connects', async () => {
    const silent = createTcp(() => {}); await new Promise<void>((r) => silent.listen(0, '127.0.0.1', r))
    await video.start('hud', { kind: 'rtsp', url: `rtsp://127.0.0.1:${(silent.address() as { port: number }).port}/` })
    await wait(100)
    const before = Date.now()
    await video.stop('hud')
    expect(Date.now() - before).toBeLessThan(500)
    expect(states.at(-1)).toMatchObject({ state: 'off', error: '' })
    silent.close()
  })
  it('begins by itself with the first packet, once', async () => {
    const port = await freePort(), s = createSocket('udp4')
    await video.handlers['video.auto']({ listen: [{ port, codec: 'H264', label: 'UDP' }], open: [] }, undefined as never)
    expect(states).toHaveLength(0)
    s.send(rtp(1, 1, true, IDR), port, '127.0.0.1')
    await expect.poll(() => states.at(-1)).toMatchObject({ state: 'connecting', name: 'UDP', source: { port } })
    await video.stop('hud')
    s.send(rtp(2, 1, true, IDR), port, '127.0.0.1')
    await wait(100)
    expect(states.at(-1)?.state).toBe('off')
    s.close()
  })
  it('skips a window that is behind to the next key frame', async () => {
    const port = await freePort(), got: VideoPacket[] = [], s = createSocket('udp4')
    await video.start('hud', { kind: 'rtp', port, codec: 'H264' })
    void video.handlers['video.watch']({ channel: 'hud', watcher: 'slow' }, { signal: new AbortController().signal, progress: (p: VideoPacket) => { got.push(p) } } as never)
    const push = async (seq: number, nal: Uint8Array): Promise<void> => { await new Promise<void>((r) => { s.send(rtp(seq, seq, true, nal), port, '127.0.0.1', () => { r() }) }); await wait(1) }
    await push(1, SPS); await push(2, PPS); await push(3, IDR)
    for (let i = 4; i < 110; i++) await push(i, P)
    await wait(50)
    const behind = got.length
    expect(behind).toBeLessThan(100)
    await video.handlers['video.ack']({ watcher: 'slow', count: behind }, undefined as never)
    await push(110, P); await push(111, IDR); await push(112, P)
    await expect.poll(() => units(got.slice(behind))).toEqual(['key:67,68,65', 'delta:41'])
    s.close()
  })
  it('writes a recording in order, and names it as TP does', async () => {
    const h = video.handlers, f = await h['video.create']({ extension: 'mp4' }, undefined as never), second = await h['video.create']({ extension: 'mp4' }, undefined as never)
    expect(f.path).toMatch(/\d{4}-\d\d-\d\d \d\d-\d\d-\d\d\.mp4$/)
    expect(second.path).not.toBe(f.path)
    await Promise.all([1, 2, 3, 4].map((n) => h['video.write']({ id: f.id, data: new Uint8Array(1000).fill(n) }, undefined as never)))
    await h['video.close']({ id: f.id, keep: true }, undefined as never)
    await h['video.close']({ id: second.id, keep: false }, undefined as never)
    const data = await readFile(f.path)
    expect([data.length, data[0], data[1500], data[2500], data[3999]]).toEqual([4000, 1, 2, 3, 4])
    expect(await readdir(join(dir, 'logs'))).toHaveLength(1)
  })
})
