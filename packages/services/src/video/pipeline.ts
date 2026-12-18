/** A typed GStreamer pipeline, run by an installed GStreamer, whose pictures come back over a local connection. TP ExtLibs/Utilities/GStreamer.cs runs it inside its own process. */
import { execFile, spawn } from 'node:child_process'
import { access, readdir } from 'node:fs/promises'
import { createServer, type AddressInfo } from 'node:net'
import { delimiter, dirname, join } from 'node:path'
import type { Emit } from './nal.ts'

const PROGRAM = process.platform === 'win32' ? 'gst-launch-1.0.exe' : 'gst-launch-1.0'
/** Where an installation may be: where the person said, the path, then TP's LookForGstreamer. */
async function places(dataDir: string): Promise<string[]> {
  const out = (process.env.PATH ?? '').split(delimiter).filter(Boolean)
  const under = async (dir: string): Promise<void> => {
    const found = await readdir(dir, { recursive: true }).catch(() => [])
    out.push(...found.filter((f) => f.endsWith(PROGRAM)).map((f) => dirname(join(dir, f))))
  }
  if (process.platform === 'win32') {
    for (const [k, v] of Object.entries(process.env)) if (/^GSTREAMER_1_0_ROOT/i.test(k) && v) out.push(join(v, 'bin'))
    await under(join(dataDir, 'gstreamer'))
    for (const drive of 'CDEFGHIJKLMNOPQRSTUVWXYZ') {
      const root = `${drive}:\\`
      if (await access(root).then(() => true, () => false)) for (const d of ['gstreamer', 'Program Files\\gstreamer', 'Program Files (x86)\\gstreamer']) await under(join(root, d))
    }
  } else if (process.platform === 'darwin') out.push('/Library/Frameworks/GStreamer.framework/Versions/1.0/bin', '/opt/homebrew/bin', '/usr/local/bin')
  else out.push('/usr/bin', '/usr/local/bin')
  return out
}
const version = (program: string): Promise<string | null> => new Promise((resolve) => {
  execFile(program, ['--version'], { timeout: 20_000, windowsHide: true }, (e, out) => { resolve(e ? null : /version ([\d.]+)/.exec(out)?.[1] ?? null) })
})
export async function findGStreamer(dataDir: string, program?: string): Promise<{ program: string; version: string } | null> {
  for (const path of program ? [program] : new Set((await places(dataDir)).map((d) => join(d, PROGRAM)))) {
    if (!await access(path).then(() => true, () => false)) continue
    const v = await version(path)
    if (v) return { program: path, version: v }
  }
  return null
}

/** TP's pipelines end in `appsink name=outsink` with BGRA pictures: ours send them to the port instead, in the half as large I420. */
export function forPort(text: string, port: number): string {
  const sink = /(?:video\/x-raw\s*,\s*format=\(?(?:string\))?BGRA\s*!\s*)?appsink\b(?:\s+[\w-]+=(?:"[^"]*"|[^\s!]+))*/
  if (!/appsink\b[^!]*\bname=outsink\b/.test(text)) throw new Error('The pipeline must end in "appsink name=outsink"')
  return text.replace(sink, `videoconvert ! video/x-raw,format=I420 ! y4menc ! tcpclientsink host=127.0.0.1 port=${port} sync=false`)
}
/** As a shell would split it, for gst-launch puts its arguments together again. */
export const words = (text: string): string[] => (text.match(/(?:"(?:\\.|[^"\\])*"|[^\s"])+/g) ?? []).map((w) => w.replace(/^"([^"]*)"$/, '$1'))

/** YUV4MPEG2 as y4menc writes it: a line about the stream, then FRAME and the planes. */
export class Y4m {
  #parts: Buffer[] = []
  #size = 0
  #width = 0
  #height = 0
  #emit: Emit
  constructor(emit: Emit) { this.#emit = emit }
  push(data: Buffer): void {
    this.#parts.push(data); this.#size += data.length
    const frame = this.#width ? 6 + this.#width * this.#height + 2 * ((this.#width + 1) >> 1) * ((this.#height + 1) >> 1) : 10
    if (this.#size < frame) return
    let b = this.#parts.length === 1 ? data : Buffer.concat(this.#parts)
    if (!this.#width) {
      const end = b.indexOf(10), head = b.toString('latin1', 0, end), size = /^YUV4MPEG2.* W(\d+) H(\d+)/.exec(head)
      if (end < 0) { this.#parts = [b]; return }
      if (!size) throw new Error("GStreamer's pictures can't be read")
      this.#width = Number(size[1]); this.#height = Number(size[2])
      b = b.subarray(end + 1)
    }
    const planes = this.#width * this.#height + 2 * ((this.#width + 1) >> 1) * ((this.#height + 1) >> 1)
    while (b.length >= planes + 6) {
      const end = b.indexOf(10)
      if (b.length < end + 1 + planes) break
      this.#emit({ t: 'i420', at: Date.now(), width: this.#width, height: this.#height, data: new Uint8Array(b.subarray(end + 1, end + 1 + planes)) })
      b = b.subarray(end + 1 + planes)
    }
    this.#parts = b.length ? [b] : []; this.#size = b.length
  }
}

export async function playPipeline(program: string, text: string, emit: Emit, signal: AbortSignal): Promise<void> {
  const server = createServer()
  await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve) })
  try {
    const args = words(forPort(text, (server.address() as AddressInfo).port))
    await new Promise<void>((resolve, reject) => {
      const child = spawn(program, ['-q', ...args], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] })
      let said = '', failure: Error | null = null, kill: NodeJS.Timeout | undefined
      const stop = (): void => { child.kill(); kill ??= setTimeout(() => child.kill('SIGKILL'), 2000) }
      signal.addEventListener('abort', stop, { once: true })
      if (signal.aborted) stop()
      child.stderr.setEncoding('utf8').on('data', (d: string) => { said = (said + d).slice(-8192) })
      server.on('connection', (s) => {
        const y4m = new Y4m(emit)
        s.on('data', (d) => { if (signal.aborted) return; try { y4m.push(d) } catch (e) { failure = e as Error; stop() } })
        s.on('error', () => {})
        child.once('close', () => { s.destroy() })
      })
      child.on('error', (e) => { failure = e })
      child.on('close', () => {
        clearTimeout(kill)
        signal.removeEventListener('abort', stop)
        if (signal.aborted) { resolve(); return }
        const line = /(?:ERROR|erroneous pipeline)[^:]*: ?(?:from element [^:]*: )?(.+)/.exec(said)?.[1]?.trim()
        reject(failure ?? new Error(line ? `GStreamer: ${line}` : 'The pipeline ended'))
      })
    })
  } finally { server.close() }
}
