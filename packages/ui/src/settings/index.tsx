import '../shell/PagedScreen.css'
import Planner from '../config/pages/planner/Planner.tsx'

/** The planner's own settings: TP's CONFIG > Planner, which by the maintainer has the button at the foot of the rail (F-66). */
export default function Settings() {
  return <div className="body paged"><section className="grow pageview" aria-label="TitanPlanner"><div className="scroll"><Planner /></div></section></div>
}
