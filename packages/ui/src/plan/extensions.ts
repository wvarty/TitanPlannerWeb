import { pluginPlanEntries } from '../plugins/plan.ts'
import type { PlanEntry, PlanExtension } from './context.ts'

const found = import.meta.glob<{ plan: PlanExtension }>(['./survey/*.plan.{ts,tsx}', './autoland/*.plan.{ts,tsx}', './generators/*.plan.{ts,tsx}', './tools/*.plan.{ts,tsx}'], { eager: true })
/** The parts that join the PLAN screen: context.ts says how. */
export const extensions: readonly PlanExtension[] = Object.values(found).map((m) => m.plan)
export const entriesIn = (place: PlanEntry['in'][number]): PlanEntry[] => [...extensions.flatMap((x) => x.entries ?? []).filter((e) => e.in.includes(place)), ...(place === 'advanced' ? pluginPlanEntries() : [])]
