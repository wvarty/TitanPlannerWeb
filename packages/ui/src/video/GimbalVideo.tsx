import './gimbal.css'
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { ALT, BUTTONS, CONTROL, movement, parseControls, pressed, SHIFT, type MouseBinding } from '@tgcs/core/camera/controls.ts'
import type { CameraAction } from '@tgcs/core/api/camera.ts'
import { Button, Menu, type MenuEntry } from '../components/index.ts'
import { link } from '../stores/clients.ts'
import { useSetting } from '../stores/settings.ts'
import { cameraOf, CONTROLS, fovNow, placeGimbal, playStream, STREAM, streams, tell, useCameras, useGimbal } from './gimbal.ts'
import { GimbalShortcuts } from './GimbalShortcuts.tsx'
import { CameraSettings } from './CameraSettings.tsx'
import { StreamSelector } from './StreamSelector.tsx'
import { isShown, useVideo } from './store.ts'
import { place, VideoPicture } from './VideoPicture.tsx'

const mods = (e: { ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean }): number => (e.ctrlKey || e.metaKey ? CONTROL : 0) | (e.altKey ? ALT : 0) | (e.shiftKey ? SHIFT : 0)
const is = (b: MouseBinding, e: PointerEvent): boolean => b.Item2 === BUTTONS[e.button] && b.Item1 === mods(e)
interface Spot { x: number; y: number }

/** The gimbal's video with its controls by keys, mouse and menu. Opening it sends the vehicle nothing. */
export default function GimbalVideo({ onMap = false }: { onMap?: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  const view = useCameras(), status = useVideo((s) => s.gimbal), { lock, answer, miniMap, place: where } = useGimbal()
  const [json] = useSetting(CONTROLS, '')
  const [uri] = useSetting(STREAM, '')
  const [menu, setMenu] = useState<{ x: number; y: number }>()
  const [open, setOpen] = useState<'stream' | 'keys' | 'settings'>()
  const [drag, setDrag] = useState<{ from: Spot; to: Spot }>()
  const c = parseControls(json), held = useRef(new Set<number>()), sent = useRef({ pitch: 0, yaw: 0, zoom: 0 }), moved = useRef(0)
  const { key: camera } = cameraOf(view, uri), info = view.cameras.find((x) => x.key === (camera ?? view.active)), g = view.gimbal
  const to = camera === undefined ? {} : { camera }

  // the stream that was shown last, else the first there is
  const list = streams(view), known = list.length
  const started = useRef(false)
  useEffect(() => {
    if (started.current || !known || useVideo.getState().gimbal.source) return
    started.current = true
    const all = streams(useCameras.getState())
    playStream((all.find((s) => s.stream.uri === uri) ?? all[0]!).stream)
  }, [known, uri])

  const rates = (pitch: number, yaw: number, lock: boolean): void => { tell('Gimbal', link.call('camera.rates', { pitch, yaw, lock })) }
  const move = (m: number): void => {
    const now = movement(c, held.current, m), was = sent.current
    sent.current = now
    if (now.pitch !== was.pitch || now.yaw !== was.yaw) rates(now.pitch, now.yaw, lock)
    if (now.zoom !== was.zoom) tell('Zoom', link.call('camera.zoom', { rate: Math.max(-1, Math.min(1, now.zoom)), ...to }))
  }
  const release = useRef(() => {})
  useEffect(() => { release.current = () => { if (held.current.size) { held.current.clear(); move(0) } } })
  // what is held when the window goes would turn on for ever
  useEffect(() => () => { release.current(); useGimbal.setState({ pointer: null }) }, [])

  const act = (what: string, action: CameraAction): void => { tell(what, link.call('camera.act', { action, ...to })) }
  const setLock = (on: boolean): void => {
    useGimbal.setState({ lock: on })
    rates(sent.current.pitch, sent.current.yaw, on)
  }
  const wants = useRef(false)
  const record = (on: boolean): void => { wants.current = on; act(on ? 'Start Recording' : 'Stop Recording', on ? 'startRecording' : 'stopRecording') }
  const recording = (): boolean => info?.recording ?? wants.current

  const onKeyDown = (e: KeyboardEvent): void => {
    // the old keyCode is what TP's settings hold: Windows' virtual keys, which Chromium gives on every system
    const code = e.keyCode, m = mods(e)
    if ([c.SlewLeft, c.SlewRight, c.SlewUp, c.SlewDown, c.ZoomIn, c.ZoomOut].includes(code)) { held.current.add(code); move(m) } else {
      const does = e.repeat ? [] : pressed(c, code | m)
      if (!does.length) { if (held.current.size) move(m); return }
      for (const k of does) ({
        TakePicture: () => { act('Take Picture', 'takePicture') }, ToggleRecording: () => { record(!recording()) }, StartRecording: () => { record(true) }, StopRecording: () => { record(false) },
        ToggleLockFollow: () => { setLock(!lock) }, SetLock: () => { setLock(true) }, SetFollow: () => { setLock(false) },
        Retract: () => { act('Retract', 'retract') }, Neutral: () => { act('Neutral', 'neutral') }, PointDown: () => { act('Point Down', 'pointDown') }, Home: () => { act('Point Home', 'pointHome') },
      } as Partial<Record<typeof k, () => void>>)[k]?.()
    }
    e.preventDefault(); e.stopPropagation()
  }
  const onKeyUp = (e: KeyboardEvent): void => { held.current.delete(e.keyCode); move(mods(e)) }

  /** -1 to 1 from the middle of the picture, whatever bars are beside it; TP's whole-number division loses them */
  const spot = (e: PointerEvent, keep = false): Spot | undefined => {
    const r = box.current!.getBoundingClientRect(), at = place('contain', r.width, r.height, status.width, status.height)
    const x = ((e.clientX - r.left - at.x) / at.w) * 2 - 1, y = ((e.clientY - r.top - at.y) / at.h) * 2 - 1, cut = (v: number): number => Math.max(-1, Math.min(1, v))
    return keep ? { x: cut(x), y: cut(y) } : Math.abs(x) <= 1 && Math.abs(y) <= 1 ? { x, y } : undefined
  }
  const shown = isShown(status)
  const onPointerDown = (e: PointerEvent): void => {
    box.current?.focus()
    const at = shown ? spot(e) : undefined
    if (!at) return
    if (is(c.TrackObjectUnderMouse, e)) { box.current!.setPointerCapture(e.pointerId); setDrag({ from: at, to: at }) } else if (is(c.MoveCameraPOIToMouseLocation, e)) tell('Point of interest', link.call('camera.roiAt', { ...at, fov: fovNow(), ...to }))
    else if (is(c.MoveCameraToMouseLocation, e)) tell('Pan/Tilt', link.call('camera.lookAt', { ...at, fov: fovNow(), lock, ...to }))
  }
  const onPointerMove = (e: PointerEvent): void => {
    if (!shown) return
    if (drag) { setDrag({ from: drag.from, to: spot(e, true)! }); return }
    if (e.timeStamp - moved.current < 100) return
    moved.current = e.timeStamp
    const at = spot(e)
    if (at) link.call('camera.imagePoint', { ...at, fov: fovNow(), ...to }).then((p) => { useGimbal.setState({ pointer: p }) }, () => {})
  }
  const onPointerUp = (): void => {
    if (!drag) return
    setDrag(undefined)
    const { from, to: end } = drag, r = box.current!.getBoundingClientRect()
    // a hand isn't still: less than 5 px is a press
    const point = Math.abs(from.x - end.x) * r.width < 10 && Math.abs(from.y - end.y) * r.height < 10
    tell('Track', link.call('camera.track', { x1: from.x, y1: from.y, ...(!point && { x2: end.x, y2: end.y }), ...to }))
  }

  const r = box.current?.getBoundingClientRect(), at = r && place('contain', r.width, r.height, status.width, status.height)
  const rectangle = (x1: number, y1: number, x2: number, y2: number, radius = false) => at && (
    <div className="gbox" style={{ left: at.x + ((Math.min(x1, x2) + 1) / 2) * at.w, top: at.y + ((Math.min(y1, y2) + 1) / 2) * at.h, width: (Math.abs(x2 - x1) / 2) * at.w, height: (Math.abs(y2 - y1) / 2) * at.h, ...(radius && { borderRadius: '50%' }) }} />)
  const t = info?.tracked

  const entries: MenuEntry[] = [
    { label: 'Video Stream', onSelect: () => { setOpen('stream') } },
    'divider',
    { label: 'Retract', disabled: !g?.canRetract, onSelect: () => { act('Retract', 'retract') } },
    { label: 'Neutral', disabled: !g?.canNeutral, onSelect: () => { act('Neutral', 'neutral') } },
    { label: 'Point Down', disabled: !g?.canPoint, onSelect: () => { act('Point Down', 'pointDown') } },
    { label: 'Point Home', disabled: !g?.canPointLocation, onSelect: () => { act('Point Home', 'pointHome') } },
    { label: 'Yaw Lock', checked: lock, disabled: !g, onSelect: () => { setLock(!lock) } },
    'divider',
    { label: 'Take Picture', disabled: !info?.canCaptureImage, onSelect: () => { act('Take Picture', 'takePicture') } },
    { label: 'Start Recording', disabled: !info?.canCaptureVideo, onSelect: () => { record(true) } },
    { label: 'Stop Recording', disabled: !info?.canCaptureVideo, onSelect: () => { record(false) } },
    'divider',
    { label: 'Shortcuts', onSelect: () => { setOpen('keys') } },
    { label: 'Custom Settings', disabled: !info, onSelect: () => { setOpen('settings') } },
    ...(onMap ? ['divider' as const, ...(where === 'full' ? [{ label: 'Mini map', checked: miniMap, onSelect: () => { useGimbal.setState({ miniMap: !miniMap }) } }] : []),
      { label: 'Swap with map', onSelect: () => { placeGimbal(where === 'full' ? 'mini' : 'full') } }, { label: 'Close', onSelect: () => { placeGimbal('off') } }] : []),
  ]
  return (
    <>
      <div ref={box} className="gv" tabIndex={0} role="application" aria-label="Gimbal video" onKeyDown={onKeyDown} onKeyUp={onKeyUp} onBlur={() => { release.current() }}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerLeave={() => { if (!drag) useGimbal.setState({ pointer: null }) }}
        onContextMenu={(e) => { e.preventDefault(); if (is(c.MoveCameraToMouseLocation, { ...e, button: 2 } as unknown as PointerEvent)) return; setMenu({ x: e.clientX, y: e.clientY }) }}>
        <VideoPicture channel="gimbal" fit="contain" />
        {!shown && <div className="gnone">{status.state === 'error' ? status.error : status.source ? `${status.name} · ${status.error || 'connecting…'}` : list.length ? 'No video started' : 'No camera has reported a video stream. Choose Video Stream in the menu to enter one.'}</div>}
        {drag && rectangle(drag.from.x, drag.from.y, drag.to.x, drag.to.y)}
        {!drag && t?.shape === 'rectangle' && rectangle(t.x1, t.y1, t.x2, t.y2)}
        {!drag && t?.shape === 'point' && rectangle(t.x - (t.radius ?? 0.05), t.y - (t.radius ?? 0.05), t.x + (t.radius ?? 0.05), t.y + (t.radius ?? 0.05), true)}
        <div className="gline">
          <Button size="small" onPointerDown={(e) => { e.stopPropagation() }} onClick={(e) => { const b = e.currentTarget.getBoundingClientRect(); setMenu({ x: b.left, y: b.bottom }) }}>Gimbal</Button>
          {shown && status.quiet > 0 && <span className="gsay bad" role="status">No video for {status.quiet} s</span>}
          {answer && <span className={answer.bad ? 'gsay bad' : 'gsay'} role="status">{answer.text}</span>}
        </div>
      </div>
      {menu && <Menu entries={entries} anchor={menu} label="Gimbal" onClose={() => { setMenu(undefined) }} />}
      {open === 'stream' && <StreamSelector onClose={() => { setOpen(undefined) }} />}
      {open === 'keys' && <GimbalShortcuts onClose={() => { setOpen(undefined) }} />}
      {open === 'settings' && info && <CameraSettings camera={info} onClose={() => { setOpen(undefined) }} />}
    </>
  )
}
