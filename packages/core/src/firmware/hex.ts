/** Intel HEX, as for a board's first flash over DFU: the bootloader and the firmware in one. */
export interface Segment { address: number; data: Uint8Array }

export function parseIntelHex(text: string): Segment[] {
  const parts: { address: number; data: number[] }[] = []
  let base = 0
  let ended = false
  for (const [i, raw] of text.split(/\r?\n/).entries()) {
    const line = raw.trim()
    if (line === '' || ended) continue
    const bytes = /^:(?:[0-9a-f]{2}){5,}$/i.test(line) ? line.slice(1).match(/../g)!.map((b) => parseInt(b, 16)) : []
    if (bytes.length === 0 || bytes.length !== bytes[0]! + 5 || bytes.reduce((a, b) => a + b, 0) % 256 !== 0) throw new Error(`Line ${i + 1} of the HEX file is damaged.`)
    const data = bytes.slice(4, -1)
    const word = ((data[0] ?? 0) << 8) | (data[1] ?? 0)
    switch (bytes[3]) {
      case 0: {
        const address = base + ((bytes[1]! << 8) | bytes[2]!)
        const last = parts.at(-1)
        if (last && last.address + last.data.length === address) last.data.push(...data)
        else parts.push({ address, data })
        break
      }
      case 1: ended = true; break
      case 2: base = word * 16; break
      case 4: base = word * 0x10000; break
      // where the program starts, which a board doesn't need to be told
      case 3: case 5: break
      default: throw new Error(`Line ${i + 1} of the HEX file is of a kind this program doesn't know.`)
    }
  }
  if (!ended) throw new Error('The HEX file is cut short.')
  if (parts.length === 0) throw new Error('The HEX file is empty.')
  return merge(parts.map((p) => ({ address: p.address, data: Uint8Array.from(p.data) })))
}

/** In order of address, joined where one ends at the next. */
export function merge(segments: Segment[]): Segment[] {
  const out: Segment[] = []
  for (const s of [...segments].sort((a, b) => a.address - b.address)) {
    const last = out.at(-1)
    const end = last && last.address + last.data.length
    if (end !== undefined && s.address < end) throw new Error('The file has two contents for the same address.')
    if (last && s.address === end) {
      const data = new Uint8Array(last.data.length + s.data.length)
      data.set(last.data)
      data.set(s.data, last.data.length)
      last.data = data
    } else out.push({ ...s })
  }
  return out
}
