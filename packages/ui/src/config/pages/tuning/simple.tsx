import './tuning.css'
import { shownSimple, simpleWrites } from '@tgcs/core/tuning/simple.ts'
import { Card, cx, formatNumber, Slider } from '../../../components/index.ts'
import { useSelectedKey } from '../../../stores/index.ts'
import { Foot } from './controls.tsx'
import { useChanges } from './use-changes.ts'

const part = (v: number, from: number, to: number) => `${Math.max(0, Math.min(1, (v - from) / (to - from || 1))) * 100}%`
function Simple() {
  const w = useChanges()
  const items = shownSimple(w.params, w.meta)
  return (
    <div className="tn">
      <div className="tn-main">
        <div className="tn-body">
          <h1 className="h1">Basic Tuning</h1>
          <p className="t2">{items.length > 0 ? 'A slider sets the gains that go with it too, over any you or Autotune have tuned.' : 'This vehicle has none of these settings. Extended Tuning has the ones it has.'}</p>
          <div className="tn-simple">
            {items.map(({ item, least, most, step, decimals }) => {
              const value = w.value(item.name)!, sets = simpleWrites(item, value, w.params)
              const changed = sets.some(([n]) => w.changes.has(n)), failed = sets.filter(([n]) => w.failed.has(n))
              return (
                <Card key={item.name} aria-label={item.title}>
                  <div className="fx g8"><span className="h2 grow">{item.title}</span><span className={cx('n s20', changed && 'gn')}>{formatNumber(Number(value.toPrecision(5)), decimals)}</span></div>
                  <p className="t2">{item.description}</p>
                  <Slider label={item.title} value={value} min={least} max={most} step={step} onChange={(v) => w.set(simpleWrites(item, v, w.params))} />
                  <div className="usual" data-tip={`Usually ${item.min} to ${item.max}`}><i style={{ left: part(item.min, least, most), right: `calc(100% - ${part(item.max, least, most)})` }} /></div>
                  <div className="fx s12 t2" style={{ justifyContent: 'space-between' }}><span>{item.ends[0]}</span><span className="el t3">{sets.map(([n]) => n).join(', ')}</span><span>{item.ends[1]}</span></div>
                  {failed.map(([n]) => <p key={n} className="rd" role="alert">{n} was not written: {w.failed.get(n)}</p>)}
                </Card>
              )
            })}
          </div>
        </div>
        {items.length > 0 && <Foot waiting={w} onWrite={() => void w.write()} onRefresh={() => void w.refresh(items.flatMap((i) => simpleWrites(i.item, 0, w.params).map(([n]) => n)))} />}
      </div>
    </div>
  )
}
/** A copter's Basic Tuning. TP ConfigSimplePids.cs. */
export const SimpleTuning = () => <Simple key={useSelectedKey()} />
