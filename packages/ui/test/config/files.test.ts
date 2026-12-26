import { describe, expect, it } from 'vitest'
import type { FtpFile } from '@tgcs/core/api/link.ts'
import { badName, crumbs, deleteQuestion, entriesOf, joinPath, parentOf, sizeText, sorted, summary, typeOf, uploadOf, type Entry } from '../../src/config/pages/ftp/files.ts'

const file = (name: string, size = 0, isDirectory = false, modified?: number): FtpFile => ({ name, fullPath: `/${name}`, isDirectory, size, modified })
const entry = (name: string, isDirectory = false, size = 0): Entry => ({ name, path: `/${name}`, isDirectory, size, modified: undefined })

describe('MAVFtp files', () => {
  it('knows the places on the way to a folder, also in the virtual ones', () => {
    expect(crumbs('/APM/LOGS')).toEqual([{ name: 'Vehicle', path: '/' }, { name: 'APM', path: '/APM' }, { name: 'LOGS', path: '/APM/LOGS' }])
    expect(crumbs('@SYS/can')).toEqual([{ name: 'Vehicle', path: '/' }, { name: '@SYS', path: '@SYS' }, { name: 'can', path: '@SYS/can' }])
    expect([parentOf('/APM/LOGS'), parentOf('/APM'), parentOf('@SYS'), parentOf('/')]).toEqual(['/APM', '/', '/', '/'])
    expect(joinPath('/', 'a')).toBe('/a')
  })
  it('leaves out "." and "..", and has @SYS at the top once', () => {
    expect(entriesOf('/', [file('.', 0, true), file('..', 0, true), file(''), file('a.txt')]).map((e) => e.path)).toEqual(['/a.txt', '@SYS'])
    expect(entriesOf('/', [file('@SYS', 0, true)])).toHaveLength(1)
    expect(entriesOf('/APM', [file('LOGS', 0, true)])).toMatchObject([{ path: '/APM/LOGS' }])
  })
  it('sorts folders first whichever way round, and numbers as numbers', () => {
    const all = [entry('log10', false, 1), entry('z', true), entry('log9', false, 5)]
    expect(sorted(all, 'name', false).map((e) => e.name)).toEqual(['z', 'log9', 'log10'])
    expect(sorted(all, 'name', true).map((e) => e.name)).toEqual(['z', 'log10', 'log9'])
    expect(sorted(all, 'size', true).map((e) => e.name)).toEqual(['z', 'log9', 'log10'])
  })
  it('says sizes, types, what is picked, and what a deletion takes', () => {
    expect([sizeText(3), sizeText(48_200_000), sizeText(1500)]).toEqual(['3 B', '48.2 MB', '1.5 kB'])
    expect([typeOf(entry('a.bin')), typeOf(entry('a')), typeOf(entry('a.b', true))]).toEqual(['BIN file', 'File', 'Folder'])
    const all = [entry('a', true), entry('b', false, 1000), entry('c', false, 500)]
    expect(summary(all, new Set())).toBe('1 folder, 2 files, 1.5 kB')
    expect(summary(all, new Set(['a', 'c']))).toBe('1 folder, 1 file picked, 500 B')
    expect(summary([], new Set())).toBe('0 files')
    expect(deleteQuestion([all[1]!])).toBe("Delete b from the vehicle? This can't be undone.")
    expect(deleteQuestion([all[0]!])).toContain('the folder a and everything in it')
    expect(deleteQuestion(all)).toContain('these 3 files and folders, with everything in the folders,')
  })
  it('takes no name with a slash in it', () => {
    expect([badName('a/b'), badName(' '), badName('..')].every((x) => x !== undefined)).toBe(true)
    expect(badName('notes.txt')).toBeUndefined()
  })
  it('a dropped folder is made before what is in it', async () => {
    const f = (name: string) => ({ isFile: true, name, file: (ok: (f: unknown) => void) => { ok({ name }) } })
    const d = (name: string, has: unknown[]) => {
      const left = [has, []]
      return { isFile: false, name, createReader: () => ({ readEntries: (ok: (e: unknown) => void) => { ok(left.shift()) } }) }
    }
    const got = await uploadOf([d('top', [f('1'), d('in', [f('2')])]), f('3')] as unknown as FileSystemEntry[])
    expect(got.folders).toEqual(['top', 'top/in'])
    expect(got.files.map((x) => x.path)).toEqual(['top/1', 'top/in/2', '3'])
  })
})
