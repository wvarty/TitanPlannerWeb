import { useState } from 'react'
import { pipelineSource } from '@tgcs/core/camera/stream.ts'
import { Button, Dialog, Field, Labeled, Select, showError } from '../components/index.ts'
import { writeSetting } from '../stores/settings.ts'
import { STREAM, streams, useCameras } from './gimbal.ts'
import { startVideo } from './store.ts'

/** TP Controls/VideoStreamSelector.cs */
export function StreamSelector({ onClose }: { onClose: () => void }) {
  const list = streams(useCameras())
  const [chosen, setChosen] = useState<number>()
  const [text, setText] = useState('')
  const stream = chosen === undefined ? undefined : list[chosen]?.stream
  const connect = (): void => {
    // a text that was changed counts, else the stream itself
    const same = stream && text === stream.pipeline
    if (same) writeSetting(STREAM, stream.uri)
    startVideo('gimbal', same && stream.source ? stream.source : pipelineSource(text), same ? stream.name : undefined).then(onClose, (e: unknown) => void showError('The video didn’t start', e))
  }
  return (
    <Dialog title="Video Stream" width={560} onClose={onClose} footer={<Button variant="primary" disabled={!text.trim()} onClick={connect}>Connect</Button>}>
      <div className="col g8">
        <Labeled label="Camera’s stream">
          <Select value={chosen} options={list.map((s, i) => ({ value: i, label: `${s.stream.name || `Stream ${s.stream.id}`}${s.model ? ` (${s.model})` : ''}` }))} placeholder={list.length ? 'Choose a stream' : 'It reports none'}
            disabled={!list.length} onChange={(i) => { setChosen(i); setText(list[i]!.stream.pipeline) }} width="100%" />
        </Labeled>
        <Labeled label="GStreamer pipeline"><Field value={text} onChange={setText} placeholder="rtspsrc location=rtsp://… ! … ! appsink name=outsink" /></Labeled>
      </div>
    </Dialog>
  )
}
