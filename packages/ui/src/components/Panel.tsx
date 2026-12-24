import './Panel.css'
import type { ComponentProps, ReactNode } from 'react'
import { IconButton } from './Button.tsx'
import { cx } from './cx.ts'
import { useT } from './text.ts'

export interface PanelProps extends Omit<ComponentProps<'section'>, 'title'> {
  title?: ReactNode
  /** at the right of the title bar */
  actions?: ReactNode
  /** gives the title bar a fold button; the caller keeps the state (see usePersisted) */
  collapsed?: boolean
  onCollapse?: (collapsed: boolean) => void
  /** square corners, for one that fills its side of the window */
  flat?: boolean
}
export function Panel({ title, actions, collapsed = false, onCollapse, flat, className, children, ...rest }: PanelProps) {
  const t = useT()
  const name = typeof title === 'string' ? title : 'panel'
  return (
    <section data-part="panel" className={cx('pn', flat && 'flat', collapsed && 'folded', className)} {...rest}>
      {(title !== undefined || onCollapse) && (
        <header className="ph" data-part="panel-title">
          <span className="ttl el">{t(title)}</span>
          {actions}
          {onCollapse && <IconButton icon={collapsed ? 'right' : 'down'} iconSize={14} label={`${collapsed ? 'Unfold' : 'Fold'} ${name}`} aria-expanded={!collapsed} onClick={() => onCollapse(!collapsed)} style={{ width: 24, height: 24 }} />}
        </header>
      )}
      {!collapsed && children}
    </section>
  )
}
