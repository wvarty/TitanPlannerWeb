import './Pad.css'
import { Icon } from '../theme/Icon.tsx'

/** What a key makes of the text. */
export function typed(text: string, key: string): string {
  if (key === 'back') return text.slice(0, -1)
  if (key === 'clear') return ''
  if (key === '-') return text.startsWith('-') ? text.slice(1) : `-${text}`
  if (key === '.') return text.includes('.') ? text : `${text === '' || text === '-' ? `${text}0` : text}.`
  return text.length >= 9 ? text : text === '0' ? key : text === '-0' ? `-${key}` : text + key
}

/** Number keys for a finger. The first key types over what was there: `fresh`, until something was typed. */
export function Pad({ text, fresh, onChange, point, minus }: { text: string; fresh: boolean; onChange(text: string): void; point?: boolean; minus?: boolean }) {
  const press = (key: string) => onChange(typed(fresh && key !== 'back' && key !== '-' ? '' : text, key))
  const last = point ? '.' : minus ? '-' : 'clear'
  return (
    <div className="keypad" role="group" aria-label="Number keys">
      {['1', '2', '3', '4', '5', '6', '7', '8', '9', last, '0', 'back'].map((k) => (
        <button key={k} type="button" aria-label={k === 'back' ? 'Delete' : k === '-' ? 'Minus' : undefined} onClick={() => press(k)}>
          {k === 'back' ? <Icon name="left" size={20} /> : k === 'clear' ? 'Clear' : k === '-' ? '±' : k}
        </button>
      ))}
    </div>
  )
}
