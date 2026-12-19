import { createElement, Suspense } from 'react'
import { lazy } from '../../components/lazy.ts'
import { createPortal } from 'react-dom'
import type { PlanEntry, PlanExtension } from '../context.ts'
import { startSurvey, useSurvey, type Kind } from './state.ts'

const Window = lazy(() => import('./SurveyWindow.tsx'))
const entry = (kind: Kind, label: string): PlanEntry => ({ id: `survey.${kind}`, label, icon: 'plan', in: ['polygon', 'advanced'], run: (p) => startSurvey(p, kind) })
// what is pressed in the window is not the PLAN map's, though React has it inside
const own = { onContextMenu: stop, onClick: stop, onDoubleClick: stop, onPointerDown: stop, onKeyDown: stop }
function stop(e: { stopPropagation(): void }) {
  e.stopPropagation()
}
function SurveyLayer() {
  const open = useSurvey((s) => s.open !== undefined)
  return open ? createPortal(<div style={{ display: 'contents' }} {...own}><Suspense fallback={null}>{createElement(Window)}</Suspense></div>, document.body) : null
}

export const plan: PlanExtension = {
  entries: [entry('survey', 'Survey (Grid)'), entry('simple', 'SimpleGrid'), entry('face', 'Face Map')],
  Layer: SurveyLayer,
}
