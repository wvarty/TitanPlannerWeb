/** Auto Analysis: a log checked for common problems. TP LogAnalyzer/ and Utilities/LogAnalyzer.cs. */
import './analysis.css'
import { useEffect, useState } from 'react'
import type { AnalysisStatus, LogAnalysis } from '@tgcs/core/api/services-logs.ts'
import { Button, cx, EmptyState, ProgressBar, showError, toast } from '../components/index.ts'
import { desktop, services } from '../stores/index.ts'
import { browseLog, chooseLog, fileName } from './open.tsx'
import { useOpenLog } from './use-log.ts'

const looks: Record<AnalysisStatus, readonly [string, string]> = { GOOD: ['gn', 'Good'], WARN: ['yl', 'Warning'], FAIL: ['rd', 'Failed'], NA: ['t3', 'Not in the log'], UNKNOWN: ['t3', 'Unknown'] }
export default function Analysis() {
  const [path, setPath] = useState<string>()
  const opening = useOpenLog(path)
  const id = opening.state === 'open' ? opening.info.id : undefined
  const [result, setResult] = useState<LogAnalysis>()
  const [error, setError] = useState('')
  const [percent, setPercent] = useState(0)
  useEffect(() => {
    setResult(undefined)
    setError('')
    if (id === undefined) return
    const stop = new AbortController()
    services.call('logs.analyze', { id }, { signal: stop.signal, onProgress: (p) => setPercent(p.percent) }).then((r) => !stop.signal.aborted && setResult(r), (e: unknown) => !stop.signal.aborted && setError(e instanceof Error ? e.message : String(e)))
    return () => stop.abort()
  }, [id])
  const save = async () => {
    try {
      const done = await desktop.call('file.save', { title: 'Save the analysis', name: `${fileName(path!)}.txt`, filters: [{ name: 'Text', extensions: ['txt'] }], text: result!.text })
      if (done) toast({ tone: 'success', title: 'Saved', text: done.path })
    } catch (e) {
      await showError('Auto Analysis', e)
    }
  }
  const problem = opening.state === 'failed' ? opening.error : error
  return (
    <div className="col g10 la">
      <div className="fx g8">
        <Button size="small" variant="primary" onClick={() => void chooseLog('Auto Analysis', [{ name: 'Dataflash logs', extensions: ['bin', 'log'] }]).then((p) => p && setPath(p))}>Open Log</Button>
        <span className="t2 s12 el grow">{path && fileName(path)}</span>
        <Button size="small" disabled={!path} onClick={() => path && browseLog(path)}>View Log</Button>
        <Button size="small" disabled={!result} onClick={() => void save()}>Save the report</Button>
      </div>
      {result ? (
        <div className="grow la-scroll col g12">
          <dl className="la-facts">{result.facts.filter((f) => f.value.trim()).map((f) => <div key={f.name}><dt className="t2 s12">{f.name}</dt><dd className="b">{f.value}</dd></div>)}</dl>
          <div role="table" aria-label="Tests">{result.tests.map((t) => (
            <div key={t.name} role="row" className="la-test"><span role="cell" className={cx('b', looks[t.status][0])}>{looks[t.status][1]}</span><span role="cell" className="b">{t.name}</span><span role="cell" className="t2 msg">{t.message}</span></div>
          ))}</div>
        </div>
      ) : path && !problem ? <ProgressBar value={opening.state === 'opening' ? opening.percent : percent} label="Checking the log" /> : (
        <div className="grow lb none"><EmptyState icon={problem ? 'warn' : 'folder'} title={problem ? 'It could not be checked' : 'No log is open'}>{problem || 'Open a dataflash log to have it checked for common problems: vibration, compass, power, motors, GPS.'}</EmptyState></div>
      )}
    </div>
  )
}
