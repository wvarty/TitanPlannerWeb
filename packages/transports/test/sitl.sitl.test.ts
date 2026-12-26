import { existsSync } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { FtpError, MavFtp } from '@tgcs/core/ftp/index.ts'
import { encodeV2, FrameParser } from '@tgcs/core/mavlink/frame.ts'
import { MAV_TYPE } from '@tgcs/core/mavlink/generated/enums.ts'
import { unpackParams } from '@tgcs/core/params/parampck.ts'
import { TcpTransport } from '../src/index.ts'
import { sitlMissing, startSitl, type Sitl } from './sitl.ts'
import { until } from './util.ts'

for (const vehicle of ['copter', 'plane'] as const) {
  const missing = await sitlMissing(vehicle)
  describe.skipIf(missing)(missing ? `${vehicle}: SKIPPED, ${missing}` : vehicle, () => {
    let sitl: Sitl
    let t: TcpTransport
    let ftp: MavFtp
    const types: number[] = []
    beforeAll(async () => {
      sitl = await startSitl({ vehicle, speedup: 5, params: { LOG_DISARMED: 0, SERVO9_MIN: 1234 } })
      t = new TcpTransport(sitl.host, sitl.port)
      const parser = new FrameParser()
      const listeners = new Set<(p: Uint8Array) => void>()
      t.onData((d) => {
        for (const f of parser.push(d)) {
          if (f.name === 'HEARTBEAT') types.push((f.data as { type: number }).type)
          if (f.name === 'FILE_TRANSFER_PROTOCOL') for (const l of listeners) l(f.raw('payload'))
        }
      })
      let seq = 0
      ftp = new MavFtp({
        send: (p) => void t.write(encodeV2('FILE_TRANSFER_PROTOCOL',
          { target_network: 0, target_system: 1, target_component: 1, payload: Array.from(p) }, { seq: seq++ & 255, sysid: 255, compid: 190 })),
        onPayload: (cb) => {
          listeners.add(cb)
          return () => listeners.delete(cb)
        },
      })
      await t.open()
      await until(() => types.length >= 3, 60_000)
    })
    afterAll(async () => {
      await t?.close()
      await sitl?.stop()
      if (sitl) expect(existsSync(sitl.dir)).toBe(false)
    })

    it('sends heartbeats', () =>
      expect(types.every((x) => x === (vehicle === 'copter' ? MAV_TYPE.QUADROTOR : MAV_TYPE.FIXED_WING))).toBe(true))

    it('gives all its parameters, with and without defaults, by burst and not', async () => {
      const started = performance.now()
      const params = unpackParams(await ftp.getFile('@PARAM/param.pck?withdefaults=1', { readSize: 110 }))!
      console.log(`${vehicle}: ${params.length} parameters in ${Math.round(performance.now() - started)} ms`)
      expect(params.length).toBeGreaterThan(1000)
      expect(new Set(params.map((p) => p.name)).size).toBe(params.length)
      expect(params.find((p) => p.name === 'SERVO9_MIN')).toMatchObject({ value: 1234 })
      expect(params.every((p) => p.defaultValue !== undefined)).toBe(true)
      const plain = unpackParams(await ftp.getFile('@PARAM/param.pck', { burst: false, readSize: 110 }))!
      expect(plain.map((p) => p.name)).toEqual(params.map((p) => p.name))
    })

    it('TransfersFilesOverMavftp', async () => {
      const data = crypto.getRandomValues(new Uint8Array(5000))
      await ftp.uploadFile('./upload.bin', data)
      expect(new Uint8Array(await readFile(join(sitl.dir, 'upload.bin')))).toEqual(data)
      expect((await ftp.listDirectory('.')).find((f) => f.name === 'upload.bin')).toMatchObject({ size: 5000, isDirectory: false })
      const crc = await ftp.calcFileCrc32('./upload.bin')
      for (const readSize of [80, 239]) expect(await ftp.getFile('./upload.bin', { readSize })).toEqual(data)
      await ftp.rename('./upload.bin', './renamed.bin')
      expect(await ftp.calcFileCrc32('./renamed.bin')).toBe(crc)
      await ftp.removeFile('./renamed.bin')
      await expect(stat(join(sitl.dir, 'renamed.bin'))).rejects.toThrow('ENOENT')
    })

    it('makes and removes directories', async () => {
      await ftp.createDirectory('./a')
      await ftp.createDirectory('./a')
      await ftp.createDirectory('./a/b')
      await ftp.uploadFile('./a/b/c.txt', new Uint8Array(100))
      await ftp.removeDirectoryRecursive('./a')
      expect(existsSync(join(sitl.dir, 'a'))).toBe(false)
      const e: unknown = await ftp.getFile('./a/b/c.txt').catch((x: unknown) => x)
      expect(e).toBeInstanceOf(FtpError)
      expect((e as Error).message).toContain('File Not Found')
    })
  })
}

for (const [vehicle, type] of [['heli', MAV_TYPE.HELICOPTER], ['quadplane', MAV_TYPE.FIXED_WING], ['rover', MAV_TYPE.GROUND_ROVER], ['sub', MAV_TYPE.SUBMARINE], ['tracker', MAV_TYPE.ANTENNA_TRACKER]] as const) {
  const missing = await sitlMissing(vehicle)
  it.skipIf(missing)(missing ? `${vehicle}: SKIPPED, ${missing}` : `${vehicle} sends heartbeats`, async () => {
    const sitl = await startSitl({ vehicle })
    const t = new TcpTransport(sitl.host, sitl.port)
    try {
      const parser = new FrameParser()
      const types: number[] = []
      t.onData((d) => {
        for (const f of parser.push(d)) if (f.name === 'HEARTBEAT') types.push((f.data as { type: number }).type)
      })
      await t.open()
      await until(() => types.length >= 2, 60_000)
      expect(new Set(types)).toEqual(new Set([type]))
    } finally {
      await t.close()
      await sitl.stop()
    }
  })
}
