/** Finds the cameras and gimbals of all vehicles, and commands those of the selected one. TP CameraProtocol.cs, GimbalManagerProtocol.cs, MAVLinkInterface.cs, Controls/GimbalVideoControl.cs and CameraCustomSettingsForm.cs. */
import type { CameraAction, cameraMethods, CameraView } from '../api/camera.ts'
import type { CommandResult } from '../api/link.ts'
import { parseFtpAddress } from '../camera/address.ts'
import { Camera, type Command } from '../camera/camera.ts'
import { CameraDefinition, MAX_DEFINITION } from '../camera/definition.ts'
import { GimbalManager, ROI_FRAME, type GimbalCommand } from '../camera/gimbal.ts'
import { multiply } from '../camera/rotation.ts'
import { CameraSettingsSession } from '../camera/session.ts'
import { doCommand, doCommandInt, type Link, type Vehicle } from '../link/index.ts'
import { MAV_CMD } from '../mavlink/generated/enums.ts'
import { MSG_ID } from '../mavlink/generated/messages.ts'
import type { MavFrame } from '../mavlink/frame.ts'
import type { FeatureFactory } from './feature.ts'

/** MAV_COMP_ID_CAMERA to CAMERA6, and the autopilot, which answers for cameras it drives itself */
const mayHaveCamera = (compid: number): boolean => compid === 1 || (compid >= 100 && compid <= 105)
/** MAV_COMP_ID_GIMBAL, GIMBAL2 to GIMBAL6 */
const isGimbal = (compid: number): boolean => compid === 154 || (compid >= 171 && compid <= 175)
/** TP waits 2 s after a component came before it asks, and asks again every 38 s. */
const FIRST = 2000, AGAIN = 38_000
const INFORMATION = 5000

interface Known { link: Link; vehicle: Vehicle; camera: Camera }
interface Gimbals { manager: GimbalManager; compid: number }
interface Open { session: CameraSettingsSession; show: () => void }

export const camera: FeatureFactory<typeof cameraMethods> = (ctx) => {
  const cameras = new Map<string, Known>()
  /** by link and system: a gimbal is its vehicle's, whichever component manages it. TP mixes those of all systems. */
  const gimbals = new Map<string, Gimbals>()
  const sessions = new Map<string, Open>()
  const timers = new Set<ReturnType<typeof setTimeout>>()
  const system = (v: Vehicle): string => `${v.link.id}/${v.sysid}`
  const maySend = (link: Link): boolean => link.isOpen && !link.playback && !link.readOnly
  const quiet = (k: { link: Link; vehicle: Vehicle }, list: readonly Command[]): void => {
    if (maySend(k.link)) for (const c of list) k.link.command(k.vehicle, c.command, c.params)
  }

  const ask = (k: Known): void => {
    quiet(k, Camera.requests)
    quiet(k, k.camera.intervals(ctx.config.rates.status))
  }
  /** TP GimbalManager.Discover: whichever component manages gimbals answers */
  const discover = (link: Link): void => {
    // to everyone; the vehicle says only how to frame it
    const v = link.visibleVehicles[0]
    if (v && maySend(link)) link.send('COMMAND_LONG', { target_system: 0, target_component: 0, command: MAV_CMD.REQUEST_MESSAGE, param1: MSG_ID.GIMBAL_MANAGER_INFORMATION }, v)
  }

  // ---- what the interface shows

  const active = (): Known | undefined => {
    const now = ctx.selected()
    if (!now) return undefined
    const [link, v] = now, own = cameras.get(v.key)
    if (own?.camera.information) return own
    // TP looks only at the autopilot's component, and so finds no camera with an id of its own
    return [...cameras.values()].find((k) => k.link === link && k.vehicle.sysid === v.sysid && k.camera.information) ?? own
  }
  const gimbal = (): Gimbals | undefined => { const now = ctx.selected(); return now && gimbals.get(system(now[1])) }
  const yaw = (): number => ctx.selected()?.[1].state.yaw ?? 0
  const view = (): CameraView => {
    const now = ctx.selected(), g = gimbal()
    return {
      cameras: [...cameras].filter(([, k]) => k.camera.information ?? k.camera.streams.size).map(([key, k]) => k.camera.info(key)),
      active: active()?.vehicle.key ?? null, gimbal: g ? g.manager.info(yaw()) : null, readOnly: !now || !maySend(now[0]),
    }
  }
  let last = ''
  const changed = setInterval(() => {
    const now = view(), text = JSON.stringify(now)
    if (text === last) return
    last = text
    ctx.emit('camera', now)
  }, 200)

  ctx.onLink((link) => {
    const later = (then: () => void): void => {
      const timer = setTimeout(() => { timers.delete(timer); then() }, FIRST)
      timers.add(timer)
    }
    const added = (v: Vehicle): void => {
      // TP OnMAVDetected: a gimbal device is asked, to everyone, for GIMBAL_DEVICE_INFORMATION (GimbalProtocol.Discover);
      // a companion computer or another ground station may manage gimbals (GimbalManagerProtocol.Discover)
      if (isGimbal(v.compid)) later(() => {
        if (maySend(link)) link.send('COMMAND_LONG', { target_system: 0, target_component: 0, command: MAV_CMD.REQUEST_MESSAGE, param1: MSG_ID.GIMBAL_DEVICE_INFORMATION }, v)
      })
      if (v.compid >= 190 && v.compid <= 194) later(() => discover(link))
      if (!mayHaveCamera(v.compid) || cameras.has(v.key)) return
      const k = { link, vehicle: v, camera: new Camera() }
      cameras.set(v.key, k)
      const timer = setTimeout(() => { timers.delete(timer); ask(k); if (v.compid === 1) discover(link) }, FIRST)
      timers.add(timer)
    }
    for (const v of link.vehicles.values()) added(v)
    const offVehicle = link.onVehicle((v) => { added(v) })
    const offFrame = link.onFrame(({ frame }) => {
      const v = link.vehicles.get(`${frame.sysid}/${frame.compid}`)
      if (v) {
        const k = cameras.get(v.key)
        // it has just said what it can send
        if (k?.camera.handle(frame)) quiet(k, k.camera.intervals(ctx.config.rates.status))
        extended(v, frame)
      }
      const id = `${link.id}/${frame.sysid}`
      let g = gimbals.get(id)
      if (!g && (frame.is('GIMBAL_MANAGER_INFORMATION') || frame.is('GIMBAL_MANAGER_STATUS') || frame.is('GIMBAL_DEVICE_ATTITUDE_STATUS'))) gimbals.set(id, (g = { manager: new GimbalManager(), compid: 1 }))
      if (g?.manager.handle(frame)) g.compid = frame.compid
    })
    const again = setInterval(() => {
      for (const k of cameras.values()) if (k.link === link) ask(k)
      discover(link)
    }, AGAIN)
    return () => {
      offVehicle(); offFrame(); clearInterval(again)
      for (const [key, k] of cameras) if (k.link === link) cameras.delete(key)
      for (const id of gimbals.keys()) if (id.startsWith(`${link.id}/`)) gimbals.delete(id)
    }
  })

  // ---- commands

  const chosen = (key: string | undefined): Known => {
    const k = key === undefined ? active() : cameras.get(key)
    if (!k) throw new Error('The vehicle has no camera that speaks MAVLink')
    return k
  }
  const send = (k: Known, c: Command): Promise<CommandResult> => doCommand(k.link, k.vehicle, c.command, c.params)
  /** The gimbal's manager, as a component to command. It may not have a heartbeat of its own. */
  const manager = (): { link: Link; vehicle: Vehicle; manager: GimbalManager } => {
    const now = ctx.selected(), g = gimbal()
    if (!now || !g) throw new Error('The vehicle has no gimbal that speaks MAVLink')
    const [link, v] = now
    return { link, vehicle: link.vehicles.get(`${v.sysid}/${g.compid}`) ?? v, manager: g.manager }
  }
  const turn = (make: (m: GimbalManager) => GimbalCommand): Promise<CommandResult> => {
    const m = manager(), c = make(m.manager)
    if ('missing' in c) throw new Error(c.missing)
    return doCommand(m.link, m.vehicle, c.command, c.params)
  }
  const roi = (to: { lat: number; lng: number; alt: number }): Promise<CommandResult> => {
    const m = manager(), c = m.manager.roi({ ...to, frame: ROI_FRAME })
    if ('missing' in c) throw new Error(c.missing)
    return doCommandInt(m.link, m.vehicle, c)
  }
  const acts: Record<CameraAction, (key?: string) => Promise<CommandResult>> = {
    takePicture: (key) => { const k = chosen(key); return send(k, k.camera.takePicture()) },
    startRecording: (key) => send(chosen(key), Camera.record(true)),
    stopRecording: (key) => send(chosen(key), Camera.record(false)),
    retract: () => turn((m) => m.retract()),
    neutral: () => turn((m) => m.neutral()),
    pointDown: () => turn((m) => m.angles(-90, 0, false)),
    pointHome: async () => {
      const home = ctx.selected()?.[1].state.HomeLocation
      if (!home || (home.lat === 0 && home.lng === 0)) throw new Error('The vehicle’s home isn’t known yet')
      return roi(home)
    },
  }

  // ---- the camera's own settings

  function extended(v: Vehicle, f: MavFrame): void {
    const open = sessions.get(v.key)
    if (!open) return
    const now = Date.now()
    // the values are bytes, which the decoded message has as text
    if (f.is('PARAM_EXT_VALUE')) open.session.receive({ name: f.data.param_id, value: f.raw('param_value'), type: f.data.param_type }, now)
    else if (f.is('PARAM_EXT_ACK')) open.session.receive({ name: f.data.param_id, value: f.raw('param_value'), type: f.data.param_type, ack: f.data.param_result }, now)
    else return
    open.show()
  }

  return {
    handlers: {
      'camera.view': view,
      'camera.act': ({ action, camera: key }) => acts[action](key),
      'camera.zoom': ({ rate, camera: key }) => {
        const k = chosen(key), c = Camera.zoom(rate)
        // the stop has to arrive; a start that is lost is seen at once
        return doCommand(k.link, k.vehicle, c.command, c.params, { requireAck: rate === 0 })
      },
      'camera.rates': ({ pitch, yaw: y, lock }) => {
        const m = manager(), c = m.manager.rates(pitch, y, lock)
        if ('missing' in c) throw new Error(c.missing)
        return doCommand(m.link, m.vehicle, c.command, c.params, { requireAck: pitch === 0 && y === 0 })
      },
      'camera.lookAt': ({ x, y, fov, lock, camera: key }) => {
        const k = chosen(key), m = manager(), now = m.manager.attitudeOf(yaw())
        if (!now) throw new Error('The gimbal hasn’t told its attitude')
        return turn((g) => g.attitudeTo(multiply(now, k.camera.pointRotation(x, y, fov)), lock, yaw()))
      },
      'camera.roiAt': ({ x, y, fov, camera: key }) => {
        const at = chosen(key).camera.imagePoint(x, y, fov)
        if (!at) throw new Error('The camera hasn’t told where it looks')
        return roi(at)
      },
      'camera.track': async ({ x1, y1, x2, y2, camera: key }) => {
        const k = chosen(key), c = k.camera.track(x1, y1, x2, y2)
        if (!c) throw new Error(x2 === undefined ? 'The camera can’t track a point' : 'The camera can’t track a rectangle')
        const answer = await send(k, c)
        quiet(k, [Camera.trackingInterval])
        return answer
      },
      'camera.imagePoint': ({ x, y, fov, camera: key }) => (key === undefined ? active() : cameras.get(key))?.camera.imagePoint(x, y, fov) ?? null,
      'camera.wake': async () => {
        const k = [...cameras.values()].find((c) => c.vehicle.compid === 100)
        if (!k) return null
        let answer: CommandResult | null = null
        for (const command of [MAV_CMD.REQUEST_CAMERA_INFORMATION, MAV_CMD.REQUEST_VIDEO_STREAM_INFORMATION, MAV_CMD.REQUEST_CAMERA_SETTINGS, MAV_CMD.SET_CAMERA_MODE, MAV_CMD.REQUEST_STORAGE_INFORMATION, MAV_CMD.VIDEO_START_STREAMING]) {
          answer = await doCommand(k.link, k.vehicle, command)
        }
        return answer
      },
      'camera.about': async ({ camera: key }, { signal }) => {
        const k = chosen(key)
        if (!maySend(k.link)) throw new Error('Link is read-only; disable ReadOnly link mode to request or change camera settings')
        const heard = new Promise<void>((resolve) => {
          const off = k.link.onFrame(({ frame, vehicle }) => { if (vehicle === k.vehicle && frame.is('CAMERA_INFORMATION')) done() })
          const done = (): void => { off(); clearTimeout(timer); signal.removeEventListener('abort', done); resolve() }
          const timer = setTimeout(done, INFORMATION)
          signal.addEventListener('abort', done)
        })
        quiet(k, Camera.requests.slice(0, 1))
        await heard
        const i = k.camera.information
        if (!i) throw new Error('Camera did not send CAMERA_INFORMATION')
        const uri = i.cam_definition_uri.replace(/\0.*$/s, '').trim()
        return uri ? { uri, version: i.cam_definition_version, model: k.camera.info(key).model } : null
      },
      'camera.definition': async ({ camera: key, uri }, { signal, progress }) => {
        const k = chosen(key), at = parseFtpAddress(uri, k.vehicle.sysid, k.vehicle.compid)
        const target = k.link.vehicles.get(`${at.system}/${at.component}`)
        if (!target) throw new Error(`Component ${at.system}:${at.component}, which has the definition, isn’t connected`)
        const ftp = ctx.ftp(target.key), { size, session } = await ftp.openFileRO(at.path, { signal, resetOnNoSessions: false })
        try {
          if (size > MAX_DEFINITION) throw new Error('The camera definition is too large')
          return await ftp.readFile(at.path, size, { session, signal, onProgress: (_, percent) => { progress({ done: Math.round((size * percent) / 100), total: size }) } })
        } finally { await ftp.terminateSession(session).catch(() => undefined) }
      },
      'camera.settings': ({ camera: key, definition }, { signal, progress }) => {
        const k = chosen(key)
        if (!maySend(k.link)) throw new Error('Link is read-only; changing camera settings is disabled')
        const session = new CameraSettingsSession(new CameraDefinition(definition), k.vehicle.sysid, k.vehicle.compid, (name, values) => { k.link.send(name, values, k.vehicle) })
        let shown = ''
        const show = (): void => { const now = session.view(), text = JSON.stringify(now); if (text !== shown) { shown = text; progress(now) } }
        const open = { session, show }
        sessions.set(key, open)
        session.requestAll(Date.now())
        show()
        const timer = setInterval(() => { if (maySend(k.link)) session.tick(Date.now()); show() }, 100)
        return new Promise<void>((resolve) => {
          const end = (): void => { clearInterval(timer); if (sessions.get(key) === open) sessions.delete(key); resolve() }
          if (signal.aborted) end(); else signal.addEventListener('abort', end, { once: true })
        })
      },
      'camera.setting': ({ camera: key, name, value }) => {
        const open = sessions.get(key)
        if (!open) throw new Error('The camera’s settings aren’t open')
        open.session.setValue(name, value, Date.now())
        open.show()
      },
    },
    stop: () => { clearInterval(changed); for (const t of timers) clearTimeout(t) },
  }
}
