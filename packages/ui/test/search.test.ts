import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { problemUrl } from '../src/help/links.ts'
import { find, score } from '../src/search/find.ts'

const all = [
  { title: 'RTL_ALTITUDE', detail: 'RTL altitude', words: 'Target altitude above home for RTL mode.' }, { title: 'Set mode RTL', detail: '', words: 'RTL' },
  { title: 'FailSafe', detail: 'SETUP, Mandatory Hardware', words: 'battery RTL land throttle' }, { title: 'WP_LOITER_RAD', detail: 'Waypoint Loiter Radius', words: 'Defines the distance' }, { title: 'Startle', detail: '', words: '' },
]
const names = (q: string) => find(all, q).map((e) => e.title)
it('puts the name that begins with it first, then those that hold it, then those also known by it', () => {
  expect(names('rtl')).toEqual(['RTL_ALTITUDE', 'Set mode RTL', 'Startle', 'FailSafe'])
})
it('wants every word, in any order, with or without the underscore', () => {
  expect(names('loiter radius')).toEqual(['WP_LOITER_RAD'])
  expect(names('rad loiter wp')).toEqual(['WP_LOITER_RAD'])
  expect(names('wp_loiter')).toEqual(['WP_LOITER_RAD'])
  expect(names('loiter battery')).toEqual([])
  expect(score(all[0]!, '  ')).toBe(0)
})
it('a problem report has the details, and is only a page to open', () => {
  const url = new URL(problemUrl('Titan Planner Next 1.0\nmacOS'))
  expect(url.hostname).toBe('github.com')
  expect(url.searchParams.get('body')).toMatch(/Steps:[^]*Titan Planner Next 1\.0\nmacOS$/)
})
it('every package the app depends on is among the licenses: run node tools/licenses/generate.ts', () => {
  const root = join(import.meta.dirname, '../../..')
  const listed = new Set((JSON.parse(readFileSync(join(root, 'packages/ui/src/help/licenses.json'), 'utf8')) as { name: string }[]).map((l) => l.name))
  const dirs = [...readdirSync(join(root, 'packages')).map((p) => join(root, 'packages', p)), join(root, 'apps/desktop')]
  const wanted = dirs.flatMap((d) => Object.keys((JSON.parse(readFileSync(join(d, 'package.json'), 'utf8')) as { dependencies?: Record<string, string> }).dependencies ?? {})).filter((n) => !n.startsWith('@tpn/'))
  expect(wanted.filter((n) => !listed.has(n))).toEqual([])
})
