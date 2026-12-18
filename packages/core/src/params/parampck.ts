import { MAV_PARAM_TYPE } from '../mavlink/generated/enums.ts'
import { roundFloat, type Param } from './param.ts'

const MAGIC = 0x671b
const MAGIC_WITH_DEFAULTS = 0x671c

/**
 * Reads ArduPilot's `@PARAM/param.pck`. Undefined when it isn't a whole one. TP parampck.cs unpack.
 *
 * A header of magic, count and total (uint16 each), then for each parameter: type (low 4 bits) and flags (high 4, bit 0: a
 * default follows the value), length of the name it has in common with the one before (low 4) and of the rest less one
 * (high 4), the rest of the name, the value. Zeros between parameters are padding.
 */
export function unpackParams(data: Uint8Array): Param[] | undefined {
  if (data.length < 6) return undefined
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const magic = v.getUint16(0, true)
  const count = v.getUint16(2, true)
  const total = v.getUint16(4, true)
  if (magic !== MAGIC && magic !== MAGIC_WITH_DEFAULTS) return undefined
  const withDefaults = magic === MAGIC_WITH_DEFAULTS

  const out: Param[] = []
  let last = ''
  let o = 6
  try {
    for (;;) {
      while (o < data.length && data[o] === 0) o++
      if (o === data.length) break
      const head = v.getUint8(o++)
      const lengths = v.getUint8(o++)
      const common = lengths & 0x0f
      if (common > last.length) return undefined
      let name = last.slice(0, common)
      for (let n = (lengths >> 4) + 1; n > 0; n--) name += String.fromCharCode(v.getUint8(o++))
      last = name

      const read = (): number => {
        switch (head & 0x0f) {
          case 1: return v.getInt8(o++)
          case 2: return v.getInt16((o += 2) - 2, true)
          case 3: return v.getInt32((o += 4) - 4, true)
          case 4: return roundFloat(v.getFloat32((o += 4) - 4, true))
          default: throw new RangeError('unknown type')
        }
      }
      const value = read()
      const defaultValue = withDefaults ? (head & 0x10 ? read() : value) : undefined
      out.push({ name, value, type: TYPES[head & 0x0f]!, defaultValue })
    }
  } catch (e) {
    // cut short, or a type there isn't
    if (e instanceof RangeError) return undefined
    throw e
  }
  return out.length === count && count <= total ? out : undefined
}

const TYPES = [0, MAV_PARAM_TYPE.INT8, MAV_PARAM_TYPE.INT16, MAV_PARAM_TYPE.INT32, MAV_PARAM_TYPE.REAL32] as const
