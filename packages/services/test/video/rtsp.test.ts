import { createServer, type Server, type Socket } from 'node:net'
import { createSocket } from 'node:dgram'
import { afterEach, expect, it } from 'vitest'
import type { VideoPacket, VideoStatus } from '@tgcs/core/api/services-video.ts'
import { Video } from '../../src/video/index.ts'
import { DEAD, playRtsp } from '../../src/video/rtsp.ts'

const SPS = 'Z0LAHtkAoD2wEQAAAwABAAADADwPFi5I', PPS = 'aMuMsg=='
let server: Server | undefined, video: Video | undefined
const sockets = new Set<Socket>()
afterEach(async () => { await video?.close(); video = undefined; sockets.forEach((s) => s.destroy()); server?.close() })

/** Streams one picture each 20 ms. `udp`: "yes" sends there, "silent" agrees and sends nothing, "no" refuses. `mute`: it answers still, and sends no pictures. */
async function serve(o: { udp: 'yes' | 'silent' | 'no'; digest?: boolean }): Promise<{ url: string; said: string[]; drop(): void; mute(on: boolean): void }> {
  const said: string[] = []
  let muted = false
  server = createServer((s) => {
    sockets.add(s)
    let timer: NodeJS.Timeout | undefined, out: ((b: Buffer) => void) | undefined, seq = 0
    const u = createSocket('udp4')
    s.on('error', () => {}).on('close', () => { clearInterval(timer); u.close(); sockets.delete(s) }).on('data', (d) => {
      for (const text of d.toString('latin1').split('\r\n\r\n').filter((t) => /RTSP\/1\.0/.test(t))) {
        const [method = ''] = text.split(' '), cseq = /CSeq: (\d+)/.exec(text)?.[1], transport = /Transport: (.*)/.exec(text)?.[1] ?? ''
        said.push(method === 'SETUP' ? `SETUP ${transport.includes('TCP') ? 'tcp' : 'udp'}` : method)
        const reply = (status: string, headers: string[] = [], body = ''): void => { s.write(`RTSP/1.0 ${status}\r\nCSeq: ${cseq}\r\n${[...headers, ...(body ? [`Content-Length: ${body.length}`] : [])].map((h) => `${h}\r\n`).join('')}\r\n${body}`) }
        if (o.digest && !/Authorization: Digest username="user"/.test(text)) { reply('401 Unauthorized', ['WWW-Authenticate: Basic realm="x"', 'WWW-Authenticate: Digest realm="x", nonce="1"']); continue }
        if (method === 'OPTIONS') reply('200 OK', ['Public: OPTIONS, DESCRIBE, SETUP, PLAY, TEARDOWN'])
        else if (method === 'DESCRIBE') reply('200 OK', ['Content-Type: application/sdp'], `v=0\r\nm=video 0 RTP/AVP 96\r\na=rtpmap:96 H264/90000\r\na=fmtp:96 sprop-parameter-sets=${SPS},${PPS}\r\na=control:track1\r\n`)
        else if (method === 'SETUP') {
          const port = Number(/client_port=(\d+)/.exec(transport)?.[1])
          if (port && o.udp === 'no') { reply('461 Unsupported Transport'); continue }
          out = port ? (b) => { if (o.udp === 'yes') u.send(b, port, '127.0.0.1') } : (b) => { s.write(Buffer.concat([Buffer.from([0x24, 0, b.length >> 8, b.length & 255]), b])) }
          reply('200 OK', ['Session: 7;timeout=60', `Transport: ${transport}`])
        } else if (method === 'PLAY') {
          reply('200 OK', ['Session: 7'])
          timer = setInterval(() => { if (muted) return; seq++; out?.(Buffer.from([0x80, 0xe0, seq >> 8, seq & 255, 0, 0, seq >> 8, seq & 255, 0, 0, 0, 1, 0x65, 0x88, 1, 2, 3, 4])) }, 20)
        } else reply('200 OK')
      }
    })
  })
  await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r))
  const { port } = server.address() as { port: number }
  return { url: `rtsp://${o.digest ? 'user:pass@' : ''}127.0.0.1:${port}/a`, said, drop: () => { sockets.forEach((s) => s.destroy()) }, mute: (on) => { muted = on } }
}
const take = async (url: string, n = 3): Promise<VideoPacket[]> => {
  const got: VideoPacket[] = [], end = new AbortController()
  const played = playRtsp(url, (p) => { got.push(p); if (got.length > n) end.abort() }, end.signal)
  await played
  return got
}

it('plays over UDP', async () => {
  const s = await serve({ udp: 'yes' }), got = await take(s.url)
  expect(got.slice(0, 2)).toMatchObject([{ t: 'config', codec: 'avc1.42C01E' }, { t: 'unit', key: true }])
  expect(s.said.slice(0, 4)).toEqual(['OPTIONS', 'DESCRIBE', 'SETUP udp', 'PLAY'])
})
it('goes over TCP when UDP is refused, and when nothing comes by it', async () => {
  const refused = await serve({ udp: 'no' })
  expect((await take(refused.url)).length).toBeGreaterThan(3)
  expect(refused.said.filter((x) => x.startsWith('SETUP'))).toEqual(['SETUP udp', 'SETUP tcp'])
  server!.close()
  const silent = await serve({ udp: 'silent' })
  expect((await take(silent.url)).length).toBeGreaterThan(3)
  expect(silent.said.at(-2)).toBe('SETUP tcp')
}, 15_000)
it('answers a digest challenge', async () => {
  const s = await serve({ udp: 'yes', digest: true })
  expect((await take(s.url)).length).toBeGreaterThan(3)
  await expect(take(s.url.replace('user:pass@', ''))).rejects.toThrow('user name and password')
})
it('takes a stream up again that broke off, until it is stopped', async () => {
  const s = await serve({ udp: 'yes' }), states: VideoStatus[] = []
  video = new Video({ dataDir: '/none', logDir: '/none', fetch, emit: (_, x) => states.push(x) })
  const { run } = await video.start('hud', { kind: 'rtsp', url: s.url })
  await expect.poll(() => states.at(-1)?.state).toBe('playing')
  // a window shows the picture, and says its size once
  await video.handlers['video.report']({ channel: 'hud', run, width: 640, height: 360 }, undefined as never)
  s.drop()
  await expect.poll(() => states.at(-1)).toMatchObject({ state: 'connecting', error: 'The server ended the stream' })
  await expect.poll(() => states.at(-1)?.state, { timeout: 6000 }).toBe('playing')
  // the stream that came back is shown without the window saying the size again: it was never shown again with the size forgotten
  expect(states.at(-1)).toMatchObject({ width: 640, height: 360, error: '', run })
  await video.stop('hud')
  expect(states.at(-1)?.state).toBe('off')
  const asked = s.said.length
  await new Promise((r) => setTimeout(r, 2500))
  expect(s.said.length - asked).toBeLessThan(2)
}, 15_000)
it('takes a stream up again that went silent while its server still answers', async () => {
  const s = await serve({ udp: 'yes' }), states: VideoStatus[] = []
  video = new Video({ dataDir: '/none', logDir: '/none', fetch, emit: (_, x) => states.push(x) })
  await video.start('hud', { kind: 'rtsp', url: s.url })
  await expect.poll(() => states.at(-1)?.state).toBe('playing')
  const sessions = (): number => s.said.filter((m) => m === 'PLAY').length
  expect(sessions()).toBe(1)
  // the camera behind the server is switched off: the connection stays, and nothing comes
  s.mute(true)
  await expect.poll(() => states.at(-1)?.quiet ?? 0, { timeout: 6000 }).toBeGreaterThanOrEqual(3)
  await expect.poll(() => states.at(-1), { timeout: DEAD + 3000 }).toMatchObject({ state: 'connecting', error: 'The stream stopped' })
  // and on again: the next try has it
  s.mute(false)
  await expect.poll(() => states.at(-1)?.state, { timeout: 8000 }).toBe('playing')
  expect(sessions()).toBeGreaterThan(1)
  expect(states.at(-1)).toMatchObject({ quiet: 0, error: '' })
}, 30_000)
