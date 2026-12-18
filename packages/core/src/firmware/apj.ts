/**
 * .apj and .px4 firmware files: JSON with the image compressed and in base64.
 * TP ExtLibs/px4uploader/Firmware.cs, ExtLibs/Utilities/apj_tool.cs; ArduPilot Tools/scripts/apj_tool.py.
 */
import { unzlibSync, zlibSync } from 'fflate'
import { ascii, find, fromBase64, toBase64, view } from './bytes.ts'
import { findDescriptor, isIntact, updateCrcs } from './descriptor.ts'

export interface Apj {
  boardId: number
  /** for the processor's own flash, filled up with 0xFF to a multiple of 4; empty when the file has none */
  image: Uint8Array
  /** for the board's external flash */
  external: Uint8Array
  /** the board it was built for, "CubeOrange" */
  summary: string
  description: string
  version: string
  gitIdentity: string
  usbId: string
  signed: boolean
}

const text = (v: unknown): string => (typeof v === 'string' || typeof v === 'number' ? String(v) : '')

function header(json: string): Record<string, unknown> {
  let h: unknown
  try {
    h = JSON.parse(json.replace(/^\uFEFF/, ''))
  } catch {
    h = undefined
  }
  if (typeof h !== 'object' || h === null || Array.isArray(h)) throw new Error("This isn't a firmware file.")
  return h as Record<string, unknown>
}

/** TP flashes what it could read of a damaged one. This one refuses it. */
function inflate(data: unknown, size: unknown): Uint8Array {
  if (size === undefined || size === 0) return new Uint8Array()
  // no flight controller has more
  if (typeof size !== 'number' || !Number.isInteger(size) || size < 0 || size > 0x8000000 || typeof data !== 'string') throw new Error('The firmware file is damaged.')
  let image: Uint8Array
  try {
    image = unzlibSync(fromBase64(data), { out: new Uint8Array(size + 1) })
  } catch {
    throw new Error("The firmware file is damaged: its image can't be unpacked.")
  }
  if (image.length !== size) throw new Error(`The firmware file is damaged: its image has ${image.length > size ? 'more than' : `${image.length} of`} ${size} bytes.`)
  return image
}
function padded(image: Uint8Array): Uint8Array {
  if (image.length % 4 === 0) return image
  const out = new Uint8Array(image.length + 4 - (image.length % 4)).fill(0xff)
  out.set(image)
  return out
}

export function parseApj(json: string): Apj {
  const h = header(json)
  if (typeof h['board_id'] !== 'number') throw new Error("The firmware file doesn't say which board it is for.")
  return {
    boardId: h['board_id'], image: padded(inflate(h['image'], h['image_size'])), external: padded(inflate(h['extf_image'], h['extf_image_size'])),
    summary: text(h['summary']), description: text(h['description']), version: text(h['version']), gitIdentity: text(h['git_identity']), usbId: text(h['USBID']),
    signed: h['signed_firmware'] === true,
  }
}

/** Boards that run from external flash have their whole firmware in that image, and nothing in the other. */
const mainImage = (h: Record<string, unknown>): ['image', 'image_size'] | ['extf_image', 'extf_image_size'] => (h['image_size'] || !h['extf_image_size'] ? ['image', 'image_size'] : ['extf_image', 'extf_image_size'])

/** The file with another image in place of its own; everything else as it was. */
export function withImage(json: string, change: (image: Uint8Array) => { image: Uint8Array; fields?: Record<string, unknown> }): string {
  const h = header(json)
  const [key, sizeKey] = mainImage(h)
  const { image, fields } = change(inflate(h[key], h[sizeKey]))
  const total = h['flash_total']
  const out = {
    ...h, [key]: toBase64(zlibSync(image, { level: 9 })), [sizeKey]: image.length, ...(key === 'image' && typeof total === 'number' && { flash_free: total - image.length }), ...fields,
  }
  return JSON.stringify(out, null, 4)
}

/** Ahead of the space for default parameters: "PARMDEF", a 0, and these; then its size and how much of it is used. */
const MAGIC = [0x55, 0x37, 0xf4, 0xa0, 0x38, 0x5d, 0x48, 0x5b]
export function defaultsArea(image: Uint8Array): { at: number; size: number; length: number } | undefined {
  const name = ascii('PARMDEF\0')
  for (let i = find(image, name); i >= 0; i = find(image, name, i + 1)) {
    const at = i + name.length
    if (find(image.subarray(at, at + MAGIC.length), MAGIC) !== 0 || at + 12 > image.length) continue
    const v = view(image)
    const size = v.getUint16(at + 8, true)
    return { at: at + 12, size, length: Math.min(v.getUint16(at + 10, true), size) }
  }
  return undefined
}
export function readDefaults(json: string): string {
  const { image: own, external } = parseApj(json)
  const image = own.length > 0 ? own : external
  const area = defaultsArea(image)
  if (!area) throw new Error('This firmware has no room for default parameters.')
  return new TextDecoder().decode(image.subarray(area.at, area.at + area.length))
}
/**
 * Puts the parameters the firmware starts with, after a reset too, into the file. The image's checksums are put right with
 * them: TP leaves them, and a bootloader that checks them then doesn't start the firmware. A signature is lost.
 */
export function writeDefaults(json: string, params: string): string {
  return withImage(json, (image) => {
    const area = defaultsArea(image)
    if (!area) throw new Error('This firmware has no room for default parameters.')
    const data = new TextEncoder().encode(params.replace(/\r\n?/g, '\n'))
    if (data.length > area.size) throw new Error(`The parameters take ${data.length} bytes, and this firmware has room for ${area.size}.`)
    const descriptor = findDescriptor(image)
    const intact = descriptor && isIntact(image, descriptor)
    const out = image.slice()
    out.fill(0, area.at, area.at + area.size)
    out.set(data, area.at)
    view(out).setUint16(area.at - 2, data.length, true)
    if (intact) updateCrcs(out, descriptor)
    return { image: out, fields: { signed_firmware: undefined } }
  })
}
