import { useEffect, useEffectEvent, useState } from 'react'
import type { VehicleInfo } from '@tgcs/core/api/link.ts'
import { ask } from '../../components/dialogs.tsx'
import { confirm, ProgressDialog, prompt, showError, toast } from '../../components/index.ts'
import { fastRef, link, readField } from '../../stores/index.ts'
import { badWaypoint, resumeMission, startWaypoint, stepsOn } from './resume.ts'

/** TP FlightData.BUT_resumemis_Click: the warning, the waypoint, and the sequence of resume.ts under a window that can stop it. */
export async function resume(v: VehicleInfo): Promise<void> {
  if (!(await confirm({
    title: 'Resume Mission', text: 'Warning this will reprogram your mission, arm and issue a takeoff command (copter)', action: 'Resume Mission', danger: true, showAgain: 'Resume Mission',
  }))) return
  const text = await prompt({ title: 'Resume at', label: 'Resume mission at waypoint#', value: String(startWaypoint(readField('lastautowp', v.key))), action: 'Resume', check: (t) => badWaypoint(t) })
  if (text === null) return
  const from = Number(text)
  const end = await ask<{ error?: unknown; canceled?: boolean }>((done) => <Progress v={v} from={from} onEnd={done} />)
  if (end.canceled) toast({ tone: 'caution', title: 'Resume Mission was stopped', text: 'What the vehicle was sent before that stands.' })
  else if (end.error !== undefined) await showError('Resume Mission', end.error)
  else toast({ tone: 'success', title: 'The mission was resumed', text: `From waypoint ${from}, in Auto` })
}

function Progress({ v, from, onEnd }: { v: VehicleInfo; from: number; onEnd(end: { error?: unknown; canceled?: boolean }): void }) {
  const [abort] = useState(() => new AbortController())
  const [step, setStep] = useState('')
  const [percent, setPercent] = useState(-1)
  const run = useEffectEvent(async () => {
    const vehicle = v.key, signal = abort.signal
    const steps = stepsOn(link, vehicle, {
      signal, onProgress: (p) => setPercent(p.percent),
      state: () => ({
        mode: readField<string>('mode', vehicle) ?? '', armed: readField<boolean>('armed', vehicle) ?? false,
        // above home, whatever the altitude shown is above
        alt: (fastRef(vehicle).current?.alt ?? readField('alt', vehicle) ?? 0) + (readField('altoffsethome', vehicle) ?? 0),
      }),
      told(s) {
        setStep(s)
        setPercent(-1)
      },
    })
    try {
      await resumeMission(steps, from, v.firmware === 'ArduCopter2')
      onEnd({})
    } catch (error) {
      onEnd(signal.aborted ? { canceled: true } : { error })
    }
  })
  useEffect(() => void run(), [])
  return <ProgressDialog title="Resume Mission" subtitle={`At waypoint ${from}`} percent={percent} text={step} onCancel={() => abort.abort()} />
}
