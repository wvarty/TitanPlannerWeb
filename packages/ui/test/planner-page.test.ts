import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { checkProfileName } from '../src/config/pages/planner/profiles.ts'
import { keysText, shortcutList } from '../src/shell/shortcut-list.ts'
import { SpeechQueue } from '../src/speech/speaker.ts'
import { beepOf } from '../src/speech/vario.ts'

const src = join(import.meta.dirname, '../src')
const used = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f))
  .flatMap((f) => [...readFileSync(join(src, f), 'utf8').matchAll(/useShortcut\('([^']+)', (?:'([^']+)'|"([^"]+)")/g)].map((m) => ({ keys: m[1]!, text: m[2] ?? m[3]! })))

describe('the list of keyboard shortcuts', () => {
  it('has every shortcut of the code, and none the code lacks: add yours to shell/shortcut-list.ts', () => {
    const line = (s: { keys: string; text: string }) => `${s.keys}: ${s.text}`
    const tab = (s: { keys: string }) => /^Ctrl\+\d$/.test(s.keys)
    expect(used.filter(tab)).toHaveLength(10)
    expect([...new Set(used.filter((s) => !tab(s)).map(line))].sort()).toEqual(shortcutList.filter((s) => !s.keys.includes(' to ')).map(line).sort())
  })
  it("shows a Mac's own keys there", () => {
    expect([keysText('Ctrl+Shift+W', true), keysText('Ctrl+Shift+W', false), keysText('F2', true)]).toEqual(['⌘ ⇧ W', 'Ctrl Shift W', 'F2'])
  })
})
it('profile names: TP BUT_saveProfile_Click', () => {
  expect([checkProfileName('Field_kit2'), checkProfileName(' ')?.slice(0, 12), checkProfileName('a'.repeat(21))?.slice(-16), checkProfileName('a-b')?.slice(0, 34)])
    .toEqual([undefined, 'Please enter', 'characters long.', 'Configuration name can only contai'])
})
it('of call-outs with the same key only the newest waits, in its place', () => {
  const q = new SpeechQueue()
  for (const [text, key] of [['Battery 11', 'battery'], ['Mode Auto', undefined], ['Battery 10', 'battery']] as const) q.add({ text, key })
  const said = []
  for (let s = q.next(); s; s = q.next()) said.push(s.text)
  expect(said.filter((t) => t.startsWith('Battery'))).toEqual(['Battery 10'])
  expect(said).toContain('Mode Auto')
})
it('the vario is quiet while level, higher and shorter the faster the climb, long and low when sinking: TP Vario.cs', () => {
  expect(beepOf(0.2)).toBeUndefined()
  expect(beepOf(2)).toEqual({ hz: 760, ms: 290, gap: 20 })
  expect(beepOf(-2)).toEqual({ hz: 590, ms: 600, gap: 0 })
})
