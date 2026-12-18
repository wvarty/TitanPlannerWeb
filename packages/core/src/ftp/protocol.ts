/** The FILE_TRANSFER_PROTOCOL payload. TP MAVFtp.cs FTPPayloadHeader, FTPOpcode and FTPErrorCode. */
import { ERRNO } from './errno.ts'

export const FtpOp = {
  None: 0, TerminateSession: 1, ResetSessions: 2, ListDirectory: 3, OpenFileRO: 4, ReadFile: 5, CreateFile: 6, WriteFile: 7,
  RemoveFile: 8, CreateDirectory: 9, RemoveDirectory: 10, OpenFileWO: 11, TruncateFile: 12, Rename: 13, CalcFileCRC32: 14,
  BurstReadFile: 15, ListDirectoryWithTime: 16, Ack: 128, Nak: 129,
} as const

export const FtpErr = {
  None: 0, Fail: 1, FailErrno: 2, InvalidDataSize: 3, InvalidSession: 4, NoSessionsAvailable: 5, EOF: 6, UnknownCommand: 7,
  FileExists: 8, FileProtected: 9, FileNotFound: 10,
} as const

export const FTP_PAYLOAD = 251
const HEADER = 12
export const FTP_DATA = FTP_PAYLOAD - HEADER

export interface FtpPacket {
  /** goes up by one from request to answer, and for each packet of a burst */
  seq: number
  session: number
  op: number
  /** bytes of `data` in use; in a read, how many are wanted */
  size: number
  /** in an answer, the request's op */
  reqOp: number
  burstComplete: boolean
  offset: number
  /** FTP_DATA bytes when decoded */
  data: Uint8Array
}

export function encodeFtp(p: Partial<FtpPacket> & { seq: number; op: number }): Uint8Array {
  const out = new Uint8Array(FTP_PAYLOAD)
  const v = new DataView(out.buffer)
  v.setUint16(0, p.seq, true)
  out[2] = p.session ?? 0
  out[3] = p.op
  out[4] = p.size ?? p.data?.length ?? 0
  out[5] = p.reqOp ?? 0
  out[6] = p.burstComplete ? 1 : 0
  v.setUint32(8, p.offset ?? 0, true)
  if (p.data) out.set(p.data, HEADER)
  return out
}

/** A payload shorter than 251 bytes had its trailing zeros trimmed. */
export function decodeFtp(payload: Uint8Array): FtpPacket {
  const b = new Uint8Array(FTP_PAYLOAD)
  b.set(payload.subarray(0, FTP_PAYLOAD))
  const v = new DataView(b.buffer)
  return {
    seq: v.getUint16(0, true), session: b[2]!, op: b[3]!, size: Math.min(b[4]!, FTP_DATA), reqOp: b[5]!, burstComplete: b[6] === 1,
    offset: v.getUint32(8, true), data: b.subarray(HEADER),
  }
}

const CODE_TEXT: Readonly<Record<number, string>> = {
  [FtpErr.Fail]: 'the vehicle reported a failure',
  [FtpErr.FailErrno]: 'the vehicle reported a failure',
  [FtpErr.InvalidDataSize]: 'the vehicle says the request has the wrong size',
  [FtpErr.InvalidSession]: 'the vehicle says the file is not open',
  [FtpErr.NoSessionsAvailable]: 'the vehicle has no free MAVFTP sessions',
  [FtpErr.EOF]: 'the end of the file was passed',
  [FtpErr.UnknownCommand]: "the vehicle doesn't support this",
  [FtpErr.FileExists]: 'File exists',
  [FtpErr.FileProtected]: 'File is protected',
  [FtpErr.FileNotFound]: 'File Not Found',
}

/** Why a request failed. `code` is the vehicle's answer (FtpErr), undefined when it never answered. */
export class FtpError extends Error {
  override name = 'FtpError'
  readonly code: number | undefined
  readonly errno: number | undefined
  constructor(what: string, code?: number, errno?: number) {
    const named = errno === undefined ? undefined : ERRNO[errno]
    const why = code === undefined ? "the vehicle didn't answer"
      : named ? `${named[1]} (${named[0]})`
      : errno ? `error ${errno}`
      : (CODE_TEXT[code] ?? `error code ${code}`)
    super(`Couldn't ${what}: ${why}`)
    this.code = code
    this.errno = errno
  }
  get noAnswer(): boolean {
    return this.code === undefined
  }
}

/** The error a NAK carries: data[0] is the code, data[1] the errno. */
export const nakError = (what: string, r: FtpPacket): FtpError =>
  new FtpError(what, r.data[0]!, r.data[0] === FtpErr.FailErrno ? r.data[1] : undefined)

const CRC32_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c
})
/** The CRC the vehicle calculates: starts at `crc` (0) and is not inverted. TP MAVFtp.cs crc_crc32. */
export function ftpCrc32(crc: number, data: Uint8Array): number {
  for (let i = 0; i < data.length; i++) crc = CRC32_TABLE[(crc ^ data[i]!) & 0xff]! ^ (crc >>> 8)
  return crc >>> 0
}
