/** Intel HEX, as the firmware of SiK radios comes. TP Radio/IHex.cs. */

export interface HexImage {
  /** by address, with what follows on in one piece */
  blocks: { address: number; data: Uint8Array }[]
  /** it has addresses over 64 KB, which needs a radio with banks */
  banked: boolean
}

export function parseIntelHex(text: string): HexImage {
  const bytes = new Map<number, Uint8Array>()
  let upper = 0
  let banked = false
  let ended = false
  for (const [i, raw] of text.split(/\r\n|\n|\r/).entries()) {
    const line = raw.trim()
    if (line === '') continue
    const bad = (why: string): never => {
      throw new Error(`This isn't a good firmware file: line ${i + 1} ${why}.`)
    }
    if (ended) bad('comes after its end')
    if (!/^:(?:[0-9a-f]{2}){5,}$/i.test(line)) bad("isn't Intel HEX")
    const b = Uint8Array.from(line.slice(1).match(/../g)!, (h) => parseInt(h, 16))
    const length = b[0]!
    if (b.length !== length + 5) bad('is cut off')
    if ((b.reduce((sum, x) => sum + x, 0) & 0xff) !== 0) bad('has a wrong checksum')
    const address = (b[1]! << 8) | b[2]!
    const data = b.subarray(4, 4 + length)
    const type = b[3]
    if (type === 0) {
      if (length > 0) bytes.set(upper * 0x10000 + address, data)
    } else if (type === 1) ended = true
    else if (type === 4) {
      if (length !== 2) bad('has a wrong address')
      banked = true
      upper = (data[0]! << 8) | data[1]!
    }
  }
  if (bytes.size === 0) throw new Error("This isn't a good firmware file: it has nothing in it.")
  if (!ended) throw new Error("This isn't a good firmware file: its end is missing.")

  const blocks: HexImage['blocks'] = []
  let parts: Uint8Array[] = []
  let start = 0
  let next = -1
  const finish = () => {
    if (parts.length === 0) return
    const data = new Uint8Array(next - start)
    let at = 0
    for (const p of parts) {
      data.set(p, at)
      at += p.length
    }
    blocks.push({ address: start, data })
  }
  for (const [address, data] of [...bytes].sort(([a], [b]) => a - b)) {
    if (address < next) throw new Error("This isn't a good firmware file: it has two things at one address.")
    if (address !== next) {
      finish()
      parts = []
      start = address
    }
    parts.push(data)
    next = address + data.length
  }
  finish()
  return { blocks, banked }
}
