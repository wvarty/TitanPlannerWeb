import './plan.css'
import { Splitter } from '../components/Splitter.tsx'
import { IconButton } from '../components/index.ts'
import { ErrorBoundary } from '../shell/ErrorBoundary.tsx'
import { useShortcut } from '../shell/shortcuts.ts'
import { useSetting } from '../stores/index.ts'
import { editor, usePlanScreen } from './context.ts'
import { useDrawing } from './drawing.ts'
import { setGroup } from './edit.ts'
import { extensions } from './extensions.ts'
import { loadPlan, savePlan } from './files.ts'
import { deletePicked } from './map-menu.ts'
import { PlanBar } from './PlanBar.tsx'
import { corner, finishDrawing } from './PlanLayers.tsx'
import { PlanMap } from './PlanMap.tsx'
import { useProfile } from './TerrainProfile.tsx'
import { PlanSync } from './PlanSync.tsx'
import { PlanList } from './PlanList.tsx'
import { TouchPlan } from './TouchPlan.tsx'
import { useTouch } from '../stores/form.ts'
import { startPlan } from './state.ts'
import { readPlan, takePlan, writePlan } from './transfer.tsx'

/** Ctrl+Z takes the last corner back while a polygon is drawn. */
function undo(): void {
  const { corners } = useDrawing.getState()
  if (corners?.length) useDrawing.setState({ corners: corners.slice(0, -1) })
  else if (!corners) editor.undo()
}
/** Esc leaves what is going on, the innermost first. TP ProcessCmdKey, PolygonDrawing.cs. */
function escape(): void {
  const { pick, group, polygon } = usePlanScreen.getState()
  if (pick) pick.done(undefined)
  else if (useDrawing.getState().corners) finishDrawing()
  else if (useDrawing.getState().area) useDrawing.setState({ area: undefined })
  else if (group.size) setGroup(new Set())
  else if (polygon) {
    corner.now = undefined
    usePlanScreen.setState({ polygon: undefined })
  }
}
function Keys() {
  useShortcut('Ctrl+Z', 'Undo a change to the plan', undo)
  useShortcut('Ctrl+Y', 'Redo a change to the plan', () => editor.redo())
  useShortcut('Ctrl+Shift+Z', 'Redo a change to the plan', () => editor.redo())
  useShortcut('Ctrl+O', 'Load a plan from a file', () => void loadPlan())
  useShortcut('Ctrl+S', 'Save the plan to a file', () => void savePlan())
  useShortcut('Ctrl+M', 'Take the plan as the vehicle’s, without sending it', () => void takePlan())
  useShortcut('Ctrl+Shift+W', 'Write the plan to the vehicle', () => void writePlan())
  useShortcut('Ctrl+Shift+F', 'Write the mission fast', () => void writePlan('Fast'))
  useShortcut('Ctrl+Shift+R', 'Read the plan from the vehicle', () => void readPlan())
  useShortcut('Delete', 'Delete the waypoint or corner picked', () => deletePicked())
  useShortcut('Backspace', 'Delete the waypoint or corner picked', () => deletePicked())
  useShortcut('Escape', 'Leave what is being drawn or picked', escape)
  return null
}
function Panel() {
  const id = usePlanScreen((s) => s.panel)
  const panel = extensions.flatMap((x) => x.panels ?? []).find((p) => p.id === id)
  if (!panel) return null
  return (
    <aside className="pn plan-panel" style={{ width: panel.width ?? 360 }} aria-label={panel.title}>
      <div className="ph"><span className="ttl">{panel.title}</span><IconButton icon="x" label={`Close ${panel.title}`} onClick={() => usePlanScreen.setState({ panel: undefined })} /></div>
      <div className="inside"><ErrorBoundary name={panel.title}><panel.View /></ErrorBoundary></div>
    </aside>
  )
}

export default function Screen() {
  startPlan()
  const [docking] = useSetting('FP_docking', 'Bottom')
  const right = docking === 'Right'
  const profile = useProfile(), touch = useTouch()
  if (touch) return <div className="body plan"><PlanSync /><Keys /><TouchPlan profile={profile} /><Panel /></div>
  return (
    <div className="body plan">
      <PlanSync /><Keys />
      {/* the list takes half of the screen at most: the map keeps the rest */}
      <Splitter id={right ? 'plan_table_width' : 'plan_table_height'} direction={right ? 'across' : 'down'} sized="second" initial={right ? 400 : 300} min={right ? 300 : 222} minOther={right ? 420 : 240} most={(whole) => (right ? whole.width : whole.height) / 2} label="Size of the list">
        <div className="fx g6 plan-upper"><div className="pn grow"><PlanMap profile={profile} /></div><Panel /></div>
        <div className="pn plan-lower"><PlanBar profile={profile} /><PlanList /></div>
      </Splitter>
    </div>
  )
}
