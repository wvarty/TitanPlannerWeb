/** TP ConfigFrameType.cs: FRAME, before Copter 3.5. */
import { MAV_TYPE } from '@tpn/core/mavlink/generated/enums.ts'
import { Button, Card } from '../../../components/index.ts'
import { writeParam } from '../../../params/index.ts'
import { useParam, useSelectedVehicle } from '../../../stores/index.ts'
import { navigate } from '../../../shell/navigation.ts'
import { FrameDrawing, useFrame } from './frames.tsx'
import { About, LinkTo, SetupPage } from './parts.tsx'

const frames = [{ value: 1, name: 'X', about: 'Y6A too', type: 1 }, { value: 0, name: 'Plus', about: 'One arm forward', type: 0 }, { value: 3, name: 'H', about: 'Turns opposite to X', type: 3 }, { value: 2, name: 'V', about: 'Wider at the front', type: 2 },
  { value: 4, name: 'V-tail', about: 'Rear blows outward', type: 4 }, { value: 10, name: 'Y', about: 'Y6B', type: 10 }] as const
function Tile({ f, quad, on }: { f: (typeof frames)[number]; quad: number; on: boolean }) {
  const frame = useFrame(f.value === 10 ? 5 : quad, f.type)
  return <button type="button" className="pick" aria-pressed={on} aria-label={`${f.name}, ${f.about}`} onClick={() => void writeParam('FRAME', f.value)}><span className="art" aria-hidden><FrameDrawing frame={frame} label="" /></span><span className="n">{f.name}</span><small>{f.about}</small></button>
}
export default function FrameOld() {
  const now = useParam('FRAME')?.value, v = useSelectedVehicle()
  const frameClass = v?.type === MAV_TYPE.HEXAROTOR ? 2 : v?.type === MAV_TYPE.OCTOROTOR ? 3 : 1
  return (
    <SetupPage title="Frame Type">
      <About>How many motors there are, where they are and how they are numbered. Restart the flight controller after changing it.</About>
      <div className="tiles">{frames.map((f) => <Tile key={f.value} f={f} quad={[0, 1, 2, 3].includes(f.value) && frameClass !== 1 && f.value > 1 ? 1 : frameClass} on={now !== undefined && Math.round(now) === f.value} />)}</div>
      <Card title="Default settings">
        <About>ArduPilot keeps parameter files of complete vehicles. Download the one of yours, then load it on the Full Parameter List, which shows what differs before anything is written.</About>
        <div className="fx g10 wrap"><LinkTo href="https://github.com/ArduPilot/ardupilot/tree/master/Tools/Frame_params">Parameter files</LinkTo><Button onClick={() => navigate('config', 'full-params')}>Full Parameter List</Button></div>
      </Card>
    </SetupPage>
  )
}
