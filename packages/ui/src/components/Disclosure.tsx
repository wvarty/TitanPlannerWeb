import './Disclosure.css'
import { useId, useState, type ReactNode } from 'react'
import { Icon } from '../theme/Icon.tsx'
import { Fold } from './Fold.tsx'
import { useT } from './text.ts'

export interface DisclosureProps {
  title: ReactNode
  children: ReactNode
  defaultOpen?: boolean
  /** with `onToggle`, the caller keeps the state */
  open?: boolean
  onToggle?: (open: boolean) => void
}
/** A heading that folds what is under it. */
export function Disclosure({ title, children, defaultOpen = false, open, onToggle }: DisclosureProps) {
  const t = useT()
  const id = useId()
  const [own, setOwn] = useState(defaultOpen)
  const shown = open ?? own
  return (
    <div className="col">
      <button type="button" className="dsc" aria-expanded={shown} aria-controls={id} onClick={() => (onToggle ?? setOwn)(!shown)}><Icon name="right" size={14} />{t(title)}</button>
      <Fold open={shown} id={id}>{children}</Fold>
    </div>
  )
}
