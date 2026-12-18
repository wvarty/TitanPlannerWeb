import './Slider.css'
import type { CSSProperties } from 'react'

export interface SliderProps {
  value: number
  min: number
  max: number
  step?: number
  /** while it is dragged */
  onChange?: ((value: number) => void) | undefined
  /** when it is let go */
  onCommit?: ((value: number) => void) | undefined
  label: string
  disabled?: boolean
}
export function Slider({ value, min, max, step = 1, onChange, onCommit, label, disabled }: SliderProps) {
  const part = max > min ? Math.min(1, Math.max(0, (value - min) / (max - min))) : 0
  return (
    <input
      type="range" className="sld" aria-label={label} value={value} min={min} max={max} step={step} disabled={disabled}
      // the thumb's middle travels from 9 px to 9 px short of the end
      style={{ '--at': `calc(${part * 100}% + ${9 - part * 18}px)` } as CSSProperties}
      onChange={(e) => onChange?.(e.target.valueAsNumber)}
      onPointerUp={(e) => onCommit?.(e.currentTarget.valueAsNumber)} onKeyUp={(e) => /^(Arrow|Page|Home|End)/.test(e.key) && onCommit?.(e.currentTarget.valueAsNumber)}
    />
  )
}
