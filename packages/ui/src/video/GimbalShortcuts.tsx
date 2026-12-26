import { Fragment, useState } from 'react'
import { ALT, BUTTONS, clashes, CONTROL, defaultControls, isHeld, isModifierKey, keyNames, keyText, mouseNames, mouseText, parseControls, SHIFT, type Controls, type KeyKey, type MouseBinding, type MouseKey } from '@tgcs/core/camera/controls.ts'
import { Button, Checkbox, confirm, Dialog, NumberField } from '../components/index.ts'
import { readSetting, writeSetting } from '../stores/settings.ts'
import { CONTROLS } from './gimbal.ts'

const numbers: [keyof Controls & ('SlewSpeedSlow' | 'SlewSpeedNormal' | 'SlewSpeedFast' | 'ZoomSpeed' | 'CameraHFOV' | 'CameraVFOV'), string, number, number, number, number][] = [
  ['SlewSpeedSlow', 'Slew Speed Slow (deg/s)', 0.1, 360, 1, 1], ['SlewSpeedNormal', 'Slew Speed Normal (deg/s)', 0.1, 360, 1, 1], ['SlewSpeedFast', 'Slew Speed Fast (deg/s)', 0.1, 360, 1, 1],
  ['ZoomSpeed', 'Zoom Speed (unitless)', 0.01, 1, 0.1, 2], ['CameraHFOV', 'Camera HFOV (deg)', 0.01, 180, 1, 2], ['CameraVFOV', 'Camera VFOV (deg)', 0.01, 180, 1, 2],
]
const mods = (e: { ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean }): number => (e.ctrlKey || e.metaKey ? CONTROL : 0) | (e.altKey ? ALT : 0) | (e.shiftKey ? SHIFT : 0)

/** TP Controls/GimbalControlSettingsForm.cs */
export function GimbalShortcuts({ onClose }: { onClose: () => void }) {
  const [c, setC] = useState(() => parseControls(readSetting(CONTROLS, '')))
  const [asking, setAsking] = useState<KeyKey | MouseKey>()
  const take = async (name: KeyKey | MouseKey, value: number | MouseBinding): Promise<void> => {
    setAsking(undefined)
    const others = clashes(c, name, value)
    if (others.length && !await confirm({ title: 'Key Binding Clash', text: `This binding is already used by the following:\n${others.join('\n')}\n\nAre you sure you want to use this binding?`, action: 'Use It' })) return
    setC((now) => ({ ...now, [name]: value }))
  }
  const binding = (name: KeyKey | MouseKey, label: string, text: string, none: number | MouseBinding, mouse: boolean) => (
    <Fragment key={name}>
      <span className="t2">{label}</span>
      <Button size="small" aria-label={`${label}: ${text || 'none'}`}
        onClick={() => { if (asking !== name) setAsking(name) }} onBlur={() => { setAsking(undefined) }}
        onPointerDown={(e) => { if (asking === name && mouse) { e.preventDefault(); void take(name, { Item1: mods(e), Item2: BUTTONS[e.button] ?? 0 }) } }}
        onContextMenu={(e) => { if (mouse) e.preventDefault() }}
        onKeyDown={(e) => {
          if (asking !== name || mouse) return
          e.preventDefault(); e.stopPropagation()
          const only = ['Shift', 'Control', 'Alt', 'Meta'].includes(e.key), key = name as KeyKey
          if (isModifierKey(key)) { if (only) void take(name, mods(e)) } else if (!only) void take(name, e.keyCode | (isHeld(key) ? 0 : mods(e)))
        }}>{asking === name ? (mouse ? 'Press here…' : 'Press a key…') : text || 'None'}</Button>
      <Button size="small" aria-label={`Clear ${label}`} onClick={() => { setC((now) => ({ ...now, [name]: none })) }}>Clear</Button>
    </Fragment>
  )
  const save = (): void => {
    let kept: object = {}
    try { kept = JSON.parse(readSetting(CONTROLS, '') || '{}') as object } catch { /* it is written anew */ }
    writeSetting(CONTROLS, JSON.stringify({ ...kept, ...c }))
    onClose()
  }
  return (
    <Dialog title="Gimbal Shortcuts" width={460} onClose={onClose}
      footer={<><Button onClick={() => { setC({ ...defaultControls }) }}>Defaults</Button><Button onClick={onClose}>Cancel</Button><Button variant="primary" onClick={save}>Save</Button></>}>
      <div className="col g8">
        <div className="gkeys">
          {(Object.keys(keyNames) as KeyKey[]).map((k) => binding(k, keyNames[k], keyText(c[k]), 0, false))}
          {(Object.keys(mouseNames) as MouseKey[]).map((k) => binding(k, mouseNames[k], mouseText(c[k]), { Item1: 0, Item2: 0 }, true))}
        </div>
        {numbers.map(([k, label, min, max, step, decimals]) => (
          <div className="kv" key={k}><span className="t2 grow">{label}</span><NumberField aria-label={label} width={110} value={c[k]} min={min} max={max} step={step} decimals={decimals} onChange={(v) => { setC((now) => ({ ...now, [k]: v })) }} /></div>
        ))}
        <Checkbox checked={c.UseFOVReportedByCamera} onChange={(v) => { setC((now) => ({ ...now, UseFOVReportedByCamera: v })) }}>Use FOV Reported by Camera</Checkbox>
        <Checkbox checked={c.DefaultLockedMode} onChange={(v) => { setC((now) => ({ ...now, DefaultLockedMode: v })) }}>Default Locked Mode</Checkbox>
      </div>
    </Dialog>
  )
}
