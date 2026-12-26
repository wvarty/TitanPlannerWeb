import { Activity, Suspense, useState, type ReactNode } from 'react'
import { ErrorBoundary } from '../shell/ErrorBoundary.tsx'
import { useArrive } from '../theme/motion.ts'
import { pluginTab } from '../plugins/parts.tsx'
import { flyTabs } from './tabs.tsx'

export const own = new Map(flyTabs.map((t) => [t.id, t]))
export const byId = { get: (id: string) => own.get(id) ?? pluginTab(id) }

/** The open tab's page. One that was open keeps its state, and does nothing until it is open again. */
export function Pages({ ids, open }: { ids: readonly string[]; open: string | undefined }): ReactNode {
  const [seen, setSeen] = useState<readonly string[]>([])
  if (open !== undefined && !seen.includes(open)) setSeen([...seen, open])
  const arrive = useArrive(open, open === undefined ? 0 : ids.indexOf(open), 'x')
  return seen.filter((id) => ids.includes(id)).map((id) => {
    const { View, label } = byId.get(id)!
    return (
      <Activity key={id} mode={id === open ? 'visible' : 'hidden'}>
        <div className="page" ref={id === open ? arrive : undefined} role="tabpanel" aria-label={label}><ErrorBoundary name={label}><Suspense fallback={null}><View /></Suspense></ErrorBoundary></div>
      </Activity>
    )
  })
}
