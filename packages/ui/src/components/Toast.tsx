import './Toast.css'
import { useLayoutEffect, useRef } from 'react'
import { Icon } from '../theme/Icon.tsx'
import { LinkButton } from './Button.tsx'
import { dismissToast, useToasts, type ShownToast } from './toasts.ts'

const looks = { info: ['eye', 'cy'], success: ['check', 'gn'], caution: ['warn', 'yl'], error: ['warn', 'rd'] } as const

export function Toast({ toast: { id, tone = 'info', title, text, action } }: { toast: ShownToast }) {
  const [icon, color] = looks[tone]
  return (
    <div className="toast" role={tone === 'error' ? 'alert' : 'status'}>
      <Icon name={icon} size={18} className={color} />
      <div className="col"><span className="ttl">{title}</span>{text && <span className="s12 t2">{text}</span>}</div>
      {action && (
        <LinkButton className="s12" style={{ marginLeft: 10 }} onClick={() => {
          action.run()
          dismissToast(id)
        }}>{action.label}</LinkButton>
      )}
    </div>
  )
}
/** Rendered once, by the app. */
export function ToastHost() {
  const toasts = useToasts((s) => s.toasts)
  const el = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    // again for each: the last thing shown is on top, above a window opened meanwhile
    const box = el.current
    if (!box) return
    if (box.matches(':popover-open')) box.hidePopover()
    if (toasts.length) box.showPopover()
  }, [toasts])
  return <div className="toasts" ref={el} popover="manual">{toasts.map((t) => <Toast key={t.id} toast={t} />)}</div>
}
