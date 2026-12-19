import { createElement, type ComponentType } from 'react'
import { lazy } from '../../components/lazy.ts'
import { registerShellAction } from '../../shell/actions.ts'
import type { AppWindow } from '../../windows/registry.ts'
import { openFlyTab } from '../open-tab.ts'

const later = (load: () => Promise<{ default: ComponentType }>): ComponentType => {
  const View = lazy(load)
  return () => createElement(View)
}
const group = 'Swarm'
/** TP temp.Layout.cs "Swarm". None of them pops out: a swarm stops with its window. */
export const windows: AppWindow[] = [
  { id: 'formation', title: 'Formation', width: 'min(1120px, calc(100vw - 48px))', keywords: 'swarm leader offset', View: later(() => import('./Formation.tsx')), tool: { group, text: 'Fly several vehicles in formation' } },
  { id: 'followleader', title: 'Follow the Leader', width: 560, keywords: 'swarm path trail', View: later(() => import('./FollowLeader.tsx')), tool: { group, text: "Vehicles follow a leader's path" } },
  { id: 'followswarm', title: 'Follow Swarm', width: 960, keywords: 'waypoint leader ground master air master', View: later(() => import('./FollowSwarm.tsx')), tool: { group, text: 'Swarm control with a waypoint leader' } },
  { id: 'sequenceswarm', title: 'Sequence Swarm', width: 'min(1120px, calc(100vw - 48px))', keywords: 'layout editor show', View: later(() => import('./Sequence.tsx')), tool: { group, text: 'Edit a swarm sequence layout' } },
]
registerShellAction('swarm', () => openFlyTab('tabSwarm'))
