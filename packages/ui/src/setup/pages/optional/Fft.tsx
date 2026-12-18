/** TP ConfigFFT.cs. */
import { Button, Card } from '../../../components/index.ts'
import { useMeta, writeParam } from '../../../params/index.ts'
import { useParam, useParams } from '../../../stores/index.ts'
import { appWindows } from '../../../windows/registry.ts'
import { showWindow } from '../../../windows/WindowHost.tsx'
import { ParamRow, SetupPage } from '../mandatory/parts.tsx'
import { Missing, NeedsReboot } from './parts.tsx'
import { whole } from './slots.ts'

const CLASHES = /(fast|raw).?imu|imu.?(fast|raw)/i
const GRAPHS = [
  ['fft', 'Frequencies', 'After a flight, open its log: a graph for each gyro and accelerometer of how strong each frequency is.', 'FFT'],
  ['spectrogram', 'Frequencies over the flight', 'The same as a picture over time, to see which go up and down with the throttle.', 'Spectrogram'],
] as const

export default function Fft() {
  const params = useParams(), meta = useMeta(), logged = useParam('LOG_BITMASK')
  const bits = meta('LOG_BITMASK')?.bitmask?.all.filter((b) => CLASHES.test(b.name)).reduce((a, b) => a + 2 ** b.value, 0) ?? 0
  const mask = BigInt(Math.round(logged?.value ?? 0)), clash = mask & BigInt(bits)
  return (
    <SetupPage title="FFT Setup">
      <div className="opt-page col g12">
        {!params.has('INS_LOG_BAT_CNT') && <Missing>This vehicle's firmware can't record batches of IMU samples. A log with raw IMU data shows the frequencies too.</Missing>}
        <div className="cards">
          {params.has('INS_LOG_BAT_CNT') && (
            <Card title="What is recorded">
              <ParamRow title="IMUs" of="INS_LOG_BAT_MASK" />
              <ParamRow title="Samples in a batch" of="INS_LOG_BAT_CNT" min={0} max={4096} step={32} />
              <ParamRow title="How they are taken" of="INS_LOG_BAT_OPT" />
            </Card>
          )}
          {params.has('INS_LOG_BAT_CNT') && <Card title="The rest of the log"><ParamRow title="What else is recorded" of="LOG_BITMASK" /></Card>}
          {clash !== 0n && whole(params, 'INS_LOG_BAT_MASK') !== 0 && (
            <Card title="The log is too full for batches">
              <p className="about yl">Fast or raw IMU data is recorded as well, which leaves no room for them.</p>
              <div className="fx"><Button onClick={() => void writeParam('LOG_BITMASK', Number(mask - clash))}>Turn It Off</Button></div>
            </Card>
          )}
          {GRAPHS.filter(([id]) => appWindows.some((w) => w.id === id)).map(([id, title, text, press]) => (
            <Card key={id} title={title}><p className="about">{text}</p><div className="fx"><Button onClick={() => showWindow(id)}>{press}</Button></div></Card>
          ))}
        </div>
        <NeedsReboot names={(n) => n.startsWith('INS_LOG_BAT_')}>The flight controller only sets up the batches as it starts.</NeedsReboot>
      </div>
    </SetupPage>
  )
}
