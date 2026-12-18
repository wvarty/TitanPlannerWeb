/** TP ConfigFrameClassType.cs and its Layout. */
import { useState } from 'react'
import { CLASS, classTiles, frameWarning, sameType, typeName, typesOf } from '@tpn/core/setup/motor-frame.ts'
import { Card } from '../../../components/index.ts'
import { ParamSelect, useMeta } from '../../../params/index.ts'
import { useParams } from '../../../stores/index.ts'
import { FrameDrawing, useFrame } from './frames.tsx'
import { About, isPlaneFirmware, isRover, RebootCard, Said, Setting, SetupPage, useFirmware, writeAll } from './parts.tsx'

function Tile({ frameClass, type, name, about, on, busy, onPick }: { frameClass: number; type: number; name: string; about: string; on: boolean; busy: boolean; onPick(): void }) {
  const frame = useFrame(frameClass, type)
  return (
    <button type="button" className="pick" aria-pressed={on} aria-label={`${name}, ${about}`} disabled={busy} onClick={onPick}>
      <span className="art" aria-hidden>{frame ? <FrameDrawing frame={frame} label="" /> : <span className="t3" style={{ fontSize: 26 }}>{name[0]}</span>}</span>
      <span className="n">{name}</span><small>{about}</small>
    </button>
  )
}
export default function Frame() {
  const params = useParams(), meta = useMeta(), firmware = useFirmware(), rover = isRover(firmware)
  const q = params.has('Q_FRAME_CLASS') ? 'Q_' : '', classParam = `${q}FRAME_CLASS`, typeParam = `${q}FRAME_TYPE`
  const [busy, setBusy] = useState(false), [was, setWas] = useState<string>()
  const frameClass = Math.round(params.get(classParam)?.value ?? 0), type = Math.round(params.get(typeParam)?.value ?? 0)
  const classes = meta(classParam)?.values?.all ?? [], types = meta(typeParam)?.values?.all ?? []
  const nameOf = (list: typeof classes, v: number) => list.find((c) => c.value === v)?.name ?? `${v}`
  const heli = frameClass === CLASS.heli || ((frameClass === 11 || frameClass === 13) && !params.has('MOT_PWM_MIN'))
  const hasType = params.has(typeParam) && !rover
  const pick = async (c: number, t: number) => {
    setWas((w) => w ?? `${frameClass}/${type}`)
    setBusy(true)
    // both, each time: the one can have been left at another frame's
    await writeAll([{ name: classParam, value: c }, ...(params.has(typeParam) ? [{ name: typeParam, value: t }] : [])])
    setBusy(false)
  }
  const tiles = rover || heli ? [] : classTiles(classes.map((c) => c.value), isPlaneFirmware(firmware)), options = hasType && !heli ? typesOf(frameClass, types.map((t) => t.value)) : []
  const warning = rover || heli ? undefined : frameWarning(frameClass, type, types.map((t) => t.value), nameOf(classes, frameClass), nameOf(types, type))
  const firstOf = (c: number) => { const all = typesOf(c, types.map((t) => t.value)); return all.includes(sameType(c, type)) ? type : all[0] ?? type }
  return (
    <SetupPage title="Frame Type">
      <About>{rover ? 'What the vehicle is, and how its wheels are laid out.' : heli ? 'Which helicopter it is.' : 'How many motors there are, where they are and how they are numbered.'} Restart the flight controller after changing it.</About>
      {tiles.length > 0 && <><h3 className="n">Class</h3><div className="tiles">
        {tiles.map((t) => <Tile key={t.value} frameClass={t.value} type={firstOf(t.value)} name={t.name} about={t.about} on={t.value === frameClass} busy={busy} onPick={() => void pick(t.value, firstOf(t.value))} />)}
      </div></>}
      {warning && <Said tone="caution">{warning}</Said>}
      {options.length > 0 && <><h3 className="n">Type</h3><div className="tiles">
        {options.map((t) => <Tile key={t} frameClass={frameClass} type={t} {...typeName(frameClass, t)} on={sameType(frameClass, type) === t} busy={busy} onPick={() => void pick(frameClass, t)} />)}
      </div><About>Green motors turn clockwise, blue ones counterclockwise.</About></>}
      <div className="cards">
        <Card title={tiles.length > 0 ? 'Any other frame' : 'Frame'}>
          {tiles.length > 0 && <About>Every class and type the firmware has, for a frame that isn&apos;t above.</About>}
          <Setting name="Class"><ParamSelect name={classParam} label="Frame class" width={220} onWritten={() => setWas((w) => w ?? `${frameClass}/${type}`)} /></Setting>
          {params.has(typeParam) && !heli && <Setting name="Type"><ParamSelect name={typeParam} label="Frame type" width={220} onWritten={() => setWas((w) => w ?? `${frameClass}/${type}`)} /></Setting>}
        </Card>
        {was !== undefined && was !== `${frameClass}/${type}` && <RebootCard title="Reboot to use it" before={() => setWas(undefined)}>The flight controller keeps to the frame it started with until it is restarted.</RebootCard>}
      </div>
    </SetupPage>
  )
}
