import './status.css'
import Inspector from '../fly/inspector/index.tsx'
import { showWindow } from './WindowHost.tsx'

export const showInspector = (): void => showWindow('inspector')
/** The inspector's tab as a window, which gives it the height a tab has from its pane. */
export default function InspectorWindow() {
  return <div className="col inspector-window"><Inspector /></div>
}
