import { useId, type ReactNode } from 'react'
import { Checkbox, KeyValue, NumberField, Select } from '../../components/index.ts'
import { useSetting } from '../../stores/index.ts'

const Section = ({ title, text, children }: { title: string; text: string; children: ReactNode }) => {
  const id = useId()
  return <section className="col g6" aria-labelledby={id}><h3 className="b" id={id} style={{ margin: 0 }}>{title}</h3><p className="s12 t2">{text}</p>{children}</section>
}
function Num({ label, setting, fallback, unit, tip, ...range }: { label: string; setting: string; fallback: number; unit: string; tip?: string; min: number; max: number; step: number; decimals: number; disabled?: boolean }) {
  const [value, set] = useSetting(setting, fallback)
  return <div title={tip}><KeyValue name={label}><NumberField value={value} onChange={set} unit={unit} width={120} aria-label={label} {...range} /></KeyValue></div>
}
function Check({ label, setting }: { label: string; setting: string }) {
  const [on, set] = useSetting(setting, false)
  return <Checkbox checked={on} onChange={set}>{label}</Checkbox>
}

/** Terrain colors, radio line of sight and battery range on the maps. A change shows at once. TP Controls/PropagationSettings.cs */
export default function Propagation() {
  const [clearance, setClearance] = useSetting('Propagation_Elemap', false)
  const [height, setHeight] = useSetting('Propagation_Termap', false)
  const [cell, setCell] = useSetting('Propagation_Resolution', 4)
  const [step, setStep] = useSetting('Propagation_Rotational', 1)
  const [band, setBand] = useSetting('Propagation_Setalt', false)
  const name = useId()
  const mode = clearance ? 'clearance' : height ? 'height' : 'off'
  return (
    <div className="col g16">
      <Section title="Terrain Colors" text="Colors the ground around the vehicle.">
        <div className="col g4" role="radiogroup" aria-label="Terrain colors">
          {([['off', 'Off'], ['clearance', 'Height above the ground (the vehicle’s clearance)'], ['height', 'Height of the ground (above sea level)']] as const).map(([value, label]) => (
            <label key={value} className="fx g8"><input type="radio" name={name} checked={mode === value} onChange={() => {
              setClearance(value === 'clearance')
              setHeight(value === 'height')
            }} />{label}</label>
          ))}
        </div>
        <div title="Smaller cells are finer and slower."><KeyValue name="Cell size">
          <Select label="Cell size" value={cell} onChange={setCell} width={120} options={[2, 4, 6, 8, 10].map((v) => ({ value: v, label: `${v} px` }))} />
        </KeyValue></div>
        <Checkbox checked={band} onChange={setBand}>Color only between these altitudes</Checkbox>
        <Num label="Lowest" setting="Propagation_Minalt" fallback={100} unit="m" min={-500} max={9000} step={10} decimals={0} disabled={!band} />
        <Num label="Highest" setting="Propagation_Maxalt" fallback={400} unit="m" min={-500} max={9000} step={10} decimals={0} disabled={!band} />
        <Check label="Show the color scale" setting="Propagation_ShowScale" />
      </Section>
      <Section title="RF Coverage" text="Where the vehicle can see the ground antenna at home, by line of sight, at the height it is at now.">
        <Check label="Show the RF coverage" setting="Propagation_RFmap" />
        <Num label="Antenna height" setting="Propagation_Height" fallback={2} unit="m" min={0} max={2000} step={0.1} decimals={1} />
        <Num label="Range" setting="Propagation_Range" fallback={2} unit="km" min={0.1} max={100} step={0.5} decimals={1} />
        <Num label="Clearance" setting="Propagation_Clearance" fallback={5} unit="m" min={0} max={2000} step={1} decimals={1} tip="Height the line of sight must clear the ground by. Also the top of the clearance colors." />
        <div title="Degrees between the directions looked in. Smaller steps are finer and slower."><KeyValue name="Azimuth step">
          <Select label="Azimuth step" value={step} onChange={setStep} width={120} options={[0.5, 1, 2, 5, 10].map((v) => ({ value: v, label: `${v}°` }))} />
        </KeyValue></div>
      </Section>
      <Section title="Range Left" text="Rings at the distance the battery has left.">
        <Check label="Around home" setting="Propagation_home_kmleft" />
        <Check label="Around the vehicle" setting="Propagation_drone_kmleft" />
        <Num label="Margin ring (0 to 1)" setting="Propagation_Tolerance" fallback={0.8} unit="" min={0} max={1} step={0.05} decimals={2} tip="A second ring, this share of the range in. 0 for none." />
      </Section>
    </div>
  )
}
