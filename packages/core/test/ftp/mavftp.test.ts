import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MavFtp } from '../../src/ftp/mavftp.ts'
import { FtpErr, FtpError, FtpOp, ftpCrc32 } from '../../src/ftp/protocol.ts'
import { FakeFtpServer, random } from './fake-server.ts'

const bytes = (n: number, seed = 7): Uint8Array => {
  const r = random(seed)
  return Uint8Array.from({ length: n }, () => Math.floor(r() * 256))
}

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

/** Runs the clock until `p` settles, and says how long that took on it. */
async function run<T>(p: Promise<T>, limit = 3_600_000): Promise<{ value: T; ms: number }> {
  const started = Date.now()
  let settled = false
  p.then(() => (settled = true), () => (settled = true))
  while (!settled) {
    if (Date.now() - started > limit) throw new Error('never settled')
    await vi.advanceTimersByTimeAsync(5)
  }
  return { value: await p, ms: Date.now() - started }
}

describe('reading', () => {
  it.each([0, 1, 79, 80, 81, 160, 239, 5000, 70_000])('gets a file of %i bytes, by burst and piece by piece', async (n) => {
    for (const burst of [true, false]) {
      const s = new FakeFtpServer()
      s.files.set('/a.bin', bytes(n))
      const { value } = await run(new MavFtp(s).getFile('/a.bin', { burst }))
      expect(value).toEqual(bytes(n))
    }
  })
  it('asks for the next burst when the vehicle ends one', async () => {
    const s = new FakeFtpServer()
    s.burstLength = 10
    s.files.set('/a', bytes(8000))
    expect((await run(new MavFtp(s).getFile('/a', { readSize: 110 }))).value).toEqual(bytes(8000))
    expect(s.count(FtpOp.BurstReadFile)).toBe(8)
    expect(s.count(FtpOp.ReadFile)).toBe(0)
  })
  it.each([100, 110, 220, 2200])('finds the end of a %i byte file whose size the vehicle guessed', async (n) => {
    for (const burst of [true, false]) {
      const s = new FakeFtpServer()
      s.files.set('@PARAM/param.pck', bytes(n))
      s.sizes.set('@PARAM/param.pck', 100_000)
      expect((await run(new MavFtp(s).getFile('@PARAM/param.pck', { burst, readSize: 110 }))).value).toEqual(bytes(n))
    }
  })
  it('gives the size that was reported of a file that has grown since', async () => {
    const s = new FakeFtpServer()
    s.files.set('/log', bytes(3000))
    s.sizes.set('/log', 1000)
    expect((await run(new MavFtp(s).getFile('/log'))).value).toEqual(bytes(3000).slice(0, 1000))
  })
  it.each(['first', 'middle', 'last', 'all'])('fills in when a burst loses its %s packet', async (which) => {
    const s = new FakeFtpServer()
    s.files.set('/a', bytes(800))
    let lost = false
    s.intercept = (r, reply) => {
      if (r.op !== FtpOp.BurstReadFile || lost) return false
      lost = true
      for (let i = 0; i < 10; i++) {
        if (which === 'all' || i === { first: 0, middle: 5, last: 9 }[which]) continue
        reply({ seq: r.seq + 1 + i, offset: i * 80, data: bytes(800).slice(i * 80, i * 80 + 80) })
      }
      reply({ seq: r.seq + 11, op: FtpOp.Nak, data: Uint8Array.of(FtpErr.EOF), offset: 800 })
      return true
    }
    const { value, ms } = await run(new MavFtp(s).getFile('/a'))
    expect(value).toEqual(bytes(800))
    expect(ms).toBeLessThan(1000)
  })
  it('reports progress', async () => {
    const s = new FakeFtpServer()
    s.files.set('/a', bytes(800))
    const seen: [string, number][] = []
    await run(new MavFtp(s).getFile('/a', { onProgress: (t, p) => seen.push([t, p]) }))
    expect(seen.slice(0, 3)).toEqual([['Opening file /a', -1], ['Opened /a', -1], ['/a', 0]])
    expect(seen.at(-1)).toEqual(['/a', 100])
    expect(seen.map((x) => x[1]).slice(2)).toEqual(seen.map((x) => x[1]).slice(2).toSorted((a, b) => a - b))
  })
})

describe('a bad link', () => {
  const faults = [1, 2, 3, 4, 5, 6].map((seed) => ({ drop: 0.15, duplicate: 0.1, reorder: 0.2, seed }))
  it.each(faults)('downloads whole files (seed $seed)', async (f) => {
    for (const burst of [true, false]) {
      const s = new FakeFtpServer(f)
      s.burstLength = 40
      s.files.set('/a', bytes(12_345))
      expect((await run(new MavFtp(s).getFile('/a', { burst }))).value).toEqual(bytes(12_345))
    }
  })
  it.each(faults)('uploads whole files (seed $seed)', async (f) => {
    const s = new FakeFtpServer(f)
    await run(new MavFtp(s).uploadFile('/up.bin', bytes(12_345)))
    expect(s.files.get('/up.bin')).toEqual(bytes(12_345))
  })
  it.each(faults)('lists every file once (seed $seed)', async (f) => {
    const s = new FakeFtpServer(f)
    for (let i = 0; i < 60; i++) s.files.set(`/file-number-${i}.txt`, bytes(i))
    const list = (await run(new MavFtp(s).listDirectory('/'))).value
    expect(list.map((x) => [x.name, x.size])).toEqual(Array.from({ length: 60 }, (_, i) => [`file-number-${i}.txt`, i]))
  })
})

describe('writing', () => {
  it('uploads, replacing what was there, and closes the file', async () => {
    const s = new FakeFtpServer()
    s.files.set('/a.bin', bytes(9000, 1))
    const text: string[] = []
    await run(new MavFtp(s).uploadFile('/a.bin', bytes(5000), { onProgress: (t) => text.push(t) }))
    expect(s.files.get('/a.bin')).toEqual(bytes(5000))
    expect(s.isOpen).toBe(false)
    expect(text[0]).toMatch(/^a\.bin\n\d+ Bps$/)
    expect(text.at(-1)).toBe('a.bin')
  })
  it('makes an empty file', async () => {
    const s = new FakeFtpServer()
    await run(new MavFtp(s).uploadFile('/empty', new Uint8Array()))
    expect(s.files.get('/empty')).toEqual(new Uint8Array())
  })
  it('sends five pieces before it waits', async () => {
    const s = new FakeFtpServer()
    await run(new MavFtp(s).uploadFile('/a', bytes(80 * 11)))
    expect(s.requests.filter((r) => r.op === FtpOp.WriteFile).map((r) => r.offset / 80)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
  })
  it('writes a lost last-batch piece again before it calls the upload done', async () => {
    const s = new FakeFtpServer()
    let lost = false
    s.intercept = (r) => r.op === FtpOp.WriteFile && r.offset === 160 && !lost && (lost = true)
    await run(new MavFtp(s).uploadFile('/a', bytes(450)))
    expect(s.files.get('/a')).toEqual(bytes(450))
  })
  it('writes at an offset of an open file, a piece at a time', async () => {
    const s = new FakeFtpServer()
    s.files.set('/a', new Uint8Array(100))
    const ftp = new MavFtp(s)
    await run(ftp.openFileWO('/a'))
    await run(ftp.writeFileAt('a', 50, bytes(200)))
    await run(ftp.terminateSession())
    expect(s.files.get('/a')).toEqual(Uint8Array.from([...new Uint8Array(50), ...bytes(200)]))
    expect(s.isOpen).toBe(false)
  })
  it('stops at the vehicle\'s first refusal', async () => {
    const s = new FakeFtpServer()
    s.intercept = (r, reply) => r.op === FtpOp.WriteFile && (reply({ op: FtpOp.Nak, data: Uint8Array.of(FtpErr.FailErrno, 28) }), true)
    await expect(run(new MavFtp(s).uploadFile('/a', bytes(450)))).rejects.toThrow("Couldn't write a: No space left on device (ENOSPC)")
  })
})

describe('directories and files', () => {
  it('lists with modification times where the vehicle has them', async () => {
    const s = new FakeFtpServer()
    s.listWithTime = true
    s.dirs.add('/APM').add('/APM/LOGS')
    s.files.set('/APM/ø.txt', bytes(5))
    const { value } = await run(new MavFtp(s).listDirectory('/APM/'))
    expect(value).toEqual([
      { name: '.', parent: '/APM', fullPath: '/APM/.', isDirectory: true, size: 0, modified: undefined },
      { name: '..', parent: '/APM', fullPath: '/APM/..', isDirectory: true, size: 0, modified: undefined },
      { name: 'LOGS', parent: '/APM', fullPath: '/APM/LOGS', isDirectory: true, size: 0, modified: 1_700_000_000_000 },
      { name: 'ø.txt', parent: '/APM', fullPath: '/APM/ø.txt', isDirectory: false, size: 5, modified: 1_700_000_001_000 },
    ])
  })
  it('asks a vehicle without listing times only once', async () => {
    const s = new FakeFtpServer()
    s.files.set('/a', bytes(5))
    const ftp = new MavFtp(s)
    for (let i = 0; i < 3; i++) expect((await run(ftp.listDirectory('/'))).value).toMatchObject([{ name: 'a', size: 5, modified: undefined }])
    expect(s.count(FtpOp.ListDirectoryWithTime)).toBe(1)
  })
  it('keeps skipped and unknown entries in the count it asks from', async () => {
    const s = new FakeFtpServer()
    const page = new TextEncoder().encode('S\0Xodd\0Fa\t1\t99999999999\0')
    s.intercept = (r, reply) => r.op === FtpOp.ListDirectoryWithTime && r.offset === 0 && (reply({ data: page }), true)
    s.listWithTime = true
    const { value } = await run(new MavFtp(s).listDirectory('/'))
    expect(value.map((e) => [e.name, e.isDirectory, e.modified])).toEqual([['', true, undefined], ['odd', false, undefined], ['a', false, undefined]])
    expect(s.requests.at(-1)!.offset).toBe(3)
  })
  it('removes, makes and renames', async () => {
    const s = new FakeFtpServer()
    s.files.set('/a', bytes(5))
    const ftp = new MavFtp(s)
    await run(ftp.rename('/a', '/b'))
    expect([...s.files.keys()]).toEqual(['/b'])
    await run(ftp.removeFile('//b'))
    expect(s.files.size).toBe(0)
    await run(ftp.createDirectory('/d'))
    await run(ftp.createDirectory('/d'))
    await run(ftp.removeDirectory('/d'))
    expect([...s.dirs]).toEqual(['/'])
  })
  it('removes a directory with everything in it', async () => {
    const s = new FakeFtpServer()
    for (const d of ['/x', '/x/y', '/x/y/z', '/keep']) s.dirs.add(d)
    for (const f of ['/x/1', '/x/y/2', '/x/y/z/3', '/keep/4']) s.files.set(f, bytes(3))
    const ftp = new MavFtp(s)
    await expect(run(ftp.removeDirectory('/x'))).rejects.toThrow('Permission denied (EACCES)')
    await run(ftp.removeDirectoryRecursive('/x/'))
    expect([...s.dirs]).toEqual(['/', '/keep'])
    expect([...s.files.keys()]).toEqual(['/keep/4'])
  })
  it('calculates checksums as the vehicle does', async () => {
    const s = new FakeFtpServer()
    s.files.set('/a', bytes(5000))
    expect((await run(new MavFtp(s).calcFileCrc32('/a'))).value).toBe(ftpCrc32(0, bytes(5000)))
    // the usual CRC32 check value is the inverse of one started from all ones
    expect((ftpCrc32(0xffffffff, new TextEncoder().encode('123456789')) ^ 0xffffffff) >>> 0).toBe(0xcbf43926)
  })
  it('refuses a path that would be cut short', () =>
    expect(run(new MavFtp(new FakeFtpServer()).removeFile('/'.padEnd(240, 'a')))).rejects.toThrow(RangeError))
})

describe('failures', () => {
  it.each([
    ['getFile', 5 * 1000 + 5 * 2000, (f: MavFtp) => f.getFile('/a')],
    ['listDirectory', 5 * 1000, (f: MavFtp) => f.listDirectory('/')],
    ['calcFileCrc32', 3 * 30_000, (f: MavFtp) => f.calcFileCrc32('/a')],
    ['removeFile', 30 * 1000, (f: MavFtp) => f.removeFile('/a')],
  ] as const)('%s gives up on a silent vehicle after TP\'s tries', async (_, ms, call) => {
    const s = new FakeFtpServer()
    s.silent = true
    const started = Date.now()
    const e: unknown = await run<unknown>(call(new MavFtp(s))).catch((x: unknown) => x)
    expect(e).toBeInstanceOf(FtpError)
    expect((e as FtpError).noAnswer).toBe(true)
    expect(Date.now() - started).toBeGreaterThanOrEqual(ms)
    expect(Date.now() - started).toBeLessThan(ms + 50)
  })
  it('does not return half a file when the vehicle goes quiet', async () => {
    const s = new FakeFtpServer()
    s.files.set('/a', bytes(5000))
    s.burstLength = 10
    s.intercept = (r) => {
      if (r.op === FtpOp.BurstReadFile && r.offset > 0) s.silent = true
      return s.silent
    }
    await expect(run(new MavFtp(s).getFile('/a'))).rejects.toThrow("Couldn't read /a: the vehicle didn't answer")
  })
  it('says what the vehicle said', async () => {
    const s = new FakeFtpServer()
    const e: unknown = await run(new MavFtp(s).getFile('/nope')).catch((x: unknown) => x)
    expect(e).toMatchObject({ name: 'FtpError', message: "Couldn't open /nope: File Not Found", code: FtpErr.FileNotFound })
    expect(s.count(FtpOp.OpenFileRO)).toBe(1)
  })
  it('is not put off by answers to other requests', async () => {
    const s = new FakeFtpServer()
    s.files.set('/a', bytes(300))
    s.intercept = (r) => {
      if (r.op === FtpOp.OpenFileRO) s.inject({ seq: r.seq, op: FtpOp.Nak, reqOp: FtpOp.RemoveFile, data: Uint8Array.of(FtpErr.FailErrno, 5) })
      return false
    }
    expect((await run(new MavFtp(s).getFile('/a'))).value).toEqual(bytes(300))
  })
  it('frees the sessions and asks again when there are none', async () => {
    const s = new FakeFtpServer()
    s.files.set('/a', bytes(300))
    s.busy = 3
    expect((await run(new MavFtp(s).getFile('/a'))).value).toEqual(bytes(300))
    s.busy = 1000
    await expect(run(new MavFtp(s).getFile('/a'))).rejects.toThrow('no free MAVFTP sessions')
  })
  it('passes on the error of a closed link', () => {
    const ftp = new MavFtp({ send: () => { throw new Error('Not connected') }, onPayload: () => () => {} })
    return expect(run(ftp.removeFile('/a'))).rejects.toThrow('Not connected')
  })
})

describe('cancelling', () => {
  it('stops at once and has the vehicle close the file', async () => {
    const s = new FakeFtpServer()
    s.files.set('/a', bytes(50_000))
    s.burstLength = 5
    const stop = new AbortController()
    const p = new MavFtp(s).getFile('/a', { signal: stop.signal, onProgress: (_, n) => n > 50 && stop.abort(new Error('enough')) })
    await expect(run(p)).rejects.toThrow('enough')
    await vi.advanceTimersByTimeAsync(100)
    expect(s.requests.at(-1)!.op).toBe(FtpOp.ResetSessions)
    expect(s.isOpen).toBe(false)
    expect(vi.getTimerCount()).toBe(0)
  })
  it('sends nothing for a job cancelled before its turn', async () => {
    const s = new FakeFtpServer()
    s.silent = true
    const ftp = new MavFtp(s)
    const first = ftp.removeFile('/a').catch(() => 'failed')
    const stop = new AbortController()
    const second = ftp.removeFile('/b', { signal: stop.signal })
    stop.abort(new Error('no'))
    await expect(second).rejects.toThrow('no')
    await run(first)
    expect(s.requests.every((r) => r.data[1] === 'a'.charCodeAt(0))).toBe(true)
  })
  it('runs jobs one after another', async () => {
    const s = new FakeFtpServer()
    s.files.set('/a', bytes(3000, 1)).set('/b', bytes(3000, 2))
    const ftp = new MavFtp(s)
    const { value } = await run(Promise.all([ftp.getFile('/a'), ftp.getFile('/b')]))
    expect(value).toEqual([bytes(3000, 1), bytes(3000, 2)])
  })
})

/** The MAVFTP half of TP CameraSettingsTests.cs CheckMavFtpDownload: what CameraDefinitionLoader does with one. */
describe('a camera with its own sessions', () => {
  const xml = new TextEncoder().encode('<mavlinkcamera/>'.padEnd(600))
  async function load(s: FakeFtpServer, signal?: AbortSignal): Promise<Uint8Array> {
    const ftp = new MavFtp(s)
    const { size, session } = await ftp.openFileRO('/camera.xml', { signal, resetOnNoSessions: false })
    try {
      return await ftp.readFile('/camera.xml', size, { signal, session })
    } finally {
      await ftp.terminateSession(session)
    }
  }
  it.each([0, 42])('MavFtpDownloadTargetsCameraAndRejectsOversizedFilesBeforeReading: session %i', async (session) => {
    const s = new FakeFtpServer()
    s.session = session
    s.files.set('/camera.xml', xml)
    let opens = 0
    s.intercept = (r) => r.op === FtpOp.OpenFileRO && opens++ === 0 // a lost open must be retried
    expect((await run(load(s))).value).toEqual(xml)
    expect(s.requests.filter((r) => r.op === FtpOp.ReadFile || r.op === FtpOp.TerminateSession).every((r) => r.session === session)).toBe(true)
    expect(opens).toBe(2)
    expect(s.count(FtpOp.ResetSessions)).toBe(0)
    expect(s.count(FtpOp.TerminateSession)).toBe(1)
  })
  it('leaves other tools\' sessions alone when none is free', async () => {
    const s = new FakeFtpServer()
    s.busy = 1000
    await expect(run(load(s))).rejects.toThrow('no free MAVFTP sessions')
    expect(s.count(FtpOp.ResetSessions)).toBe(0)
    expect(s.count(FtpOp.ReadFile)).toBe(0)
  })
  it('MavFtpDownloadContinuesPastSixtySecondsWhileMakingProgress', async () => {
    const s = new FakeFtpServer()
    s.files.set('/camera.xml', bytes(33_000))
    s.intercept = (r, reply) => {
      if (r.op !== FtpOp.ReadFile) return false
      setTimeout(() => reply({ offset: r.offset, data: bytes(33_000).slice(r.offset, r.offset + r.size) }), 150)
      return true
    }
    const { value, ms } = await run(load(s))
    expect(value).toEqual(bytes(33_000))
    expect(ms).toBeGreaterThan(60_000)
  })
})
