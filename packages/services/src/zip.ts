/**
 * Zip files read and written entry by entry. Map packs run to gigabytes and past 65,535 entries, which .NET writes as
 * ZIP64; fflate holds whole archives in memory and does not write ZIP64. Format: PKWARE APPNOTE.TXT 6.3.
 */
import { open, rename, rm, type FileHandle } from 'node:fs/promises'
import { crc32, deflateRawSync, inflateRaw } from 'node:zlib'
import { promisify } from 'node:util'

const inflate = promisify(inflateRaw)
const LOCAL = 0x04034b50
const CENTRAL = 0x02014b50
const END = 0x06054b50
const END64 = 0x06064b50
const LOCATOR64 = 0x07064b50
const UTF8 = 0x0800
const M32 = 0xffffffff

export interface ZipEntry { name: string; size: number; packed: number; method: number; crc: number; offset: number; encrypted: boolean }

export class ZipReader {
  readonly entries: ZipEntry[]
  readonly #file: FileHandle
  private constructor(file: FileHandle, entries: ZipEntry[]) {
    this.#file = file
    this.entries = entries
  }

  static async open(path: string): Promise<ZipReader> {
    const file = await open(path, 'r')
    try {
      return new ZipReader(file, await directory(file))
    } catch (e) {
      await file.close()
      throw e
    }
  }

  /** An entry's contents. One that unpacks to more than `limit` bytes is refused. */
  async read(e: ZipEntry, limit = 64 * 1024 * 1024): Promise<Buffer> {
    if (e.encrypted) throw new Error(`${e.name} is encrypted`)
    if (e.size > limit || e.packed > limit) throw new Error(`${e.name} is too large`)
    const head = await readAt(this.#file, e.offset, 30)
    if (head.readUInt32LE(0) !== LOCAL) throw new Error('Damaged zip file')
    const raw = await readAt(this.#file, e.offset + 30 + head.readUInt16LE(26) + head.readUInt16LE(28), e.packed)
    let data: Buffer
    if (e.method === 0) data = raw
    else if (e.method === 8) data = await inflate(raw, { maxOutputLength: Math.max(1, e.size) })
    else throw new Error(`${e.name}: compression method ${e.method} is not supported`)
    if (data.length !== e.size || crc32(data) !== e.crc) throw new Error(`${e.name} is damaged`)
    return data
  }
  close(): Promise<void> {
    return this.#file.close()
  }
}

async function readAt(file: FileHandle, position: number, length: number): Promise<Buffer> {
  const b = Buffer.allocUnsafe(length)
  let at = 0
  while (at < length) {
    const { bytesRead } = await file.read(b, at, length - at, position + at)
    if (!bytesRead) throw new Error('Damaged zip file')
    at += bytesRead
  }
  return b
}
const u64 = (b: Buffer, o: number): number => Number(b.readBigUInt64LE(o))

async function directory(file: FileHandle): Promise<ZipEntry[]> {
  const { size } = await file.stat()
  const tail = await readAt(file, Math.max(0, size - 65_557), Math.min(size, 65_557))
  let end = tail.length - 22
  while (end >= 0 && tail.readUInt32LE(end) !== END) end--
  if (end < 0) throw new Error('Not a zip file')
  let count = tail.readUInt16LE(end + 10)
  let length = tail.readUInt32LE(end + 12)
  let offset = tail.readUInt32LE(end + 16)
  if ((count === 0xffff || length === M32 || offset === M32) && end >= 20 && tail.readUInt32LE(end - 20) === LOCATOR64) {
    const e = await readAt(file, u64(tail, end - 12), 56)
    if (e.readUInt32LE(0) !== END64) throw new Error('Damaged zip file')
    count = u64(e, 32)
    length = u64(e, 40)
    offset = u64(e, 48)
  }
  if (offset + length > size) throw new Error('Damaged zip file')
  const b = await readAt(file, offset, length)
  const entries: ZipEntry[] = []
  for (let o = 0, i = 0; i < count; i++) {
    if (o + 46 > b.length || b.readUInt32LE(o) !== CENTRAL) throw new Error('Damaged zip file')
    const nameLength = b.readUInt16LE(o + 28)
    const extra = o + 46 + nameLength
    const extraEnd = extra + b.readUInt16LE(o + 30)
    if (extraEnd > b.length) throw new Error('Damaged zip file')
    const e: ZipEntry = {
      name: b.toString('utf8', o + 46, extra), encrypted: (b.readUInt16LE(o + 8) & 1) !== 0, method: b.readUInt16LE(o + 10),
      crc: b.readUInt32LE(o + 16), packed: b.readUInt32LE(o + 20), size: b.readUInt32LE(o + 24), offset: b.readUInt32LE(o + 42),
    }
    for (let x = extra; x + 4 <= extraEnd;) {
      const len = b.readUInt16LE(x + 2)
      if (b.readUInt16LE(x) === 1) {
        let at = x + 4
        const wide = (v: number) => {
          if (v !== M32 || at + 8 > x + 4 + len) return v
          at += 8
          return u64(b, at - 8)
        }
        e.size = wide(e.size)
        e.packed = wide(e.packed)
        e.offset = wide(e.offset)
      }
      x += 4 + len
    }
    entries.push(e)
    o = extraEnd + b.readUInt16LE(o + 32)
  }
  return entries
}

/** Writes `${path}.tmp` and puts it in place when it is finished. */
export class ZipWriter {
  readonly #path: string
  readonly #file: FileHandle
  readonly #central: Buffer[] = []
  #at = 0
  private constructor(path: string, file: FileHandle) {
    this.#path = path
    this.#file = file
  }
  static async create(path: string): Promise<ZipWriter> {
    return new ZipWriter(path, await open(`${path}.tmp`, 'w'))
  }

  async #write(b: Uint8Array): Promise<void> {
    for (let at = 0; at < b.length;) at += (await this.#file.write(b, at)).bytesWritten
    this.#at += b.length
  }

  async add(name: string, data: Uint8Array, deflate = false, when = new Date()): Promise<void> {
    const raw = deflate ? deflateRawSync(data) : data
    const n = Buffer.from(name)
    const common = Buffer.alloc(26)
    common.writeUInt16LE(20, 0)
    common.writeUInt16LE(UTF8, 2)
    common.writeUInt16LE(deflate ? 8 : 0, 4)
    common.writeUInt16LE((when.getHours() << 11) | (when.getMinutes() << 5) | (when.getSeconds() >> 1), 6)
    common.writeUInt16LE((Math.max(0, when.getFullYear() - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate(), 8)
    common.writeUInt32LE(crc32(data), 10)
    common.writeUInt32LE(raw.length, 14)
    common.writeUInt32LE(data.length, 18)
    common.writeUInt16LE(n.length, 22)
    const wide = this.#at >= M32
    const c = Buffer.alloc(46 + n.length + (wide ? 12 : 0))
    c.writeUInt32LE(CENTRAL, 0)
    c.writeUInt16LE(wide ? 45 : 20, 4)
    common.copy(c, 6)
    c.writeUInt32LE(wide ? M32 : this.#at, 42)
    n.copy(c, 46)
    if (wide) {
      c.writeUInt16LE(12, 30)
      c.writeUInt16LE(1, 46 + n.length)
      c.writeUInt16LE(8, 48 + n.length)
      c.writeBigUInt64LE(BigInt(this.#at), 50 + n.length)
    }
    this.#central.push(c)
    const head = Buffer.alloc(4)
    head.writeUInt32LE(LOCAL)
    await this.#write(Buffer.concat([head, common, n, raw]))
  }

  /** The finished file's size. */
  async finish(): Promise<number> {
    const start = this.#at
    const count = this.#central.length
    await this.#write(Buffer.concat(this.#central))
    const length = this.#at - start
    if (count >= 0xffff || start >= M32 || length >= M32) {
      const b = Buffer.alloc(76)
      b.writeUInt32LE(END64, 0)
      b.writeBigUInt64LE(44n, 4)
      b.writeUInt16LE(45, 12)
      b.writeUInt16LE(45, 14)
      b.writeBigUInt64LE(BigInt(count), 24)
      b.writeBigUInt64LE(BigInt(count), 32)
      b.writeBigUInt64LE(BigInt(length), 40)
      b.writeBigUInt64LE(BigInt(start), 48)
      b.writeUInt32LE(LOCATOR64, 56)
      b.writeBigUInt64LE(BigInt(this.#at), 64)
      b.writeUInt32LE(1, 72)
      await this.#write(b)
    }
    const e = Buffer.alloc(22)
    e.writeUInt32LE(END, 0)
    e.writeUInt16LE(Math.min(count, 0xffff), 8)
    e.writeUInt16LE(Math.min(count, 0xffff), 10)
    e.writeUInt32LE(Math.min(length, M32), 12)
    e.writeUInt32LE(Math.min(start, M32), 16)
    await this.#write(e)
    await this.#file.close()
    await rename(`${this.#path}.tmp`, this.#path)
    return this.#at
  }
  async abandon(): Promise<void> {
    await this.#file.close().catch(() => undefined)
    await rm(`${this.#path}.tmp`, { force: true })
  }
}
