import { useState } from 'react'
import { Disclosure, Field } from '../components/index.ts'
import text from './licenses.json?raw'

const licenses = JSON.parse(text) as { name: string; version: string; license: string; text: string }[]

/** The packages that come with the app. The list is written by tools/licenses/generate.ts. */
export default function Licenses() {
  const [find, setFind] = useState('')
  const shown = licenses.filter((l) => l.name.includes(find.trim().toLowerCase()))
  return (
    <div className="col g8" style={{ height: 480, padding: 12 }}>
      <p className="t2">Titan Planner is free software under the GNU General Public License, version 3. It comes with no warranty. It is built on Mission Planner and on these packages.</p>
      <Field aria-label="Find a package" icon="search" placeholder="Find a package" value={find} onChange={setFind} />
      <div className="col g4" style={{ flex: '1 1 0', minHeight: 0, overflow: 'auto' }}>
        {shown.map((l) => (
          <Disclosure key={l.name + l.version} title={<span className="fx g8"><span>{l.name}</span><span className="t3 s12">{l.version}, {l.license}</span></span>}>
            <pre className="s12 t2" style={{ whiteSpace: 'pre-wrap', userSelect: 'text', margin: 0 }}>{l.text || `Under ${l.license}; the package has no text of it.`}</pre>
          </Disclosure>
        ))}
      </div>
    </div>
  )
}
