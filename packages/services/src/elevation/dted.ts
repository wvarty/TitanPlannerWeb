/** DTED level 0, 1 and 2 files. TP ExtLibs/Utilities/DTED.cs; format MIL-PRF-89020B. */
import { open, readFile } from 'node:fs/promises'
import { extname } from 'node:path'
import { walk } from '../files.ts'
import { bilinear } from './srtm.ts'

const HEADERS = 80 + 648 + 2700
/** DTED's null elevation, all ones */
const VOID = -32767

export interface DtedFile { path: string; west: number; south: number; columns: number; rows: number; dx: number; dy: number }
/** Columns from the west, each from the south. */
export interface DtedGrid { file: DtedFile; data: Int16Array }

const degrees = (s: string): number => {
  const v = Number(s.slice(0, 3)) + Number(s.slice(3, 5)) / 60 + Number(s.slice(5, 7)) / 3600
  return s[7] === 'W' || s[7] === 'S' ? -v : v
}

/** Reads a file's User Header Label; undefined when it isn't DTED. */
export function parseHeader(path: string, uhl: string): DtedFile | undefined {
  if (!uhl.startsWith('UHL')) return undefined
  const f: DtedFile = {
    path, west: degrees(uhl.slice(4, 12)), south: degrees(uhl.slice(12, 20)),
    // tenths of a second
    dx: Number(uhl.slice(20, 24)) / 36_000, dy: Number(uhl.slice(24, 28)) / 36_000,
    columns: Number(uhl.slice(47, 51)), rows: Number(uhl.slice(51, 55)),
  }
  const sane = [f.west, f.south, f.dx, f.dy].every(Number.isFinite) && f.dx > 0 && f.dy > 0 &&
    [f.columns, f.rows].every((n) => Number.isInteger(n) && n > 1)
  return sane ? f : undefined
}

/** Every DTED file in some folders, the most detailed level first. */
export async function findDted(folders: string[]): Promise<DtedFile[]> {
  const found: DtedFile[] = []
  for (const folder of folders) {
    for await (const path of walk(folder)) {
      if (!/\.dt[012]$/i.test(path)) continue
      const file = await open(path, 'r').catch(() => undefined)
      if (!file) continue
      try {
        const b = Buffer.alloc(80)
        await file.read(b, 0, 80, 0)
        const header = parseHeader(path, b.toString('latin1'))
        if (header) found.push(header)
      } finally {
        await file.close()
      }
    }
  }
  return found.sort((a, b) => extname(b.path).toLowerCase().localeCompare(extname(a.path).toLowerCase()))
}

export const covers = (f: DtedFile, lat: number, lng: number): boolean =>
  lng >= f.west && lng <= f.west + (f.columns - 1) * f.dx && lat >= f.south && lat <= f.south + (f.rows - 1) * f.dy

export async function readDted(file: DtedFile): Promise<DtedGrid> {
  const b = await readFile(file.path)
  const data = new Int16Array(file.columns * file.rows).fill(VOID)
  const length = 12 + file.rows * 2
  for (let o = HEADERS; o + length <= b.length; o += length) {
    if (b[o] !== 0xaa) continue
    const column = b.readUInt16BE(o + 4)
    const first = b.readUInt16BE(o + 6)
    if (column >= file.columns) continue
    for (let i = 0; i + first < file.rows; i++) {
      // a sign and a magnitude, not two's complement
      const v = b.readUInt16BE(o + 8 + i * 2)
      data[column * file.rows + first + i] = v & 0x8000 ? -(v & 0x7fff) : v
    }
  }
  return { file, data }
}

export function sampleDted(g: DtedGrid, lat: number, lng: number): number | null {
  const { west, south, dx, dy, columns, rows } = g.file
  const xf = Math.min((lng - west) / dx, columns - 1)
  const yf = Math.min((lat - south) / dy, rows - 1)
  const x = Math.min(Math.trunc(xf), columns - 2)
  const y = Math.min(Math.trunc(yf), rows - 2)
  const at = (col: number, row: number) => g.data[col * rows + row]!
  return bilinear(at(x, y), at(x + 1, y), at(x, y + 1), at(x + 1, y + 1), xf - x, yf - y, (v) => v === VOID)
}
