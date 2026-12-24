/** The Theme list: which themes are in it, and in what order. docs/themes.md, `order`. */
import { expect, it } from 'vitest'
import { readThemes } from '../src/stores/themes.ts'

const own = (id: string, more: object = {}) => ({ id, json: JSON.stringify({ version: 1, name: id, extends: 'td', ...more }) })
it('has the standard theme first, then the app\u2019s in the places they ask for', () => {
  expect(readThemes([]).list.map((t) => t.name)).toEqual(['Titan Dynamics', 'Snipes', 'Recon', 'Burnt Kermit', 'Glacier', 'Neon Dusk'])
})
it('has a person\u2019s own after them: by the places they ask for, then by name', () => {
  const { list } = readThemes([own('zulu', { order: 1 }), own('alpha'), own('mike', { order: 0 }), own('bravo')])
  expect(list.slice(6).map((t) => t.id)).toEqual(['mike', 'zulu', 'alpha', 'bravo'])
  // one that is wrong is in the list all the same, and says why
  expect(readThemes([own('odd', { order: -1 })]).list.at(-1)).toMatchObject({ id: 'odd', problem: expect.stringMatching(/order/) })
})
