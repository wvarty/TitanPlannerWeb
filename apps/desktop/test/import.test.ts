import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync, existsSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Importer } from '../src/main/import.ts'
import { Settings } from '../src/main/settings.ts'

let dir: string
let settings: Settings
const put = (path: string, text: string) => {
  const file = join(dir, path)
  mkdirSync(join(file, '..'), { recursive: true })
  writeFileSync(file, text)
}
const config = (body: string) => `<?xml version="1.0" encoding="utf-8"?>\r\n<Config>${body}</Config>`
const run = (i: Importer, from: string, signal = new AbortController().signal) => i.run(join(dir, from), signal, () => undefined)
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'tgcs-import-'))
  settings = new Settings(join(dir, 'ours', 'settings.json'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('the import of TP (DataFolderMigration.cs)', () => {
  it('is offered once, and takes the settings and the profiles', async () => {
    put('Documents/TitanPlanner/config.xml', config('<distunits>Feet</distunits><COM7_BAUD>57600</COM7_BAUD><MainWidth>900</MainWidth><speechbattery>a &amp; b</speechbattery><x____y>1</x____y>'))
    put('Documents/TitanPlanner/config_night.xml', config('<distunits>Meters</distunits>'))
    const before = readFileSync(join(dir, 'Documents/TitanPlanner/config.xml'), 'utf8')
    const i = new Importer(settings, join(dir, 'Documents'), join(dir, 'Documents', 'Titan GCS'))
    const offer = await i.offer()
    expect(offer).toMatchObject({ settings: 4, profiles: ['night'] })
    put('Documents/TitanPlanner/logs/a.tlog', 'theirs')
    expect(await run(i, 'Documents/TitanPlanner')).toEqual({ settings: 4, profiles: ['night'], files: 1, failed: 0 })
    // a data folder of its own, beside TP's
    expect(readFileSync(join(dir, 'Documents/Titan GCS/logs/a.tlog'), 'utf8')).toBe('theirs')
    expect(settings.all()).toMatchObject({ distunits: 'Feet', COM7_BAUD: '57600', speechbattery: 'a & b', 'x/y': '1' })
    expect(settings.get('MainWidth')).toBeUndefined()
    expect(settings.profiles()).toContain('night')
    expect(await i.offer()).toBeNull()
    expect(readFileSync(join(dir, 'Documents/TitanPlanner/config.xml'), 'utf8')).toBe(before)
    expect(readdirSync(join(dir, 'Documents/TitanPlanner')).sort()).toEqual(['config.xml', 'config_night.xml', 'logs'])
  })
  it('is not offered again once declined, and finds the Mission Planner that came before', async () => {
    put('Documents/Mission Planner/config.xml', config('<a>1</a>'))
    const i = new Importer(settings, join(dir, 'Documents'), join(dir, 'data'))
    expect((await i.offer())?.folder).toBe(join(dir, 'Documents', 'Mission Planner'))
    i.decline()
    expect(await new Importer(new Settings(join(dir, 'ours', 'settings.json')), join(dir, 'Documents'), join(dir, 'data')).offer()).toBeNull()
  })
  it('copies files that are missing, never over one that is here', async () => {
    put('tp/config.xml', config(''))
    put('tp/logs/QUADROTOR/1/a.tlog', 'theirs')
    put('tp/param/x.param', 'theirs')
    put('tp/half.txt.migrating', 'a rest')
    put('data/param/x.param', 'ours')
    const i = new Importer(settings, join(dir, 'Documents'), join(dir, 'data'))
    const time = statSync(join(dir, 'tp/logs/QUADROTOR/1/a.tlog')).mtimeMs
    expect(await run(i, 'tp')).toMatchObject({ files: 1, failed: 0 })
    expect(readFileSync(join(dir, 'data/logs/QUADROTOR/1/a.tlog'), 'utf8')).toBe('theirs')
    expect(readFileSync(join(dir, 'data/param/x.param'), 'utf8')).toBe('ours')
    expect(statSync(join(dir, 'tp/logs/QUADROTOR/1/a.tlog')).mtimeMs).toBe(time)
    expect(readdirSync(join(dir, 'data')).sort()).toEqual(['logs', 'param'])
    expect(await run(i, 'tp')).toMatchObject({ files: 0 })
  })
  it('that was stopped leaves no half file and is offered again', async () => {
    put('Documents/TitanPlanner/config.xml', config('<a>1</a>'))
    put('Documents/TitanPlanner/big.bin', 'x'.repeat(5_000_000))
    const i = new Importer(settings, join(dir, 'Documents'), join(dir, 'data'))
    const stop = new AbortController()
    const going = i.run(join(dir, 'Documents/TitanPlanner'), stop.signal, (p) => p.percent >= 0 && stop.abort())
    await expect(going).rejects.toThrow()
    expect(existsSync(join(dir, 'data/big.bin')) || existsSync(join(dir, 'data/big.bin.migrating'))).toBe(false)
    expect(settings.get('a')).toBeUndefined()
    expect(await i.offer()).not.toBeNull()
  })
  it('says what folder it needs, and takes none inside the other', async () => {
    put('empty/readme.txt', '')
    put('data/config.xml', config(''))
    const i = new Importer(settings, join(dir, 'Documents'), join(dir, 'data', 'deeper'))
    await expect(i.look(join(dir, 'empty'))).rejects.toThrow('There is no config.xml')
    await expect(run(i, 'data')).rejects.toThrow('inside one another')
  })
  it.skipIf(process.platform === 'win32')('leaves out what means something only on Windows', async () => {
    put('tp/config.xml', config('<logdirectory>C:\\Logs</logdirectory><comport>COM7</comport><theme>x</theme>'))
    await run(new Importer(settings, dir, join(dir, 'data')), 'tp')
    expect(settings.all()).toEqual({ theme: 'x', tp_import: 'done' })
  })
})
