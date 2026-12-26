import { useEffect, useState } from 'react'
import { MAV_CMD, MSG_ID } from '@tgcs/core/mavlink/index.ts'
import type { CommandResult } from '@tgcs/core/api/link.ts'
import { Button, Combobox, Labeled, NumberField } from '../../components/index.ts'
import { withProgress } from '../../params/progress.tsx'
import { link, useSelectedVehicle } from '../../stores/index.ts'
import { NoVehicle } from '../NoVehicle.tsx'

const names = Object.keys(MSG_ID).sort()
const options = names.map((value) => ({ value, label: value }))

/** Sets how often the vehicle sends a message, or all of them, until it restarts. TP Controls/MessageIntervals.cs. */
export default function MessageIntervals() {
  const v = useSelectedVehicle()
  return v ? <Intervals key={v.key} vehicle={v.key} /> : <NoVehicle />
}
function Intervals({ vehicle }: { vehicle: string }) {
  const [message, setMessage] = useState('ATTITUDE')
  const [hz, setHz] = useState(10)
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<{ text: string; bad?: boolean }>()
  const [rate, setRate] = useState<number>()
  const id = (MSG_ID as Record<string, number>)[message]

  useEffect(() => {
    let gone = false
    const look = async () => {
      const list = await link.call('inspector.rates', { vehicle }).catch(() => [])
      if (!gone) setRate(list.find((r) => r.msgid === id)?.hz ?? 0)
    }
    void look()
    const timer = setInterval(() => void look(), 1000)
    return () => {
      gone = true
      clearInterval(timer)
    }
  }, [vehicle, id])

  // microseconds; 0 is the vehicle's own rate
  const ask = (msgid: number, requireAck: boolean): Promise<CommandResult> => link.call('vehicle.command', { vehicle, command: MAV_CMD.SET_MESSAGE_INTERVAL, params: [msgid, hz > 0 ? 1e6 / hz : 0, 0, 0, 0, 0, 0], requireAck })
  const rateText = hz > 0 ? `${hz} times a second` : 'as often as the vehicle does by itself'
  const run = async (work: () => Promise<{ text: string; bad?: boolean }>) => {
    setBusy(true)
    setSaid({ text: 'Setting' })
    setSaid(await work().catch((e: unknown) => ({ text: e instanceof Error ? e.message : String(e), bad: true })))
    setBusy(false)
  }
  const one = () => run(async () => {
    const r = await ask(id!, true)
    return r.outcome === 'accepted' ? { text: `${message} ${rateText}` }
      : { text: r.outcome === 'timeout' ? 'The vehicle did not answer' : `The vehicle doesn't send ${message}: ${r.text}`, bad: true }
  })
  const all = () => run(() => withProgress('Message Intervals', async (signal, progress) => {
    for (const [i, name] of names.entries()) {
      if (signal.aborted) return { text: `Canceled after ${i} of ${names.length}` }
      progress({ percent: (i * 100) / names.length, text: name })
      await ask(MSG_ID[name as keyof typeof MSG_ID], false)
      // not to flood a slow link
      if (i % 5 === 4) await new Promise((done) => setTimeout(done, 20))
    }
    return { text: `All are asked for ${rateText}` }
  }))
  return (
    <div className="col g12">
      <Labeled label="Message"><Combobox label="Message" value={message} options={options} onChange={setMessage} allow={(t) => t in MSG_ID} width={280} /></Labeled>
      <Labeled label="Times a second"><NumberField aria-label="Times a second" value={hz} onChange={setHz} min={0} max={200} step={1} decimals={0} unit="Hz" width={130} /></Labeled>
      <p className="s12 t2" data-testid="rate">{rate === undefined ? '' : `It comes ${rate.toFixed(1)} times a second now`}</p>
      <div className="fx g8">
        <Button variant="primary" busy={busy} disabled={id === undefined} onClick={() => void one()}>Set</Button>
        <Button disabled={busy} onClick={() => void all()}>Set for all</Button>
        <span className={`s12 ${said?.bad ? 'rd' : 't2'}`} role="status">{said?.text}</span>
      </div>
    </div>
  )
}
