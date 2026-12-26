import { useEffect, useState, type ReactNode } from 'react'
import type { AppInfo } from '@tgcs/core/api/desktop.ts'
import { Button, Card, Checkbox, LinkButton, showError, showMessage } from '../components/index.ts'
import { checkForUpdate, devUpdates, update, useUpdate } from '../shell/platform.tsx'
import { desktop, useSetting } from '../stores/index.ts'
import { repository } from './links.ts'

export const releasesUrl = `${repository}/releases`
export const openPage = (url: string): void => void desktop.call('shell.openExternal', { url }).catch((e: unknown) => showError('The page was not opened', e))
let known: AppInfo | undefined
export function useAppInfo(): AppInfo | undefined {
  const [info, setInfo] = useState(known)
  useEffect(() => void desktop.call('app.info', {}).then((i) => setInfo((known = i)), () => undefined), [])
  return info
}
/** The version in use, the kind of updates wanted, and the new one when there is one. TP ConfigPlanner's update buttons, UpdateNotice.cs */
export function UpdatesCard({ title = <span className="cap">Updates</span> }: { title?: ReactNode }) {
  const info = useAppInfo()
  const [dev, setDev] = useSetting('beta_updates', devUpdates)
  const [atStart, setAtStart] = useSetting('update_at_start', true)
  const { check, checking } = useUpdate()
  const offered = check?.offered
  const look = () => void checkForUpdate().then((c) => { if (!c?.offered) void showMessage('Updates', `No update found.\n${c?.running ?? ''}`) }, (e: unknown) => showError('Updates', e))
  return (
    <Card>
      {title}
      <div className="col"><span className="n" style={{ fontWeight: 700 }}>{info?.version ?? '-'}</span><span className="s12 t2">{check?.running ?? (dev ? 'Development builds' : 'Releases')}</span></div>
      {offered && (
        <div className="col g6" role="status">
          <span className="bb">{offered.dev ? 'A new Dev build is available' : `TitanGCS ${offered.version} is available`}</span>
          {offered.changes.length > 0 && <><span className="s12 t2">{offered.changes.length === 1 ? 'Latest change' : 'Latest changes'}</span><ul className="s12">{offered.changes.map((c) => <li key={c}>{c}</li>)}</ul></>}
          <LinkButton className="s12" onClick={() => openPage(offered.page)}>See all changes</LinkButton>
        </div>
      )}
      <Checkbox checked={atStart} onChange={setAtStart}>Install updates on start</Checkbox>
      <Checkbox checked={dev} onChange={setDev}>Dev updates</Checkbox>
      <div className="fx g6 wrap">
        {offered && <Button variant="primary" onClick={() => void update()}>Update</Button>}
        <Button disabled={checking} onClick={look}>{checking ? 'Checking…' : 'Check for Updates'}</Button>
        <Button onClick={() => openPage(releasesUrl)}>See the Releases</Button>
      </div>
    </Card>
  )
}
