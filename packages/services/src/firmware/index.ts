import { firmwareMethods, type FirmwareEvents, type FirmwareSource, type InstallProgress } from '@tgcs/core/api/services-firmware.ts'
import { boardName, firmwareUrl } from '@tgcs/core/sik/boards.ts'
import { parseApj } from '@tgcs/core/firmware/apj.ts'
import { canNodeFirmware } from '@tgcs/core/firmware/manifest.ts'
import { newerFirmware } from '@tgcs/core/firmware/newer.ts'
import type { Handlers } from '@tgcs/core/rpc/index.ts'
import { readFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import type { Fetch } from '../http.ts'
import { canImage, createKey, openKey, setDefaults, signBootloaderFile, signFirmwareFile } from './files.ts'
import { downloadHistory } from './history.ts'
import { inspect, Installer, readSegments } from './install.ts'
import { FirmwareLibrary } from './list.ts'
import { computer, type Hardware } from './ports.ts'

/** TP ConfigCubeID.cs */
const CUBEID_URL = 'https://firmware.cubepilot.org/UAVCAN/com.cubepilot.cubeid/1.0/serial_fw_update.bin'

export interface FirmwareOptions {
  dataDir: string
  fetch: Fetch
  offline: () => boolean
  emit: <K extends keyof FirmwareEvents>(event: K, data: FirmwareEvents[K]) => void
  hardware?: Hardware | undefined
  /** how long a board is looked for, ms */
  look?: number | undefined
}

export function firmwareHandlers(o: FirmwareOptions): Handlers<typeof firmwareMethods> {
  const library = new FirmwareLibrary(join(o.dataDir, 'firmware'), o.fetch, o.offline)
  const installer = new Installer(o.hardware ?? computer, o.look)
  let busy = false
  /** One at a time, and the rest of the app knows. */
  const alone = async <T>(work: () => Promise<T>): Promise<T> => {
    if (busy) throw new Error('A board is being worked on already.')
    busy = true
    o.emit('firmwareBusy', true)
    try {
      return await work()
    } finally {
      busy = false
      o.emit('firmwareBusy', false)
    }
  }
  const file = (s: FirmwareSource, signal: AbortSignal, progress: (p: InstallProgress) => void) =>
    'path' in s ? Promise.resolve(s.path) : library.file(s.url, signal, (percent) => progress({ step: 'download', percent, text: `Downloading ${basename(new URL(s.url).pathname)}` }))

  return {
    'firmware.list': (_, ctx) => library.summary((percent) => ctx.progress({ percent, text: 'Downloading the list of firmware' })),
    'firmware.choose': (p) => library.choose(p.selection, p.boardIds),
    'firmware.boards': () => installer.boards(library.loaded),
    'firmware.watch': (_, ctx) => installer.watch(ctx.signal, () => busy, ctx.progress),
    'firmware.inspect': (p) => inspect(p.path),
    'firmware.install': (p, ctx) => alone(async () => {
      const path = await file(p.source, ctx.signal, ctx.progress)
      const fw = parseApj(await readFile(path, 'utf8'))
      return installer.install(fw, p.port, p.same, ctx.signal, ctx.progress)
    }),
    'firmware.installDfu': (p, ctx) => alone(async () => {
      const path = await file(p.source, ctx.signal, ctx.progress)
      await installer.installDfu(readSegments(path, new Uint8Array(await readFile(path))), p.device, ctx.signal, ctx.progress)
    }),
    'firmware.toBootloader': (p, ctx) => alone(() => installer.toBootloader(p.port, ctx.signal, (text) => ctx.progress({ percent: -1, text }))),
    'secure.createKey': (p) => createKey(p.path),
    'secure.openKey': (p) => openKey(p.path),
    'secure.signBootloader': (p) => signBootloaderFile(p.key, p.file),
    'secure.signFirmware': (p) => signFirmwareFile(p.key, p.file),
    'firmware.history': (_, ctx) => {
      if (o.offline()) throw new Error('The app is set to work offline.')
      return downloadHistory(o.fetch, join(o.dataDir, 'History'), ctx.signal, ctx.progress)
    },
    'firmware.setDefaults': (p) => setDefaults(p.firmware, p.params),
    'firmware.canNewer': async (p) => {
      const f = canNodeFirmware(await library.all(), { ...p, commit: p.commit }, 'OFFICIAL', true)
      return f ? { version: f.version } : null
    },
    'firmware.newer': async ({ versionString }) => newerFirmware(await library.all(), versionString),
    'firmware.canFile': async (p, ctx) => {
      const progress = (percent: number) => ctx.progress({ percent, text: 'Downloading the firmware' })
      if ('path' in p) return { name: basename(p.path), data: await canImage(p.path) }
      ctx.progress({ percent: -1, text: `Looking for firmware for ${p.name}` })
      // these are on a server of their own, by name and hardware
      if (/com\.(hex|cubepilot)\./.test(p.name) && !o.offline()) {
        const url = `https://firmware.cubepilot.org/UAVCAN/${p.beta ? 'beta/' : ''}${encodeURIComponent(p.name)}/${p.hardware}/firmware.bin`
        const there = await o.fetch(url, { method: 'HEAD', signal: AbortSignal.any([ctx.signal, AbortSignal.timeout(30_000)]) }).then((r) => r.ok, () => false)
        if (there) return { name: basename(url), data: await canImage(await library.fetchFile(url, ctx.signal, progress)) }
      }
      const f = canNodeFirmware(await library.all(), { ...p, commit: p.commit }, p.beta ? 'BETA' : 'OFFICIAL', false)
      return f ? { name: `${f.platform} ${f.version}`, data: await canImage(await library.fetchFile(f.url, ctx.signal, progress)) } : null
    },
    'firmware.radio': async (p, ctx) => {
      const url = 'path' in p ? undefined : firmwareUrl(p.board, p.beta)
      if (!('path' in p) && !url) throw new Error(`There is no firmware to download for the radio ${boardName(p.board)}. Get its file from its maker, and load that.`)
      const path = 'path' in p ? p.path : await library.fetchFile(url!, ctx.signal, (percent) => ctx.progress({ percent, text: 'Downloading the firmware' }))
      return { name: basename(path), data: new Uint8Array(await readFile(path)) }
    },
    'firmware.cubeId': async (p, ctx) => {
      const path = p.path ?? await library.fetchFile(CUBEID_URL, ctx.signal, (percent) => ctx.progress({ percent, text: 'Downloading the firmware' }))
      return { name: basename(path), data: new Uint8Array(await readFile(path)) }
    },
  }
}
