/** The JSON schema of a theme's file, for editors. tools/themes/schema.ts writes it. */
import { z } from 'zod'
import { readTheme, themeSchema, type TokenTree } from './format.ts'

type Schema = Record<string, unknown>
const tokens = (tree: TokenTree): Schema => ({
  type: 'object', additionalProperties: false,
  properties: Object.fromEntries(Object.entries(tree).map(([k, v]) => [k, typeof v === 'object' ? tokens(v) : { type: ['string', 'number'], ...(typeof v !== 'object' && { default: v }) }])),
})
/** Every token there is, wherever the base has it: once for all, or for dark and light. */
function merged(a: TokenTree = {}, b: TokenTree = {}): TokenTree {
  const out: TokenTree = { ...a }
  for (const [k, v] of Object.entries(b)) { const was = out[k]; out[k] = typeof v === 'object' && typeof was === 'object' ? merged(was, v) : v }
  return out
}
/** `base`: the text of the base theme's file. */
export function themeJsonSchema(base: string): Schema {
  const file = readTheme({ id: 'base', json: base }), all = tokens(merged(merged(file.tokens, file.light), file.dark))
  // a theme's own colors, which only its tokens refer to
  ;(all['properties'] as Schema)['palette'] = { type: 'object', additionalProperties: { type: 'string' } }
  const { $schema, properties, ...rest } = z.toJSONSchema(themeSchema, { io: 'input', unrepresentable: 'any' }) as { $schema: string; properties: Schema }
  delete (rest as Schema)['$defs']
  const part = { $ref: '#/$defs/tokens' }
  return { $schema, title: 'Titan Planner Web theme', ...rest, properties: { ...properties, tokens: part, dark: part, light: part }, $defs: { tokens: all } }
}
