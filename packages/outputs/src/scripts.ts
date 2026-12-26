/** Runs a Python script in a thread of its own. TP Script.cs and FlightData.cs BUT_run_script_Click. */
import { createSocket, type Socket as UdpSocket } from 'node:dgram'
import { existsSync } from 'node:fs'
import { readFile, rename, writeFile } from 'node:fs/promises'
import { connect, type Socket as TcpSocket } from 'node:net'
import { dirname, join } from 'node:path'
import { createRequire } from 'node:module'
import { MessageChannel, Worker } from 'node:worker_threads'
import type { ScriptRun, scriptsMethods } from '@tgcs/core/api/scripts.ts'
import type { FeatureFactory } from '@tgcs/core/host/feature.ts'
import { ScriptCalls } from '@tgcs/core/scripts/calls.ts'
import { PRELUDE } from '@tgcs/core/scripts/python.ts'
import { displayUnits } from '@tgcs/core/util/units.ts'

const KEEP = 200_000
/** The build puts the thread and Pyodide into `scripts` beside the link host, outside the archive: a thread reads them as plain files. */
function parts(): { worker: string; pyodide: string } {
  const built = join(import.meta.dirname.replace(/app\.asar(?=$|[\\/])/, 'app.asar.unpacked'), 'scripts')
  if (existsSync(join(built, 'worker.mjs'))) {
    // an update has the thread alone: Python is the installed app's
    const pyodide = existsSync(join(built, 'pyodide.mjs')) ? built : join((process as { resourcesPath?: string }).resourcesPath ?? '', 'app.asar.unpacked', 'dist', 'scripts')
    return { worker: join(built, 'worker.mjs'), pyodide }
  }
  return { worker: join(import.meta.dirname, 'scripts-worker.ts'), pyodide: dirname(createRequire(import.meta.url).resolve('pyodide/package.json')) }
}

/** JSON has neither NaN nor dates. */
const encode = (v: unknown): string => JSON.stringify(v, function (this: Record<string, unknown>, k, x: unknown) {
  const raw = this[k]
  if (raw instanceof Date) return { $t: raw.getTime() }
  if (typeof x === 'number' && !Number.isFinite(x)) return { $f: Number.isNaN(x) ? 'nan' : x > 0 ? 'inf' : '-inf' }
  if (typeof x === 'bigint') return Number(x)
  return ArrayBuffer.isView(x) ? [...(x as Uint8Array)] : x
}) ?? 'null'

type Datagram = [number[], string, number]
class Sockets {
  readonly #open = new Map<number, { udp?: UdpSocket; tcp?: TcpSocket; got: Datagram[]; wake?: (() => void) | undefined; ended?: boolean }>()
  #next = 1
  #at(id: unknown) {
    const s = this.#open.get(Number(id))
    if (!s) throw new Error('The socket is closed')
    return s
  }
  readonly ops: Record<string, (a: readonly unknown[], signal: AbortSignal) => unknown> = {
    socket: ([kind]) => {
      const id = this.#next++
      const s: { udp?: UdpSocket; got: Datagram[]; wake?: (() => void) | undefined } = { got: [] }
      if (kind === 'udp') {
        s.udp = createSocket('udp4')
        s.udp.on('message', (m, from) => {
          if (s.got.length < 1000) s.got.push([[...m], from.address, from.port])
          s.wake?.()
        })
        s.udp.on('error', () => undefined)
      }
      this.#open.set(id, s)
      return id
    },
    bind: ([id, host, port]) => new Promise<void>((resolve, reject) => {
      const { udp } = this.#at(id)
      if (!udp) return reject(new Error('Scripts listen on UDP only'))
      udp.once('error', reject)
      udp.bind(Number(port), host === '' ? '0.0.0.0' : host === 'localhost' ? '127.0.0.1' : String(host), () => {
        udp.off('error', reject)
        resolve()
      })
    }),
    connect: ([id, host, port]) => new Promise<void>((resolve, reject) => {
      const s = this.#at(id)
      if (s.udp) return void s.udp.connect(Number(port), String(host), (e?: Error | null) => { if (e) reject(e); else resolve() })
      s.tcp = connect(Number(port), String(host), resolve)
      s.tcp.on('data', (m) => {
        s.got.push([[...(m as Buffer)], String(host), Number(port)])
        s.wake?.()
      })
      s.tcp.on('error', reject)
      s.tcp.on('close', () => {
        s.ended = true
        s.wake?.()
      })
    }),
    receive: async ([id, ms], signal) => {
      const s = this.#at(id)
      if (!s.got.length && !s.ended) {
        await new Promise<void>((r) => {
          const t = setTimeout(r, Number(ms))
          s.wake = () => { clearTimeout(t); r() }
          signal.addEventListener('abort', s.wake, { once: true })
        })
        s.wake = undefined
      }
      return s.got.shift() ?? (s.ended ? [[], '', 0] : null)
    },
    sendTo: ([id, data, host, port]) => new Promise<number>((resolve, reject) => {
      const s = this.#at(id)
      const bytes = Uint8Array.from(data as number[])
      const done = (e?: Error | null) => { if (e) reject(e); else resolve(bytes.length) }
      if (s.tcp) s.tcp.write(bytes, done)
      else if (!s.udp) reject(new Error('The socket is not connected'))
      else if (host === null) s.udp.send(bytes, done)
      else s.udp.send(bytes, Number(port), host === 'localhost' ? '127.0.0.1' : String(host), done)
    }),
    close: ([id]) => {
      const s = this.#open.get(Number(id))
      this.#open.delete(Number(id))
      s?.udp?.close()
      s?.tcp?.destroy()
    },
  }
  stop(): void {
    for (const id of [...this.#open.keys()]) this.ops['close']!([id], AbortSignal.abort())
  }
}

export const scripts: FeatureFactory<typeof scriptsMethods> = (ctx) => {
  let run: ScriptRun | null = null
  let output = ''
  let stop: ((outcome: 'aborted') => Promise<void>) | undefined
  let nextId = 1

  async function start(path: string, vehicle: string | undefined, units: { distunits?: string | undefined; altunits?: string | undefined; speedunits?: string | undefined }): Promise<ScriptRun> {
    if (run?.outcome === 'running') throw new Error('A script is running already')
    const mine: ScriptRun = run = { id: nextId++, path, started: Date.now(), outcome: 'running' }
    output = ''
    let text: string
    let calls: ScriptCalls
    try {
      text = await readFile(path, 'utf8')
      calls = new ScriptCalls(ctx, vehicle, displayUnits({ distunits: units.distunits ?? null, altunits: units.altunits ?? null, speedunits: units.speedunits ?? null }), (a) => { ctx.emit('scriptAsks', a) })
    } catch (e) {
      run = { ...mine, outcome: 'error', ended: Date.now(), error: String(e) }
      throw e
    }
    const sockets = new Sockets()
    const ended = new AbortController()
    const { worker: entry, pyodide } = parts()
    const { port1, port2 } = new MessageChannel()
    const flag = new Int32Array(new SharedArrayBuffer(4))
    const worker = new Worker(entry, { workerData: { pyodide, prelude: PRELUDE, path, text, flag, port: port2 }, transferList: [port2], stdout: true, stderr: true, name: 'script' })

    // ten times a second: a script may print thousands of lines
    let pending = ''
    let timer: ReturnType<typeof setTimeout> | undefined
    const flush = () => {
      clearTimeout(timer)
      timer = undefined
      if (pending) ctx.emit('scriptOutput', { id: mine.id, text: pending })
      pending = ''
    }
    const print = (s: string) => {
      output = (output + s).slice(-KEEP)
      pending = (pending + s).slice(-KEEP)
      timer ??= setTimeout(flush, 100)
    }
    const end = (outcome: 'finished' | 'aborted' | 'error', error?: string) => {
      if (ended.signal.aborted) return
      ended.abort()
      stop = undefined
      calls.stop()
      sockets.stop()
      port1.close()
      if (error) print(`${output === '' || output.endsWith('\n') ? '' : '\n'}${error}`)
      flush()
      run = { ...mine, outcome, ended: Date.now(), error }
      ctx.emit('script', run)
      void worker.terminate()
    }
    const sleep = (ms: number) => new Promise<void>((r) => {
      if (calls.events.length) return r()
      const go = () => {
        clearTimeout(t)
        calls.onEvent = undefined
        r()
      }
      const t = setTimeout(go, ms)
      calls.onEvent = go
    })
    const answer = async (request: string): Promise<string> => {
      const [op, args] = JSON.parse(request) as [string, unknown[]]
      try {
        const ok = op === 'sleep' ? await sleep(Number(args[0])) : op === 'flush' ? undefined
          : Object.hasOwn(sockets.ops, op) ? await sockets.ops[op]!(args, ended.signal) : await calls.call(op, args, ended.signal)
        return encode({ ok, events: calls.events.splice(0) })
      } catch (e) {
        return encode({ error: e instanceof Error ? e.message : String(e), events: calls.events.splice(0) })
      }
    }
    port1.on('message', (request: string) => void answer(request).then((text) => {
      if (ended.signal.aborted) return
      port1.postMessage(text)
      Atomics.store(flag, 0, 1)
      Atomics.notify(flag, 0)
    }))
    worker.on('message', (m: { out?: string; done?: boolean; error?: string }) => {
      if (ended.signal.aborted) return
      if (m.out !== undefined) print(m.out)
      if (m.done) end(m.error === undefined ? 'finished' : 'error', m.error)
    })
    worker.on('error', (e) => { end('error', `Python stopped: ${e instanceof Error ? e.message : String(e)}`) })
    worker.on('exit', () => { end('error', 'Python stopped') })
    stop = async (outcome) => {
      end(outcome)
      await worker.terminate()
    }
    ctx.emit('script', mine)
    return mine
  }

  return {
    handlers: {
      'scripts.run': ({ path, vehicle, units }) => start(path, vehicle, units),
      'scripts.abort': async () => {
        if (!stop) return false
        await stop('aborted')
        return true
      },
      'scripts.state': () => ({ run, output }),
      'scripts.read': async ({ path }) => (await readFile(path, 'utf8')).replace(/^\uFEFF/, ''),
      'scripts.save': async ({ path, text }) => {
        await writeFile(`${path}.part`, text)
        await rename(`${path}.part`, path)
      },
    },
    stop: async () => { await stop?.('aborted') },
  }
}
