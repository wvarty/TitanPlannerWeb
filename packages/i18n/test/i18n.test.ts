import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { convert } from '../../../tools/resx-to-json/resx-to-json.ts'
import { Dictionary, language, languageOf, languages, onLanguage, setLanguage, t } from '../src/index.ts'
import { fold, plain } from '../src/text.ts'

afterEach(() => setLanguage('en-US'))
const generated = join(import.meta.dirname, '../src/generated')
const read = (code: string) => JSON.parse(readFileSync(join(generated, `${code}.json`), 'utf8')) as { texts: Record<string, string>; keys: Record<string, string> }

it('finds a text as a screen writes it', () => {
  const d = new Dictionary({ texts: { 'Full Parameter List': 'Liste', 'Baud:': 'Takt:', Save: 'Sichern' }, keys: { 'Plan.save': 'Plan sichern' } }, { texts: { Save: 'Speichern', Load: 'Laden' }, keys: {} })
  expect(['Full parameter list', 'Baud', 'Save...', 'Save:', '&Save', 'Load', 'Other'].map((s) => d.get(s))).toEqual(['Liste', 'Takt', 'Sichern...', 'Sichern:', 'Sichern', 'Laden', undefined])
  expect([d.get('Save', 'Plan.save'), d.get('Save', 'Fly.save')]).toEqual(['Plan sichern', 'Sichern'])
})
it('knows TP’s names of cultures and a system’s', () => {
  expect(['Fr', 'Pl', 'de-AT', 'zh-CN', 'zh-TW', 'zh-HK', 'uk-UA', 'pt-BR', 'sv-SE', '', 'en-GB'].map(languageOf)).toEqual(['fr', 'pl', 'de-DE', 'zh-Hans', 'zh-TW', 'zh-TW', 'uk', 'pt', 'en-US', 'en-US', 'en-US'])
})
it('changes at once, the last choice wins, and English needs no file', async () => {
  let told = 0
  const off = onLanguage(() => told++)
  await Promise.all([setLanguage('de-DE'), setLanguage('tr')])
  expect([language(), t('Connect'), told]).toEqual(['tr', read('tr').texts['Connect'], 1])
  await setLanguage('en-US')
  expect([t('Connect'), told]).toEqual(['Connect', 2])
  off()
})
// how many texts of each language there are: fewer means that the converter lost some
it.each([['ar', 250], ['az-Latn-AZ', 500], ['de-DE', 300], ['es-ES', 95], ['fr', 420], ['id-ID', 240], ['it-IT', 190], ['ja-JP', 490], ['ko-KR', 900], ['pl', 95], ['pt', 520], ['ru-KZ', 620], ['ru-RU', 75], ['tr', 500], ['uk', 880], ['zh-Hans', 550], ['zh-TW', 230]] as const)('%s has at least %i texts', async (code, least) => {
  const { texts, keys } = read(code)
  expect(Object.keys(texts).length).toBeGreaterThanOrEqual(least)
  for (const [en, text] of Object.entries(texts)) {
    expect((text.match(/\{\d+/g) ?? []).sort(), en).toEqual((en.match(/\{\d+/g) ?? []).sort())
    expect(text.trim(), en).not.toBe('')
  }
  // flight modes keep their names
  for (const mode of ['Loiter', 'Land', 'RTL', 'Auto', 'Manual', 'Stabilize']) expect(texts[mode]).toBeUndefined()
  expect(Object.keys(keys).some((k) => k.endsWith('BUT_quickmanual'))).toBe(false)
  await setLanguage(code)
  expect(language()).toBe(code)
})
it('offers every language there is a file of, but the few words of Hungarian and Slovak and what stands behind zh-TW', () => {
  const files = readdirSync(generated).map((f) => f.replace('.json', ''))
  expect(files.filter((f) => !languages.some((l) => l.code === f))).toEqual(['hu', 'sk', 'zh-Hant'])
})
it('a Turkish computer finds and writes the same', () => {
  expect([fold('FILE IS'), plain('&Title  I')]).toEqual(['file is', 'Title I'])
  const d = new Dictionary({ texts: { 'TITLE FILE': 'x' }, keys: {} })
  expect(d.get('title file')).toBe('x')
})

it('reads the forms: the most used word, not what belongs to another text, {0} kept', () => {
  const dir = mkdtempSync(join(tmpdir(), 'resx-'))
  const form = (name: string, all: Record<string, string>) => writeFileSync(join(dir, `${name}.resx`), `<root>${Object.entries(all).map(([k, v]) => `<data name="${k}" xml:space="preserve"><value>${v}</value></data>`).join('')}<data name="a.Size" type="System.Drawing.Size, System.Drawing"><value>1, 2</value></data></root>`)
  try {
    mkdirSync(join(dir, 'obj'))
    for (const [i, word] of ['Kalibrierung', 'Kalibrierung', 'Eichung'].entries()) {
      form(`F${i}`, { 'b.Text': '&amp;Calibration', 'm.Text': 'Loiter' })
      form(`F${i}.de-DE`, { 'b.Text': word, 'm.Text': 'Manuell' })
    }
    form('G', { 's.Text': 'Status', 'n.Text': 'Wrote {0} of {1}', 'o.Text': 'Read {0}' })
    form('G.de', { 's.Text': 'Kalibrierung', 'n.Text': '{0} von {1} geschrieben', 'o.Text': 'Gelesen' })
    expect(Object.fromEntries(convert(dir))).toEqual({ 'de-DE': { texts: { Calibration: 'Kalibrierung', 'Wrote {0} of {1}': '{0} von {1} geschrieben' }, keys: { 'F2.b': 'Eichung' } } })
  } finally { rmSync(dir, { recursive: true }) }
})
