import './Switch.css'
import { useT } from './text.ts'

export interface SwitchProps {
  checked: boolean
  onChange?: ((checked: boolean) => void) | undefined
  label: string
  disabled?: boolean
}
export function Switch({ checked, onChange, label, disabled }: SwitchProps) {
  const t = useT()
  return <button type="button" role="switch" className="sw" aria-checked={checked} aria-label={t(label)} disabled={disabled} onClick={() => onChange?.(!checked)}><i /></button>
}
