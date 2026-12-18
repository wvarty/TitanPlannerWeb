/** A node's parameters. TP DroneCAN.cs GetParameters, SetParameter. */
import { bytesOf, textOf, type DsdlStruct } from './dsdl.ts'
import { GET_SET, type GetSetResponse, type ParamValue } from './messages.ts'
import { NoAnswer, type DroneCan } from './node.ts'

export type CanParamType = 'integer' | 'real' | 'boolean' | 'string'
export interface CanParam {
  name: string
  type: CanParamType
  value: number | string
  default?: number | string
  min?: number
  max?: number
}

function valueOf(v: ParamValue): { type: CanParamType; value: number | string } | undefined {
  if (v.integer_value !== undefined) return { type: 'integer', value: Number(v.integer_value) }
  if (v.real_value !== undefined) return { type: 'real', value: v.real_value }
  if (v.boolean_value !== undefined) return { type: 'boolean', value: v.boolean_value }
  if (v.string_value !== undefined) return { type: 'string', value: textOf(v.string_value) }
  return undefined
}
function paramOf(r: GetSetResponse): CanParam | undefined {
  const name = textOf(r.name)
  const now = valueOf(r.value)
  if (!name || !now) return undefined
  const standard = valueOf(r.default_value)?.value
  const min = valueOf(r.min_value)?.value
  const max = valueOf(r.max_value)?.value
  return {
    name, ...now, ...(standard !== undefined && { default: standard }),
    ...(typeof min === 'number' && { min }), ...(typeof max === 'number' && { max }),
  }
}

export interface CanParams {
  params: CanParam[]
  /** it stopped answering before the end */
  complete: boolean
}
/** Asked for by number from 0 on, until the node has none. `onParam`: how many there are so far, and the last. */
export async function getParams(can: DroneCan, node: number, signal?: AbortSignal, onParam?: (count: number, name: string) => void): Promise<CanParams> {
  const params = new Map<string, CanParam>()
  for (let index = 0; index < 8192; index++) {
    let r: GetSetResponse
    try {
      r = await can.call(node, GET_SET, { index, value: { empty: {} } }, { what: 'list its parameters', every: 333, tries: 7, signal }) as GetSetResponse
    } catch (e) {
      if (e instanceof NoAnswer && index > 0) return { params: [...params.values()], complete: false }
      throw e
    }
    // by its name, or a node that has a parameter without a value would end the list there
    const name = textOf(r.name)
    if (!name) break
    const p = paramOf(r)
    if (p) params.set(name, p)
    onParam?.(params.size, name)
  }
  return { params: [...params.values()], complete: true }
}

function wireValue(type: CanParamType, value: number | string): DsdlStruct {
  switch (type) {
    case 'integer': return { integer_value: BigInt(Math.round(Number(value))) }
    case 'real': return { real_value: Number(value) }
    case 'boolean': return { boolean_value: Number(value) > 0 ? 1 : 0 }
    case 'string': return { string_value: bytesOf(String(value)) }
  }
}
/** What the node has after it, which it may have limited. It keeps it over a restart only once it is told to save. */
export async function setParam(can: DroneCan, node: number, name: string, type: CanParamType, value: number | string, signal?: AbortSignal): Promise<CanParam> {
  const r = await can.call(node, GET_SET, { index: 0, value: wireValue(type, value), name: bytesOf(name) }, { what: `set ${name}`, signal }) as GetSetResponse
  const p = paramOf(r)
  if (p?.name !== name) throw new Error(`Node ${node} has no ${name}`)
  return p
}
