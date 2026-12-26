import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { parseTpConfig, Settings } from '../src/main/settings.ts'

let dir: string
const at = (name: string) => join(dir, name)
const json = (name: string) => JSON.parse(readFileSync(at(name), 'utf8')) as Record<string, string>
const open = (defaults?: Record<string, string>) => new Settings(at('settings.json'), defaults)
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'tgcs-settings-')) })
afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
  vi.restoreAllMocks()
})

describe('profiles: TP Settings.cs', () => {
  it('saving makes a profile of what is set and goes on with it', () => {
    const s = open()
    s.set({ distunits: 'Feet' })
    s.saveAs('field_2')
    s.set({ distunits: 'Meters', gcsid: '254' })
    expect(s.profiles()).toEqual(['Default', 'field_2'])
    expect(json('settings.json')).toEqual({ distunits: 'Feet' })
    expect(json('settings_field_2.json')).toEqual({ distunits: 'Meters', gcsid: '254' })
    const again = open()
    expect([again.profile, again.get('gcsid')]).toEqual(['field_2', '254'])
  })
  it('loading another one tells every difference, with null for what it does not have', () => {
    const s = open()
    s.set({ a: '1', b: '2' })
    s.saveAs('other')
    s.set({ a: null, b: '3', c: '4' })
    const heard: unknown[] = []
    s.onChange((c) => heard.push(c))
    s.load('Default')
    expect(heard).toEqual([{ c: null, a: '1', b: '2' }])
    expect(s.all()).toEqual({ a: '1', b: '2' })
    expect(json('settings_other.json')).toEqual({ b: '3', c: '4' })
    expect(() => s.load('none')).toThrow('no settings profile')
  })
  it('names: letters, numbers and underscores, at most 20, and one file for names that differ in case', () => {
    const s = open()
    for (const bad of ['', 'a b', '../x', 'a'.repeat(21), 'é']) expect(() => s.saveAs(bad)).toThrow()
    s.saveAs('Field')
    s.saveAs('FIELD')
    expect(s.profiles()).toEqual(['Default', 'FIELD'])
    s.saveAs('default')
    expect([s.profile, existsSync(at('settings_default.json'))]).toEqual(['Default', false])
  })
  it('a profile whose file is gone: the first one', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    writeFileSync(at('settings.json'), '{"a":"1"}')
    writeFileSync(at('profile.txt'), 'gone\n')
    const s = open()
    expect([s.profile, s.get('a')]).toEqual(['Default', '1'])
  })
  it('reset clears this profile only, keeps the file as .bak, and leaves a build\'s own defaults', () => {
    const s = open({ gcsid: '250' })
    s.set({ a: '1' })
    s.saveAs('p')
    s.set({ a: '2', gcsid: '9' })
    s.reset()
    expect(s.all()).toEqual({ gcsid: '250' })
    expect(json('settings_p.json.bak')).toEqual({ a: '2', gcsid: '9' })
    expect(json('settings.json')).toEqual({ a: '1', gcsid: '250' })
  })
})
it('a file that can not be read is kept, so that the POIs in it are not written over', () => {
  writeFileSync(at('settings.json'), '{"POIs": "-35.4\\t149.2\\tMast"')
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  expect(open().all()).toEqual({})
  expect(readFileSync(at('settings.json.bad'), 'utf8')).toContain('Mast')
})
it('reads TP\'s config.xml', () => {
  expect(parseTpConfig('<?xml version="1.0" encoding="utf-8"?>\n<Config>\n  <distunits>Feet</distunits>\n  <a____b>x &amp; &lt;y&gt; &#176;&#xB0;</a____b>\n  <empty />\n  <none></none>\n</Config>'))
    .toEqual({ distunits: 'Feet', 'a/b': 'x & <y> °°', empty: '', none: '' })
})
