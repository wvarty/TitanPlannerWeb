/** What a theme can change comes from the theme: no color of its own in the interface's code, and no theme's name. docs/themes.md */
import { readdirSync, readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { hudViews } from '../src/fly/hud/views.ts'
import { builtin, standard } from '../src/theme/builtin.ts'

const root = new URL('../src/', import.meta.url)
const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).map((f) => f.replaceAll('\\', '/')).filter((f) => /\.(css|tsx?)$/.test(f))
const bare = (s: string) => s.replaceAll(/\/\*[^]*?\*\/|^\s*\/\/.*$/gm, (c) => c.replaceAll(/[^\n]/g, ' ')).replaceAll(/([\s;,{(])\/\/ .*$/gm, '$1')
const sources = files.map((f) => ({ f, text: bare(readFileSync(new URL(f, root), 'utf8')) }))
/** Colors that are the person's, the vehicle's or a file's, and not the interface's. */
const own: Readonly<Record<string, readonly string[]>> = {
  // what TP's mission style has, as it is looked for
  'map/mission-style.ts': ['#b4ff00', '#ffffff40'],
  // where a color the person picks starts
  'map3d/settings.ts': ['#FF0000'], 'plan/StyleEditor.tsx': ['#ffffff', '#ffff00'], 'fly/dashboard/EditTile.tsx': ['#ffffff'],
  // a plugin's white, which goes gray without a link
  'hud/snipes/index.ts': ['#fff', '#ffffff'],
  // under every theme: the system's switch for transparency is off
  'theme/guard.css': ['rgb(1'],
}
const color = /#(?:[\da-f]{8}|[\da-f]{6}|[\da-f]{3,4})\b(?![\w-])|\b(?:rgba?|hsla?)\(\s*[\d.]/gi
const found = (pattern: RegExp) => sources.flatMap(({ f, text }) => text.split('\n').flatMap((line, i) => [...line.matchAll(pattern)].filter((m) => !own[f]?.includes(m[0])).map((m) => `${f}:${i + 1} ${m[0]}`)))

it('no color is written into the interface', () => { expect(found(color)).toEqual([]) })
it('every token that is named is there', () => {
  const css = new Set(Object.keys(standard.dark).map((k) => `--tk-${k.replaceAll('.', '-')}`))
  expect(sources.flatMap(({ f, text }) => [...text.matchAll(/--tk-[\w-]+/g)].filter(([v]) => !css.has(v)).map(([v]) => `${f} ${v}`))).toEqual([])
})
it('nothing asks which theme it is', () => {
  const ids = [...builtin.keys()].filter((id) => id !== 'base')
  const asks = new RegExp(`(?:theme|look)\\w*(?:\\.id)?\\s*[!=]==?\\s*['"](?:${ids.join('|')})['"]|data-theme-id`, 'i')
  expect(sources.filter(({ text }) => asks.test(text)).map((s) => s.f)).toEqual([])
})
it('a theme’s HUD is one there is', () => {
  for (const s of builtin.values()) { const view = (JSON.parse(s.json) as { hud?: { view?: string } }).hud?.view; if (view) expect(hudViews.map((v) => v.id)).toContain(view) }
})
