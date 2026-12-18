import { keysText, shortcutList } from './shortcut-list.ts'

export const ShortcutGrid = ({ columns }: { columns: number }) => (
  <div role="list" aria-label="Keyboard Shortcuts" style={{ display: 'grid', gridTemplateColumns: `repeat(auto-fill,minmax(max(220px,${100 / columns - 2}%),1fr))`, gap: '8px 16px' }}>
    {shortcutList.map((s) => (
      <div key={s.where + s.keys} role="listitem" className="fx g8" data-tip={s.where}>
        <span className="kbd" style={{ minWidth: 52, textAlign: 'center' }}>{keysText(s.keys)}</span>
        <span className="col" style={{ minWidth: 0 }}><span className="t2">{s.text}</span>{s.where !== 'Everywhere' && <span className="t3 s12">{s.where}</span>}</span>
      </div>
    ))}
  </div>
)
