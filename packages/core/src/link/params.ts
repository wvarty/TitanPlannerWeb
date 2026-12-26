/** Parameters: the list by MAVFTP or message, one at a time, and writing. TP MAVLinkInterface.cs. */
import { MavFtp, type FtpPort } from '../ftp/index.ts'
import { MAV_CMD, MAV_PROTOCOL_CAPABILITY } from '../mavlink/generated/enums.ts'
import { paramFromWire, paramToWire, type Param } from '../params/param.ts'
import { unpackParams } from '../params/parampck.ts'
import { CancelledError, LinkError, TimeoutError, type Link, type OnProgress } from './link.ts'
import type { Vehicle } from './vehicle.ts'

const to = (v: Vehicle) => ({ target_system: v.sysid, target_component: v.compid })

/** MAVFTP over a link. */
export const ftpPort = (link: Link, v: Vehicle): FtpPort => ({
  send: (payload) => void link.send('FILE_TRANSFER_PROTOCOL', { ...to(v), target_network: 0, payload: payload as unknown as number[] }, v),
  onPayload: (cb) => link.subscribe('FILE_TRANSFER_PROTOCOL', v, (_, f) => {
    // the message's first three bytes are the target; the rest is the payload
    const full = new Uint8Array(251)
    full.set(f.payload.subarray(3, 254))
    cb(full)
  }),
})

/** TP getParamListMavftpAsync: the banner, then the packed file, then the messages if that didn't work. */
export async function loadParams(link: Link, v: Vehicle, signal?: AbortSignal, onProgress?: OnProgress, onLoaded?: (by: 'mavftp' | 'messages') => void): Promise<Param[]> {
  const off = readBanner(link, v)
  try {
    link.command(v, MAV_CMD.DO_SEND_BANNER)
    if (v.hasCapability(MAV_PROTOCOL_CAPABILITY.FTP) && link.config.useMavFtpParams) {
      onProgress?.({ percent: -1, text: 'Checking for Param MAVFTP' })
      try {
        const ftp = new MavFtp(ftpPort(link, v))
        const file = await ftp.getFile('@PARAM/param.pck?withdefaults=1', {
          signal, burst: true, readSize: 110, onProgress: (text: string, percent: number) => onProgress?.({ percent, text: `Getting Param MAVFTP: ${text}` }),
        })
        const list = file && unpackParams(file)
        if (list?.length) {
          v.params.replaceAll(list, list.length)
          for (const p of list) v.paramTypes.set(p.name, p.type)
          onLoaded?.('mavftp')
          return list
        }
      } catch (e) {
        if (signal?.aborted) throw new CancelledError()
        if (e instanceof LinkError) throw e
        onProgress?.({ percent: -1, text: 'MAVFTP did not work, asking for the list' })
      }
      if (signal?.aborted) throw new CancelledError()
    }
    const list = await loadParamList(link, v, signal, onProgress)
    onLoaded?.('messages')
    return list
  } finally {
    off()
  }
}

/** The lines of the banner that name the firmware, board and frame. */
function readBanner(link: Link, v: Vehicle): () => void {
  return link.subscribe('STATUSTEXT', v, ({ text }) => {
    const s = text.toLowerCase()
    if (s.includes('copter') || s.includes('rover') || s.includes('plane')) {
      v.versionString = text
      v.updateFirmware()
    } else if (s.includes('nuttx') || s.includes('chibios')) v.softwareVersions = text
    else if (s.includes('px4v2') || (/\s[0-9A-F]+\s[0-9A-F]+\s[0-9A-F]+/.test(text) && !text.includes('IOMCU'))) v.serialString = text
    else if (s.includes('frame')) v.frameString = text
  })
}

/** TP getParamListAsync: ask for the list, then fetch what is missing ten at a time. */
function loadParamList(link: Link, v: Vehicle, signal?: AbortSignal, onProgress?: OnProgress): Promise<Param[]> {
  return link.exclusive(`${v.key}:paramlist`, () => new Promise<Param[]>((resolve, reject) => {
    if (!link.isOpen || link.playback) return reject(new LinkError('Not connected'))
    const got = new Map<number, true>()
    const list = new Map<string, Param>()
    let total = 1
    let retry = 0
    let oneByOne = false
    let missing = false
    let since = link.clock()
    let lastAsk = -Infinity
    let next = 0
    let seen = 0
    const overall = link.clock() + 5 * 60_000
    const ask = () => link.send('PARAM_REQUEST_LIST', to(v), v)
    const finish = (f: () => void) => {
      clearInterval(timer)
      off()
      offClosed()
      signal?.removeEventListener('abort', cancel)
      f()
    }
    const cancel = () => finish(() => reject(new CancelledError()))
    const keep = () => {
      v.params.replaceAll(list.values(), total)
      return [...list.values()]
    }
    const off = link.subscribe('PARAM_VALUE', v, (d) => {
      if (!oneByOne) since = link.clock()
      total = d.param_count
      if (total === 0 || got.has(d.param_index)) return
      seen++
      list.set(d.param_id, { name: d.param_id, value: paramFromWire(d.param_value, d.param_type, v.byteParams), type: d.param_type })
      v.paramTypes.set(d.param_id, d.param_type)
      if (d.param_index !== 0xffff) got.set(d.param_index, true)
      onProgress?.({ percent: Math.floor((got.size * 100) / total), text: `Got param ${d.param_id} (${got.size} of ${total})` })
      if (d.param_index === total - 1) missing ||= got.size < total
      if (got.size >= total) finish(() => resolve(keep()))
    })
    const offClosed = link.onClosed(() => finish(() => reject(new LinkError('The link closed'))))
    const timer = setInterval(() => {
      const now = link.clock()
      if (now > overall)
        return finish(() => {
          if (list.size) keep()
          reject(new TimeoutError(`Timeout getting parameters: ${got.size} of ${total}`))
        })
      if (!missing && now - since < 4000) return
      if (!oneByOne && retry < 2 && (total <= 1 || got.size < Math.floor(total / 4) * 3)) {
        if (total > 1) retry++
        ask()
        since = now
        missing = false
        return
      }
      oneByOne = true
      if (now - lastAsk < 1000) return
      const before = seen
      seen = 0
      if (before > 10) return // they are still coming
      let queued = 0
      let found = false
      for (let i = total > 1 ? next % (total - 1) : 0; i < total && queued < 10; i++) {
        if (got.has(i)) continue
        found = true
        queued++
        next = i + 1
        link.send('PARAM_REQUEST_READ', { ...to(v), param_index: i, param_id: '' }, v)
      }
      if (!found) next = 0
      lastAsk = now
    }, 50)
    if (signal?.aborted) return cancel()
    signal?.addEventListener('abort', cancel, { once: true })
    ask()
  }))
}

/** TP GetParamAsync */
export function readParam(link: Link, v: Vehicle, name: string, signal?: AbortSignal): Promise<Param> {
  return link.exclusive(`${v.key}:param:${name}`, () => link.request<Param>({
    what: `parameter ${name}`, timeout: 700, retries: 3, signal,
    send: () => link.send('PARAM_REQUEST_READ', { ...to(v), param_index: -1, param_id: name }, v),
    expect: (done) => [link.subscribe('PARAM_VALUE', v, (d) => {
      if (d.param_id === name) done(v.params.get(name)!)
    })],
  }))
}

/**
 * TP setParamAsync. Resolves with what the vehicle says the parameter is now, which may not be what was asked for.
 */
export async function writeParam(link: Link, v: Vehicle, name: string, value: number, force = false, signal?: AbortSignal): Promise<Param> {
  const have = v.params.get(name)
  if (!have) throw new LinkError(`The vehicle has no parameter ${name}`)
  if (link.readOnly) throw new LinkError('This link is read only')
  if (!Number.isFinite(value)) throw new LinkError(`${name}: not a number`)
  if (Math.fround(have.value) === Math.fround(value) && !force) return have
  const type = v.paramTypes.get(name) ?? have.type
  const p = await link.exclusive(`${v.key}:param:${name}`, () => link.request<Param>({
    what: `setting ${name}`, timeout: 700, retries: 3, giveUp: 10_000, signal,
    send: () => link.send('PARAM_SET', { ...to(v), param_id: name, param_type: type, param_value: paramToWire(value, type, v.byteParams) }, v),
    expect: (done) => [link.subscribe('PARAM_VALUE', v, (d) => {
      if (d.param_id === name) done(v.params.get(name)!)
    })],
  }))
  link.noteParamSet(v)
  return p
}
