/** Files of secure boot, and firmware with parameters in it. TP ConfigSecureAP.cs, apj_tool.cs. */
import { parseApj, writeDefaults } from '@tgcs/core/firmware/apj.ts'
import { toBase64 } from '@tgcs/core/firmware/bytes.ts'
import { keyPair, pemFile, privateKeyFile, publicKeyFile, readKey, signApj, signBootloader } from '@tgcs/core/firmware/signing.ts'
import { randomBytes } from 'node:crypto'
import { open, readFile, writeFile } from 'node:fs/promises'
import { basename, join, parse } from 'node:path'
import { unzipSync } from 'fflate'

/** A key that is there is never written over: without it, no firmware can be signed for the boards that have it. */
async function writeNew(path: string, text: string, mode: number): Promise<void> {
  const f = await open(path, 'wx', mode).catch((e: NodeJS.ErrnoException) => {
    throw e.code === 'EEXIST' ? new Error(`${path} is there already. Give the new key another name.`) : e
  })
  try {
    await f.writeFile(text)
  } finally {
    await f.close()
  }
}
export async function createKey(path: string): Promise<{ key: string; publicKey: string; files: string[] }> {
  const { dir, name, ext, base } = parse(path)
  const stem = join(dir, ext.toLowerCase() === '.pem' ? name : base)
  const key = keyPair(Uint8Array.from(randomBytes(32)))
  const files = [`${stem}.pem`, `${stem}_private_key.dat`, `${stem}_public_key.dat`]
  await writeNew(files[0]!, pemFile(key), 0o600)
  await writeNew(files[1]!, privateKeyFile(key), 0o600)
  await writeNew(files[2]!, publicKeyFile(key), 0o644)
  return { key: files[0]!, publicKey: toBase64(key.public), files }
}
const load = async (path: string) => readKey(await readFile(path, 'utf8'))
export async function openKey(path: string): Promise<{ key: string; publicKey: string }> {
  return { key: path, publicKey: toBase64((await load(path)).public) }
}

const besides = (file: string, ending: string) => {
  const { dir, name, ext } = parse(file)
  return join(dir, `${name}${ending}${ext}`)
}
export async function signBootloaderFile(key: string, file: string): Promise<{ file: string }> {
  const out = besides(file, '-signed')
  await writeFile(out, signBootloader(new Uint8Array(await readFile(file)), await load(key)))
  return { file: out }
}
export async function signFirmwareFile(key: string, file: string): Promise<{ file: string }> {
  const out = besides(file, '-signed')
  await writeFile(out, signApj(await readFile(file, 'utf8'), await load(key)))
  return { file: out }
}
export async function setDefaults(firmware: string, params: string): Promise<{ file: string; unsigned: boolean }> {
  const json = await readFile(firmware, 'utf8')
  const text = writeDefaults(json, await readFile(params, 'utf8'))
  const { dir, name } = parse(firmware)
  const file = join(dir, `${name}new.apj`)
  await writeFile(file, text)
  return { file, unsigned: parseApj(json).signed }
}

/** What a CAN node is sent: an .apj's and a .zip's are unpacked first. */
export async function canImage(path: string): Promise<Uint8Array> {
  const data = new Uint8Array(await readFile(path))
  if (/\.apj$/i.test(path)) return parseApj(new TextDecoder().decode(data)).image
  if (!/\.zip$/i.test(path)) return data
  const bins = Object.entries(unzipSync(data, { filter: (f) => /\.bin$/i.test(f.name) && f.originalSize < 16 << 20 }))
  if (bins.length !== 1) throw new Error(`${basename(path)} has ${bins.length === 0 ? 'no' : 'more than one'} firmware in it.`)
  return bins[0]![1]
}
