/**
 * Writes packages/core/data/themes/theme.schema.json, with which an editor says what a theme's file can have: the format
 * (core/src/theme/format.ts), and the tokens there are (the base theme's). `node tools/themes/schema.ts`
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { themeJsonSchema } from '../../packages/core/src/theme/schema.ts'

const folder = new URL('../../packages/core/data/themes/', import.meta.url)
const base = readFileSync(new URL('base/theme.json', folder), 'utf8')
writeFileSync(new URL('theme.schema.json', folder), `${JSON.stringify(themeJsonSchema(base), null, 2)}\n`)
