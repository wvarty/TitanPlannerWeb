/** A node's new firmware, which it reads from here itself. TP DroneCAN.cs Update. */
import { bytesOf, textOf } from './dsdl.ts'
import { serveFile } from './files.ts'
import { BEGIN_FIRMWARE_UPDATE, GET_NODE_INFO, MODE, type GetNodeInfoResponse } from './messages.ts'
import { nodeInfo, type DroneCan } from './node.ts'

/**
 * What a firmware says of itself after one of these. The last is a signed one's, which TP doesn't know.
 * ArduPilot libraries/AP_CheckFirmware/AP_CheckFirmware.h
 */
const DESCRIPTORS = [
  [0xd7, 0xe4, 0xf7, 0xba, 0xd0, 0x0f, 0x9b, 0xee],
  [0x40, 0xa2, 0xe4, 0xf1, 0x64, 0x68, 0x91, 0x06],
  [0x41, 0xa3, 0xe5, 0xf2, 0x65, 0x69, 0x92, 0x07],
]
export interface FirmwareDescriptor {
  crc: bigint
  /** ArduPilot's number of the board it is for, which its nodes give as their hardware version */
  boardId: number | undefined
}
export function firmwareDescriptor(image: Uint8Array): FirmwareDescriptor | undefined {
  for (const [kind, signature] of DESCRIPTORS.entries()) {
    for (let at = image.indexOf(signature[0]!); at >= 0 && at + 28 <= image.length; at = image.indexOf(signature[0]!, at + 1)) {
      if (!signature.every((b, i) => image[at + i] === b)) continue
      const view = new DataView(image.buffer, image.byteOffset + at)
      // after the checksum: size, git hash, version major and minor, and the board
      const board = kind === 0 ? 0 : view.getUint16(26, true)
      return { crc: view.getBigUint64(8, true), boardId: board === 0 || board === 0xffff ? undefined : board }
    }
  }
  return undefined
}

const FILE = 'fw.bin'
/** PX4's and older bootloaders ask for it without its last letter. */
const PATHS = [FILE, 'fw.bi']

export type UpdateResult = 'sent' | 'same' | 'no answer'
/**
 * Offers it until the node reads it, and is over when the node has read it all. 'same': the node has it already. 'no answer': for a
 * minute the node neither read nor was starting to.
 */
export function updateFirmware(can: DroneCan, node: number, image: Uint8Array, o: {
  signal?: AbortSignal | undefined
  /** share of it that was read, 0 to 1 */
  onProgress?: (part: number) => void
  patience?: number
}): Promise<UpdateResult> {
  const crc = firmwareDescriptor(image)?.crc
  const patience = o.patience ?? 60_000
  return new Promise((resolve, reject) => {
    let last = can.now()
    let uptime: number | undefined
    let reading = false
    const offs: (() => void)[] = []
    const finish = (f: () => void) => {
      clearInterval(timer)
      for (const off of offs) off()
      o.signal?.removeEventListener('abort', canceled)
      f()
    }
    const canceled = () => finish(() => reject(new Error('Canceled')))
    const updating = () => {
      const now = can.nodes.get(node)
      return now !== undefined && now.status.mode === MODE.SOFTWARE_UPDATE && can.now() - now.seen < 5000
    }
    const tick = () => {
      if (updating()) {
        const at = can.nodes.get(node)!.status.uptime_sec
        if (at !== uptime) last = can.now()
        uptime = at
      } else if (!reading) can.askInfo(node)
      if (can.now() - last > patience) finish(() => resolve('no answer'))
    }
    const timer = setInterval(tick, 1000)
    const server = serveFile(can, node, PATHS, image, (upTo, all) => {
      reading = true
      last = can.now()
      o.onProgress?.(upTo / image.length)
      if (!all) return
      finish(() => resolve('sent'))
    })
    offs.push(
      // the last piece may get lost, and be asked for again
      () => void setTimeout(server, 5000),
      can.onMessage((m) => {
        if (m.kind !== 'response' || m.source !== node || m.dest !== can.id) return
        if (m.type === BEGIN_FIRMWARE_UPDATE) {
          const { error, optional_error_message: text } = m.data as { error: number; optional_error_message: Uint8Array }
          // 0 is taken, 2 is taken before
          if (error !== 0 && error !== 2) {
            const why = textOf(text) || (error === 1 ? 'it can’t update in the mode it is in' : `error ${error}`)
            finish(() => reject(new Error(`Node ${node} refused the firmware: ${why}`)))
          }
        } else if (m.type === GET_NODE_INFO && !reading) {
          const r = m.data as GetNodeInfoResponse
          if (crc !== undefined && nodeInfo(r).imageCrc === crc) return finish(() => resolve('same'))
          if (r.status.mode === MODE.SOFTWARE_UPDATE) return
          can.call(node, BEGIN_FIRMWARE_UPDATE, { source_node_id: can.id, image_file_remote_path: { path: bytesOf(FILE) } }, { what: 'update', tries: 1, signal: o.signal })
            // it may go to its bootloader without a word, and it is asked again with the next second's GetNodeInfo
            .catch(() => {})
        }
      }),
    )
    o.signal?.addEventListener('abort', canceled, { once: true })
    if (o.signal?.aborted) canceled()
    else tick()
  })
}
