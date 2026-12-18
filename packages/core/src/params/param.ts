import { MAV_PARAM_TYPE } from '../mavlink/generated/enums.ts'

/** One parameter as the vehicle reported it. TP MAVLinkParam.cs. */
export interface Param {
  readonly name: string
  readonly value: number
  /** MAV_PARAM_TYPE the vehicle gave it */
  readonly type: number
  readonly defaultValue?: number | undefined
}

/** A vehicle's parameters, in the order received. TP MAVLinkParamList. */
export class ParamList {
  #map = new Map<string, Param>()
  /** param_count from the vehicle */
  totalReported = 0
  /** bumped on every change */
  version = 0
  get(name: string): Param | undefined {
    return this.#map.get(name)
  }
  value(name: string): number | undefined {
    return this.#map.get(name)?.value
  }
  has(name: string): boolean {
    return this.#map.has(name)
  }
  set(p: Param): void {
    const old = this.#map.get(p.name)
    this.#map.set(p.name, p.defaultValue === undefined && old?.defaultValue !== undefined ? { ...p, defaultValue: old.defaultValue } : p)
    this.version++
  }
  replaceAll(list: Iterable<Param>, total: number): void {
    this.#map = new Map([...list].map((p) => [p.name, p]))
    this.totalReported = total
    this.version++
  }
  get size(): number {
    return this.#map.size
  }
  [Symbol.iterator](): IterableIterator<Param> {
    return this.#map.values()
  }
}

/**
 * A float as the decimal the person set: 0.1 rather than 0.10000000149. TP MAVLinkParam.RoundToSignificantDigits.
 * TP also rounds integers that arrived in a float, which spoils those over 10000000; we leave them whole.
 */
export const roundFloat = (x: number): number => (Number.isFinite(x) ? Number(x.toPrecision(7)) : x)

/** PARAM_VALUE's float holds the integer's bits when the vehicle is not "PARAM_FLOAT" (TP MAVLinkParam). */
export function paramFromWire(wire: number, type: number, byteEncoded: boolean): number {
  if (!byteEncoded || type === MAV_PARAM_TYPE.REAL32) return type === MAV_PARAM_TYPE.REAL32 ? roundFloat(wire) : wire
  const v = new DataView(new ArrayBuffer(4))
  v.setFloat32(0, wire, true)
  switch (type) {
    case MAV_PARAM_TYPE.UINT8: return v.getUint8(0)
    case MAV_PARAM_TYPE.INT8: return v.getInt8(0)
    case MAV_PARAM_TYPE.UINT16: return v.getUint16(0, true)
    case MAV_PARAM_TYPE.INT16: return v.getInt16(0, true)
    case MAV_PARAM_TYPE.UINT32: return v.getUint32(0, true)
    case MAV_PARAM_TYPE.INT32: return v.getInt32(0, true)
    default: return wire
  }
}
/** The four bytes of a param_value field. */
export function paramToWire(value: number, type: number, byteEncoded: boolean): number {
  if (!byteEncoded) return value
  const v = new DataView(new ArrayBuffer(4))
  switch (type) {
    case MAV_PARAM_TYPE.UINT8: v.setUint8(0, value); break
    case MAV_PARAM_TYPE.INT8: v.setInt8(0, value); break
    case MAV_PARAM_TYPE.UINT16: v.setUint16(0, value, true); break
    case MAV_PARAM_TYPE.INT16: v.setInt16(0, value, true); break
    case MAV_PARAM_TYPE.UINT32: v.setUint32(0, value, true); break
    case MAV_PARAM_TYPE.INT32: v.setInt32(0, value, true); break
    default: return value
  }
  return v.getFloat32(0, true)
}
