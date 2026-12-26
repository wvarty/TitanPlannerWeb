import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ftpCrc32 } from '@tgcs/core/ftp/index.ts'
import type { HostContext } from '@tgcs/core/host/feature.ts'
import { ftpFiles, safeName } from '../src/ftp.ts'

const bytes = (s: string) => new TextEncoder().encode(s)
let folder: string
beforeEach(async () => { folder = await mkdtemp(join(tmpdir(), 'ftp-')) })
afterEach(async () => { await rm(folder, { recursive: true, force: true }) })

describe('safeName', () => {
  it('is the last part, as every computer takes it', () => {
    expect(safeName('/APM/LOGS/00000001.BIN')).toBe('00000001.BIN')
    expect(safeName('..\\..\\evil.exe')).toBe('evil.exe')
    expect(safeName('a:b?.txt')).toBe('a_b_.txt')
    expect(safeName('CON.txt')).toBe('_CON.txt')
    expect(['..', '.', '', '/x/', '...'].map(safeName)).toEqual([undefined, undefined, undefined, undefined, undefined])
  })
})

describe('ftp.download', () => {
  const tree: Record<string, [string, boolean][]> = { '/APM': [['.', true], ['..', true], ['', false], ['a.txt', false], ['sub', true], ['..\\..', true]], '/APM/sub': [['b.txt', false], ['empty', true]], '/APM/sub/empty': [] }
  const contents: Record<string, string> = { '/APM/a.txt': 'alpha', '/APM/sub/b.txt': 'beta' }
  const ftp = {
    listDirectory: (path: string) => Promise.resolve(tree[path]!.map(([name, isDirectory]) => ({ name, isDirectory, size: contents[`${path}/${name}`]?.length ?? 0 }))),
    getFile: (path: string, o: { onProgress(t: string, p: number, b: number): void }) => {
      const data = bytes(contents[path]!)
      o.onProgress(path, 100, data.length)
      return Promise.resolve(data)
    },
    uploadFile: () => Promise.resolve(),
    calcFileCrc32: () => Promise.resolve(ftpCrc32(0, bytes('right'))),
  }
  const { handlers } = ftpFiles({ ftp: () => ftp } as unknown as HostContext)
  const call = (signal = new AbortController().signal) => {
    const said: { done: number; total: number }[] = []
    return { said, ctx: { signal, progress: (p: { done: number; total: number }) => { said.push(p) } } }
  }

  it('brings a folder with all that is in it, and leaves out names that are none', async () => {
    const { ctx, said } = call()
    const r = await handlers['ftp.download']({ vehicle: 'x', folder, burst: true, items: [{ path: '/APM', isDirectory: true, size: 0 }] }, ctx)
    expect(r.files).toEqual([join(folder, 'APM', 'a.txt'), join(folder, 'APM', 'sub', 'b.txt')])
    expect(r.refused).toEqual(['/APM/..\\..'])
    expect(await readFile(join(folder, 'APM', 'sub', 'b.txt'), 'utf8')).toBe('beta')
    expect(await readdir(join(folder, 'APM', 'sub'))).toEqual(['b.txt', 'empty'])
    expect(said.at(-1)).toMatchObject({ done: 9, total: 9, percent: 100 })
  })
  it('keeps a file that is there already', async () => {
    await writeFile(join(folder, 'a.txt'), 'mine')
    const item = { path: '/APM/a.txt', isDirectory: false, size: 5 }
    const r = await handlers['ftp.download']({ vehicle: 'x', folder, burst: true, items: [item, item] }, call().ctx)
    expect(r.files).toEqual([join(folder, 'a (2).txt'), join(folder, 'a (3).txt')])
    expect(await readFile(join(folder, 'a.txt'), 'utf8')).toBe('mine')
  })
  it('stops between files when it is canceled', async () => {
    await expect(handlers['ftp.download']({ vehicle: 'x', folder, burst: true, items: [{ path: '/APM/a.txt', isDirectory: false, size: 5 }] }, call(AbortSignal.abort()).ctx)).rejects.toThrow()
    expect(await readdir(folder)).toEqual([])
  })
  it('compares the copy of an upload', async () => {
    await expect(handlers['ftp.upload']({ vehicle: 'x', path: '/APM/a.txt', data: bytes('right') }, call().ctx)).resolves.toBeUndefined()
    await expect(handlers['ftp.upload']({ vehicle: 'x', path: '/APM/a.txt', data: bytes('wrong') }, call().ctx)).rejects.toThrow(/isn't the same/)
  })
})
