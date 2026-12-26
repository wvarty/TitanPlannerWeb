import { beforeEach, expect, test } from 'vitest'
import { list, makeFolder, setRoot, write } from '../src/files.ts'
import { prepareThemes, readOwnThemes, themesDir } from '../src/themes.ts'
import { asFolder, FakeFolder } from './storage.ts'

beforeEach(() => setRoot(asFolder(new FakeFolder())))
const put = async (name: string, text: string) => write(`${themesDir}/${name}`, new Blob([text]))

test('none, before there is a folder', async () => {
  expect(await readOwnThemes()).toEqual([])
})
test('a folder with its css, a file alone, and a folder before a file of its name', async () => {
  await prepareThemes()
  await makeFolder(`${themesDir}/both`)
  await put('both/theme.json', '{"in":"folder"}')
  await put('both/theme.css', 'a{}')
  await put('both.json', '{"in":"file"}')
  await put('alone.json', '{}')
  await put('notes.txt', 'none')
  await makeFolder(`${themesDir}/empty`)
  expect(await readOwnThemes()).toEqual([{ id: 'alone', json: '{}', css: undefined }, { id: 'both', json: '{"in":"folder"}', css: 'a{}' }])
  // the schema is there for an editor, and is no theme
  expect((await list(themesDir)).map((e) => e.name)).toContain('theme.schema.json')
})
