import { useEffect, useRef, useState } from 'react'
import type { LogLine } from '@tgcs/core/api/desktop.ts'
import { Button, Checkbox, Field } from '../components/index.ts'
import { desktop } from '../stores/index.ts'

const KEPT = 2000
const time = (t: number) => new Date(t).toLocaleTimeString(undefined, { hour12: false })
const lineText = (l: LogLine) => `${time(l.time)} ${l.source}: ${l.text}`

/** What every process of the app writes, the newest at the bottom. TP shows its console window (Help.cs, showconsole). */
export default function Console() {
  const [lines, setLines] = useState<LogLine[]>([])
  const [find, setFind] = useState('')
  const [follow, setFollow] = useState(true)
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let waiting: LogLine[] = []
    const off = desktop.on('log', (l) => void waiting.push(l))
    void desktop.call('log.recent', {}).then(setLines, () => undefined)
    // a burst is drawn once
    const timer = setInterval(() => {
      if (!waiting.length) return
      const more = waiting
      waiting = []
      setLines((now) => [...now, ...more].slice(-KEPT))
    }, 200)
    return () => {
      off()
      clearInterval(timer)
    }
  }, [])
  const shown = lines.filter((l) => lineText(l).toLowerCase().includes(find.trim().toLowerCase()))
  useEffect(() => {
    if (follow) end.current?.scrollIntoView({ block: 'end' })
  }, [follow, shown.length])
  return (
    <div className="col g8" style={{ height: 460, padding: 12 }}>
      <div className="fx g8"><Field aria-label="Find in the console" icon="search" placeholder="Find" value={find} onChange={setFind} /><span className="grow" /><Checkbox checked={follow} onChange={setFollow}>Follow</Checkbox>
        <Button onClick={() => void desktop.call('clipboard.write', { text: shown.map(lineText).join('\n') })}>Copy</Button><Button onClick={() => setLines([])}>Clear</Button></div>
      <div role="log" aria-label="Console" tabIndex={0} className="card" style={{ flex: '1 1 0', minHeight: 0, overflow: 'auto', display: 'block', userSelect: 'text', font: '11.5px/1.55 ui-monospace,Menlo,Consolas,monospace', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
        {shown.map((l, i) => <div key={i} className={l.level === 'error' ? 'rd' : l.level === 'warning' ? 'yl' : 't2'}>{lineText(l)}</div>)}
        {!shown.length && <div className="t3">Nothing has been written.</div>}
        <div ref={end} />
      </div>
    </div>
  )
}
