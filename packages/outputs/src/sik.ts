/** The radios and modules on a serial port, and the terminal: what opens the ports for core's protocols. */
import type { modulesMethods } from '@tgcs/core/api/modules.ts'
import type { PortWay, sikMethods } from '@tgcs/core/api/sik.ts'
import type { terminalMethods } from '@tgcs/core/api/terminal.ts'
import type { Progress, TransportSpec } from '@tgcs/core/api/link.ts'
import type { FeatureFactory, HostContext } from '@tgcs/core/host/feature.ts'
import { flashing } from '@tgcs/core/host/flashing.ts'
import { doCommandInt, type Vehicle } from '@tgcs/core/link/index.ts'
import { MAV_CMD, MAV_COMPONENT, SERIAL_CONTROL_DEV } from '@tgcs/core/mavlink/index.ts'
import { bluetoothCommands, bluetoothOrder } from '@tgcs/core/modules/bluetooth.ts'
import { espError, espNeeded, espParams, readEsp } from '@tgcs/core/modules/esp8266.ts'
import { paramFromWire, paramToWire } from '@tgcs/core/params/param.ts'
import { MavlinkPort } from '@tgcs/core/sik/mavlink-port.ts'
import { BytePort } from '@tgcs/core/sik/port.ts'
import { identifyRadio, loadRadios, programRadio, resetRadios, saveRadios, setFailsafe, watchSignal, type Say } from '@tgcs/core/sik/radio.ts'
import { SikSession } from '@tgcs/core/sik/session.ts'
import { createTransport } from '@tgcs/transports/index.ts'

async function openTransport(spec: TransportSpec, signal: AbortSignal): Promise<BytePort> {
  const t = createTransport(spec)
  const port: BytePort = new BytePort({
    label: t.label,
    get baud() { return t.baud ?? 57600 },
    write: (d) => t.write(d),
    setBaud: async (b) => { await t.setBaud?.(b) },
    close: () => t.close(),
  }, signal)
  t.onData((d) => port.received(d))
  t.onState((s) => {
    if (s === 'closed') port.failed(new Error('The port was closed.'))
    else if (typeof s === 'object') port.failed(new Error(s.error))
  })
  await t.open()
  return port
}
async function openVehicle(ctx: HostContext, key: string, device: number, o: { baud?: number; wait?: number }, signal: AbortSignal): Promise<BytePort> {
  const raw = new MavlinkPort(...ctx.at(key), device, o)
  const port = new BytePort(raw, signal)
  raw.open((d) => port.received(d), (e) => port.failed(e))
  return port
}

export const sik: FeatureFactory<typeof sikMethods> = (ctx) => {
  let busy = false
  /** One conversation, on a port that is closed again after it. */
  async function talk<T>(way: PortWay, call: { signal: AbortSignal; progress(p: Progress): void }, work: (s: SikSession, say: Say) => Promise<T>): Promise<T> {
    if (busy) throw new Error('The radio is busy with something else.')
    busy = true
    let port: BytePort | undefined
    try {
      port = way.kind === 'port' ? await openTransport(way.transport, call.signal) : await openVehicle(ctx, way.vehicle, SERIAL_CONTROL_DEV.TELEM1, {}, call.signal)
      // TP waits this long for the vehicle to have handed over its port
      if (way.kind === 'vehicle') await port.sleep(1000)
      return await work(new SikSession(port), (text, percent = -1) => call.progress({ text, percent }))
    } finally {
      busy = false
      await port?.close().catch(() => undefined)
    }
  }
  return {
    handlers: {
      'sik.load': (p, call) => talk(p.way, call, loadRadios),
      'sik.save': (p, call) => talk(p.way, call, (s, say) => saveRadios(s, p.local, p.remote, say)),
      'sik.reset': (p, call) => talk(p.way, call, resetRadios),
      'sik.failsafe': (p, call) => talk(p.way, call, (s, say) => setFailsafe(s, p.remote, say)),
      'sik.identify': (p, call) => talk(p.way, call, identifyRadio),
      'sik.program': (p, call) => {
        if (p.way.kind === 'vehicle') throw new Error("Firmware can't go through the vehicle. Plug the radio into this computer.")
        return talk(p.way, call, (s, say) => flashing(ctx, () => programRadio(s, p.name, p.data, say)))
      },
      'sik.signal': (p, call) => talk(p.way, { signal: call.signal, progress: () => undefined }, (s) => watchSignal(s, (signal) => call.progress(signal))),
    },
  }
}

export const terminal: FeatureFactory<typeof terminalMethods> = (ctx) => {
  let open: BytePort | undefined
  let repl: { write(text: string): Promise<void> } | undefined
  return {
    handlers: {
      'terminal.open': async ({ way }, call) => {
        if (open) throw new Error('The terminal is open already.')
        const port = open = way.kind === 'shell' ? await openVehicle(ctx, way.vehicle, SERIAL_CONTROL_DEV.SHELL, { wait: 50 }, call.signal) : await openTransport(way.transport, call.signal)
        try {
          const decoder = new TextDecoder()
          port.onTraffic = (sent, data) => { if (!sent) call.progress(decoder.decode(data, { stream: true })) }
          // has it show its prompt
          await port.write('\r')
          for (;;) {
            await port.sleep(60_000)
            port.discard()
          }
        } finally {
          open = undefined
          await port.close().catch(() => undefined)
        }
      },
      'terminal.write': async ({ text }) => {
        if (!open) throw new Error("The terminal isn't connected.")
        await open.write(new TextEncoder().encode(text))
        open.discard()
      },
      'repl.open': async ({ vehicle }, call) => {
        if (repl) throw new Error('The REPL is open already.')
        const [link, v] = ctx.at(vehicle), ftp = ctx.ftp(vehicle)
        // SCRIPTING_CMD_REPL_START and _STOP
        const command = (p: number) => doCommandInt(link, v, { command: MAV_CMD.SCRIPTING, frame: 0, params: [p], x: 0, y: 0, z: 0 })
        const started = await command(0)
        if (started.outcome !== 'accepted') return started
        try {
          const has = async (dir: string) => (await ftp.listDirectory(dir, { signal: call.signal })).some((f) => f.name === 'repl')
          const base = !(await has('/')) && (await has('/APM/').catch(() => false)) ? '/APM/repl' : 'repl'
          let queue = Promise.resolve()
          const write = (text: string) => {
            const job = queue.then(async () => {
              const there = (await ftp.listDirectory(base, {})).find((f) => f.name === 'in')
              const path = `${base}/in`
              await (there ? ftp.openFileWO(path) : ftp.createFile(path))
              await ftp.writeFileAt('REPL', there?.size ?? 0, new TextEncoder().encode(text))
              await ftp.terminateSession()
            })
            queue = job.catch(() => undefined)
            return job
          }
          repl = { write }
          let shown = 0
          while (!call.signal.aborted && link.isOpen) {
            await queue
            const out = await ftp.getFile(`${base}/out`, { signal: call.signal }).catch(() => undefined)
            if (out && out.length > shown) call.progress(new TextDecoder().decode(out.subarray(shown)))
            if (out) shown = out.length
            await new Promise((r) => setTimeout(r, 1000))
          }
          return started
        } finally {
          repl = undefined
          if (link.isOpen) await command(1).catch(() => undefined)
        }
      },
      'repl.write': async ({ text }) => {
        if (!repl) throw new Error("The REPL isn't running.")
        await repl.write(text)
      },
    },
  }
}

const BRIDGE = MAV_COMPONENT.MAV_COMP_ID_UDP_BRIDGE
export const makeModules = (openPort: typeof openTransport = openTransport): FeatureFactory<typeof modulesMethods> => (ctx) => {
  /** what each module said its parameters are, with their types, by vehicle */
  const known = new Map<string, Map<string, { value: number; type: number }>>()
  const at = (key: string) => {
    const [link, v] = ctx.at(key)
    if (!link.isOpen || link.playback || link.readOnly) throw new Error('Not connected')
    // it may send no heartbeat, and so be no vehicle of its own
    return { link, v, bridge: { sysid: v.sysid, compid: BRIDGE } as Vehicle, to: { target_system: v.sysid, target_component: BRIDGE } }
  }
  const command = (key: string, command: number, params: [number, number?]) => {
    const { link, v, bridge, to } = at(key)
    return new Promise<void>((resolve, reject) => {
      const end = (e?: Error) => {
        clearTimeout(timer)
        off()
        if (e) reject(e)
        else resolve()
      }
      const timer = setTimeout(() => end(new Error("The module didn't answer.")), 5000)
      const off = link.subscribe('COMMAND_ACK', bridge, (a) => { if (a.command === command) end(a.result === 0 ? undefined : new Error('The module refused it.')) })
      link.send('COMMAND_LONG', { ...to, command, param1: params[0], param2: params[1] ?? 0 }, v)
    })
  }
  return {
    handlers: {
      'bluetooth.program': async (p, call) => {
        for (const baud of bluetoothOrder) {
          call.progress({ percent: -1, text: `Looking for it at ${baud} baud` })
          const port = await openPort({ kind: 'serial', path: p.path, baud }, call.signal)
          try {
            let heard = ''
            port.onTraffic = (sent, d) => { if (!sent) heard += String.fromCharCode(...d) }
            await port.write('AT')
            // an HC-06 takes silence for the end of a command, an HC-05 a new line
            await port.sleep(1100)
            await port.write('\r\n')
            await port.sleep(200)
            if (!heard.includes('OK')) {
              await port.sleep(1100)
              continue
            }
            // half of them would leave it at a speed nobody knows
            port.signal = undefined
            const commands = bluetoothCommands(p.name, p.baud, p.pin)
            for (const [i, c] of commands.entries()) {
              call.progress({ percent: (100 * i) / commands.length, text: `Found it at ${baud} baud. Saving` })
              await port.write(c)
              await port.sleep(1000)
            }
            return true
          } finally {
            await port.close().catch(() => undefined)
          }
        }
        return false
      },
      'esp8266.read': async ({ vehicle }, call) => {
        const { link, v, bridge, to } = at(vehicle)
        const got = new Map<string, { value: number; type: number }>()
        let last = Date.now()
        const off = link.subscribe('PARAM_VALUE', bridge, (d) => {
          got.set(d.param_id, { value: paramFromWire(d.param_value, d.param_type, true), type: d.param_type })
          last = Date.now()
        })
        try {
          link.send('PARAM_REQUEST_LIST', to, v)
          while (!call.signal.aborted && Date.now() - last < 3000 && !(espNeeded.every((n) => got.has(n)) && Date.now() - last > 500)) await new Promise((r) => setTimeout(r, 50))
        } finally {
          off()
        }
        known.set(vehicle, got)
        return readEsp(new Map([...got].map(([n, p]) => [n, p.value]))) ?? null
      },
      'esp8266.write': async ({ vehicle, settings }, call) => {
        const wrong = espError(settings)
        if (wrong) throw new Error(wrong)
        const { link, v, bridge, to } = at(vehicle)
        const has = known.get(vehicle)
        const list = espParams(settings)
        for (const [i, [name, value]] of list.entries()) {
          const type = has?.get(name)?.type
          if (type === undefined) throw new Error(`The module has no ${name}. Look for it again.`)
          call.progress({ percent: (100 * i) / list.length, text: 'Saving' })
          await link.request<void>({
            what: `set ${name}`, timeout: 700, retries: 3, signal: call.signal,
            send: () => { link.send('PARAM_SET', { ...to, param_id: name, param_type: type, param_value: paramToWire(value, type, true) }, v) },
            expect: (done, _again, fail) => [link.subscribe('PARAM_VALUE', bridge, (d) => {
              if (d.param_id !== name) return
              if (paramFromWire(d.param_value, d.param_type, true) === value) done()
              else fail(new Error(`The module didn't take ${name}.`))
            })],
          })
        }
        call.progress({ percent: 100, text: 'Restarting the module' })
        await command(vehicle, MAV_CMD.PREFLIGHT_STORAGE, [1])
        await command(vehicle, MAV_CMD.PREFLIGHT_REBOOT_SHUTDOWN, [0, 1])
      },
      'esp8266.reset': async ({ vehicle }) => {
        await command(vehicle, MAV_CMD.PREFLIGHT_STORAGE, [2])
        await command(vehicle, MAV_CMD.PREFLIGHT_STORAGE, [1])
      },
    },
  }
}
export const modules = makeModules()
