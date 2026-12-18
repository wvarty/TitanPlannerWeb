import { Button, Checkbox } from '../../../components/index.ts'
import { displayFlags, presets, useLayout, writeLayout, type Display, type DisplayFlag } from '../../../stores/display.ts'

/** "displayHWIDs" as "HW IDs". */
export const flagName = (flag: string): string => {
  const text = flag.replace(/^display/, '').replace(/([a-z\d])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
  return text.charAt(0).toUpperCase() + text.slice(1)
}
const groups: [string, (f: DisplayFlag) => boolean][] = [
  ['FLY Tabs', (f) => f.endsWith('Tab') || f === 'lockQuickView' || f === 'displayPreFlightTabEdit'],
  ['PLAN', (f) => /Menu$|AutoWp$|CheckHeight/.test(f)],
  ['Pages and Tools', () => true],
]
/** A layout of one's own. TP takes it from a custom.displayview file, which has to be written by hand. */
export default function LayoutEditor() {
  const { name, display } = useLayout()
  const set = (d: Display) => writeLayout({ name: 'Custom', display: d })
  const left = new Set<DisplayFlag>(displayFlags)
  return (
    <div className="col g16" style={{ padding: 16, maxHeight: '64vh', overflow: 'auto' }}>
      <div className="fx g8"><span className="grow t2 s12">{name === 'Custom' ? 'What is ticked is shown.' : `${name} is in use. A change here makes it your own.`}</span>
        <Button size="small" onClick={() => set(presets.Basic)}>As Basic</Button><Button size="small" onClick={() => set(presets.Advanced)}>As Advanced</Button></div>
      {groups.map(([title, member]) => {
        const flags = [...left].filter(member)
        for (const f of flags) left.delete(f)
        return (
          <section key={title} className="col g8"><h3 className="h3">{title}</h3>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
              {flags.map((f) => <Checkbox key={f} checked={display[f]} onChange={(on) => set({ ...display, [f]: on })}>{flagName(f)}</Checkbox>)}
            </div>
          </section>
        )
      })}
    </div>
  )
}
