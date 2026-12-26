import { useCallback, useEffect, useRef, useState } from 'react'
import { isFtpUri } from '@tgcs/core/camera/address.ts'
import type { CameraInfo } from '@tgcs/core/camera/camera.ts'
import type { CameraSettingRow, CameraSettingsView } from '@tgcs/core/camera/session.ts'
import { Button, Dialog, Field, Select, showError, Slider } from '../components/index.ts'
import { link, services } from '../stores/clients.ts'
import { useCameras } from './gimbal.ts'

/** The camera's own settings, from the definition it names. TP Controls/CameraCustomSettingsForm.cs */
export function CameraSettings({ camera, onClose }: { camera: CameraInfo; onClose: () => void }) {
  const { key } = camera, [view, setView] = useState<CameraSettingsView>(), [text, setText] = useState('Requesting camera information…'), [turn, setTurn] = useState(0)
  const readOnly = useCameras((v) => v.readOnly)
  useEffect(() => {
    const end = new AbortController(), o = { signal: end.signal }
    const load = async (): Promise<void> => {
      setView(undefined); setText('Requesting camera information…')
      const about = await link.call('camera.about', { camera: key }, o)
      if (!about) { setText('Camera does not advertise a custom settings definition'); return }
      setText('Loading camera definition…')
      const definition: Uint8Array = isFtpUri(about.uri)
        ? await link.call('camera.definition', { camera: key, uri: about.uri }, { ...o, onProgress: (p) => { setText(`Downloading camera definition… ${p.total ? Math.round((p.done / p.total) * 100) : 0}%`) } })
        : await services.call('video.definition', { url: about.uri }, o)
      await link.call('camera.settings', { camera: key, definition: definition as Uint8Array<ArrayBuffer> }, { ...o, onProgress: (v) => { setText(''); setView(v) } })
    }
    load().catch((e: unknown) => { if (!end.signal.aborted) { setView(undefined); setText(readOnly ? 'Link is read-only; disable ReadOnly link mode to request or change camera settings' : `Could not load custom settings: ${(e as Error).message}. Use Refresh to retry.`) } })
    return () => { end.abort() }
  }, [key, turn, readOnly])
  const set = useCallback((name: string, value: string) => { link.call('camera.setting', { camera: key, name, value }).catch((e: unknown) => void showError(name, e)) }, [key])
  const id = key.split('/').slice(-2).join(':')
  return (
    <Dialog title={`Custom Settings — ${view?.model || camera.model || 'Camera'} (${id})`} width={780} onClose={onClose}
      footer={<><Button onClick={() => { setTurn((t) => t + 1) }}>Refresh</Button><Button onClick={onClose}>Close</Button></>}>
      <div className="col g6" style={{ minHeight: 160 }}>
        <p className="t2 m0" role="status">{text || view?.status}</p>
        {view?.rows.map((r) => <Setting key={r.name} row={r} set={set} />)}
      </div>
    </Dialog>
  )
}

function Setting({ row: r, set }: { row: CameraSettingRow; set: (name: string, value: string) => void }) {
  const [typed, setTyped] = useState<string>()
  const value = typed ?? r.value ?? '', label = r.description || r.name
  const pending = useRef(r.pending)
  useEffect(() => { if (pending.current && !r.pending) setTyped(undefined); pending.current = r.pending }, [r.pending])
  const min = Number(r.min), max = Number(r.max), step = Number(r.step) || (r.whole ? 1 : (max - min) / 100)
  const slides = r.min !== null && r.max !== null && max > min && step > 0 && (max - min) / step <= 100_000 && (!r.whole || Number.isInteger(step))
  const inList = r.options.some((o) => o.value === r.value)
  const detail = r.error ?? (r.pending ? 'Applying…' : r.value === null ? 'Waiting for camera' : [r.name, r.min !== null && `Min: ${r.min}`, r.max !== null && `Max: ${r.max}`, r.step !== null && `Step: ${r.step}`].filter(Boolean).join(' '))
  return (
    <div className="kv" style={{ alignItems: 'flex-start' }}>
      <div className="grow"><div>{label}</div><div className="csdetail" style={r.error ? { color: 'var(--rd)' } : undefined}>{detail}</div></div>
      <div style={{ width: 300 }}>
        {r.options.length ? <Select label={label} value={inList ? r.value ?? undefined : undefined} options={r.options} disabled={!r.editable} placeholder={r.value === null ? 'Waiting for camera' : `Current: ${r.value}`} onChange={(v) => { set(r.name, v) }} width="100%" />
          : slides ? <div className="fx g6"><Slider label={label} min={min} max={max} step={step} value={Number(value) || min} disabled={!r.editable} onChange={(v) => { setTyped(String(v)) }} onCommit={(v) => { set(r.name, String(v)) }} /><span className="n s12">{value}</span></div>
            : <div className="fx g6"><Field aria-label={label} className="grow" value={value} disabled={!r.editable} onChange={setTyped} /><Button size="small" disabled={!r.editable || typed === undefined} aria-label={`Apply ${label}`} onClick={() => { set(r.name, value) }}>Apply</Button></div>}
      </div>
    </div>
  )
}
