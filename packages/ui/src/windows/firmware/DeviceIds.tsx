/** What sensor IDs say. TP temp.cs, ExtLibs/Utilities/Device.cs. */
import { addressOf, busOf, typeOf } from '@tgcs/core/setup/device-id.ts'
import { useState } from 'react'

/** What an ID is depends on the kind of sensor: each has numbers of its own. */
const kinds = [['Compass', 'COMPASS_DEV_ID'], ['Accelerometer or gyro', 'INS_ACC_ID'], ['Barometer', 'BARO1_DEVID'], ['Airspeed', 'ARSPD_DEVID']] as const
const parse = (text: string): { text: string; id: number | undefined }[] => text.split(/[\s,;]+/).filter(Boolean).map((t) => {
  const id = /^(0x[0-9a-f]+|-?\d+)$/i.test(t) ? Number(t) : NaN
  // a parameter file can have one as a negative number
  return { text: t, id: id >= -0x80000000 && id <= 0xffffffff ? id >>> 0 : undefined }
})

export default function DeviceIds() {
  const [text, setText] = useState('')
  const ids = parse(text)
  return (
    <div className="col g12" style={{ padding: 14 }}>
      <label className="col g4"><span className="cap">The ID, or several one to a line</span>
        <textarea className="fld" style={{ height: 84, padding: 10, width: '100%', resize: 'vertical', fontFamily: 'inherit' }} value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} data-autofocus /></label>
      <div className="col g8" aria-live="polite">
        {ids.map(({ text: t, id }, i) => id === undefined
          ? <div key={i} className="yl">{`${t} is not a device ID.`}</div>
          : <section key={i} className="card" aria-label={t}>
            <div className="fx g12 wrap"><span className="b">{t}</span><span className="t2">{[busOf(id) || 'Unknown bus', addressOf(id) && `address ${addressOf(id)}`].filter(Boolean).join(', ')}</span></div>
            {kinds.map(([name, param]) => <div key={name} className="fx g8 s12"><span className="t2" style={{ width: 150 }}>{name}</span><span>{typeOf(param, id)}</span></div>)}
          </section>)}
      </div>
    </div>
  )
}
