/**
 * A MATLAB level 5 MAT-file, as ExtLibs/csmatio writes for TP's MatLab.cs. The format is MathWorks' "MAT-File Format",
 * https://www.mathworks.com/help/pdf_doc/matlab/matfile_format.pdf: each piece is a type, a size and data filled up to 8 bytes.
 */
import type { Sink } from './export.ts'

const UINT16 = 4, INT32 = 5, INT8 = 1, UINT32 = 6, DOUBLE = 9, MATRIX = 14
const CELL = 1, CHAR = 4, NUMBERS = 6
const MOST = 0x7fff_ffff
/** A matrix past MATLAB's 2 GB goes on in another, "IMU_0_2". */
const PART = 1.9e9

const padded = (n: number): number => (n + 7) & ~7
export class MatWriter {
  readonly #out: Sink
  readonly #names = new Set<string>()
  constructor(out: Sink, text: string) {
    this.#out = out
    const head = new Uint8Array(128).fill(0x20, 0, 124)
    head.set(new TextEncoder().encode(`MATLAB 5.0 MAT-file, ${text}`).subarray(0, 116))
    head.fill(0, 116, 124)
    head.set([0x00, 0x01, 0x49, 0x4d], 124)
    out.write(head)
  }
  /** A name MATLAB takes and the file doesn't have yet. */
  #name(name: string): string {
    let s = name.replace(/\W/g, '_')
    if (!/^[A-Za-z]/.test(s)) s = `x${s}`
    s = s.slice(0, 63)
    for (let n = 2; this.#names.has(s); n++) s = `${s.slice(0, 59)}_${n}`
    this.#names.add(s)
    return s
  }
  #head(kind: number, name: string, rows: number, cols: number): number {
    const text = new TextEncoder().encode(name)
    const b = new Uint8Array(48 + padded(text.length))
    const v = new DataView(b.buffer)
    for (const [i, x] of [MATRIX, 0, UINT32, 8, kind, 0, INT32, 8, rows, cols, INT8, text.length].entries()) v.setUint32(4 * i, x, true)
    b.set(text, 48)
    const at = this.#out.position
    this.#out.write(b)
    return at
  }
  #end(at: number): void {
    const size = this.#out.position - at - 8
    if (size > MOST) throw new Error('The log has more of one message than a MAT-file takes')
    const b = new Uint8Array(4)
    new DataView(b.buffer).setUint32(0, size, true)
    this.#out.patch(at + 4, b)
  }
  #data(type: number, bytes: Uint8Array): void {
    const tag = new Uint8Array(8), v = new DataView(tag.buffer)
    v.setUint32(0, type, true)
    v.setUint32(4, bytes.length, true)
    this.#out.write(tag)
    this.#out.write(bytes)
    if (bytes.length % 8) this.#out.write(new Uint8Array(8 - (bytes.length % 8)))
  }
  #numbers(name: string, rows: number, columns: readonly Float64Array[]): void {
    const at = this.#head(NUMBERS, name, rows, columns.length)
    const size = 8 * rows * columns.length
    if (size > MOST) throw new Error('The log has more of one message than a MAT-file takes')
    const tag = new Uint8Array(8), v = new DataView(tag.buffer)
    v.setUint32(0, DOUBLE, true)
    v.setUint32(4, size, true)
    this.#out.write(tag)
    for (const c of columns) this.#out.write(new Uint8Array(c.buffer, c.byteOffset, 8 * rows))
    this.#end(at)
  }
  #text(s: string): void {
    const at = this.#head(CHAR, '', s.length > 0 ? 1 : 0, s.length)
    this.#data(UINT16, new Uint8Array(Uint16Array.from(s, (c) => c.charCodeAt(0)).buffer))
    this.#end(at)
  }
  numbers(name: string, rows: number, columns: readonly Float64Array[]): void {
    const most = Math.floor(PART / (8 * columns.length))
    for (let at = 0; at === 0 || at < rows; at += most) {
      const n = Math.min(most, rows - at)
      this.#numbers(this.#name(name), n, columns.map((c) => c.subarray(at, at + n)))
    }
  }
  /** A cell array of which each cell is put, with time for other work between them. `size` is of one, at most. */
  *row(name: string, count: number, size: number, cells: Iterator<() => void>): Generator<number, void> {
    const most = Math.floor(PART / size)
    for (let from = 0; from < count; from += most) {
      const n = Math.min(most, count - from)
      const at = this.#head(CELL, this.#name(name), 1, n)
      for (let i = 0; i < n; i++) {
        if (i % 1000 === 999) yield (from + i) / count
        cells.next().value?.()
      }
      this.#end(at)
    }
  }
  /** A cell array, whose cells `fill` puts one by one, down the first column, then the next. */
  cells(name: string, rows: number, cols: number, fill: () => void): void {
    this.#cells(this.#name(name), rows, cols, fill)
  }
  #cells(name: string, rows: number, cols: number, fill: () => void): void {
    const at = this.#head(CELL, name, rows, cols)
    fill()
    this.#end(at)
  }
  cell(value: string | number | readonly (string | number | ArrayLike<number>)[]): void {
    if (typeof value === 'string') this.#text(value)
    else if (typeof value === 'number') this.#numbers('', 1, [Float64Array.of(value)])
    else {
      this.#cells('', value.length, 1, () => {
        for (const v of value) this.cell(typeof v === 'string' || typeof v === 'number' ? v : [...Array.from(v)])
      })
    }
  }
}
