import './EmptyState.css'
import type { ReactNode } from 'react'
import { Icon, type IconName } from '../theme/Icon.tsx'
import { useT } from './text.ts'

/** What a page says when it has nothing to show, and what to do about it. */
export function EmptyState({ icon, title, children, actions }: { icon?: IconName; title: string; children?: ReactNode; actions?: ReactNode }) {
  const t = useT()
  return (
    <div className="empty">
      {icon && <Icon name={icon} size={32} />}
      <h2 className="h2" style={{ color: 'var(--t1)' }}>{t(title)}</h2>
      {children && <p>{t(children)}</p>}
      {actions && <div className="acts">{actions}</div>}
    </div>
  )
}
