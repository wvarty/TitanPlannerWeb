/** Runs the user's warnings on the selected vehicle, whatever windows are open. TP WarningEngine.cs and MainV2.cs WarningEngine_WarningMessage. */
import type { flyExtrasMethods, WarningColors } from '../api/fly-extras.ts'
import type { Vehicle } from '../link/index.ts'
import { SI_UNITS, displayUnits } from '../util/units.ts'
import { parseWarnings, WarningEngine } from '../warnings/warnings.ts'
import type { FeatureFactory } from './feature.ts'

const EVERY = 250
type Methods = Pick<typeof flyExtrasMethods, 'warnings.configure' | 'warnings.colors'>

export const warnings: FeatureFactory<Methods> = (ctx) => {
  const engine = new WarningEngine()
  let units = SI_UNITS
  let of: Vehicle | undefined
  let shown: WarningColors = { colors: {} }

  const show = (next: WarningColors) => {
    if (JSON.stringify(next) === JSON.stringify(shown)) return
    shown = next
    ctx.emit('warningColors', shown)
  }
  const timer = setInterval(() => {
    const at = ctx.selected()
    const v = at?.[0].isOpen ? at[1] : undefined
    if (v !== of) engine.reset()
    of = v
    // nothing of a vehicle that has not been heard yet
    if (!v?.lastValidPacket) return show({ colors: {} })
    const cs = v.state
    const { say, colors } = engine.check((name) => cs[name as keyof typeof cs], units, Date.now())
    for (const text of say) {
      cs.options.speak?.(text)
      cs.messageHigh = text
    }
    show({ key: v.key, colors })
  }, EVERY)

  return {
    handlers: {
      'warnings.configure': ({ xml, ...u }) => {
        units = displayUnits(u)
        engine.list = xml.trim() ? parseWarnings(xml) : []
      },
      'warnings.colors': () => shown,
    },
    stop: () => clearInterval(timer),
  }
}
