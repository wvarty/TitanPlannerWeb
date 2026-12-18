import type { PlanExtension } from '../context.ts'
import { AutolandLayer } from './AutolandLayer.tsx'
import { AutolandPanel } from './AutolandPanel.tsx'
import { clickMap, insert, owns, PANEL, pickRow } from './state.ts'

export const plan: PlanExtension = {
  entries: [{ id: 'autoland', label: 'Fixed Wing Autoland', icon: 'land', in: ['insert', 'map'], run: insert }],
  panels: [{ id: PANEL, title: 'Fixed Wing Autoland', View: AutolandPanel, width: 300 }],
  Layer: AutolandLayer, ownsRow: owns, onRowPicked: pickRow, onMapClick: clickMap,
}
