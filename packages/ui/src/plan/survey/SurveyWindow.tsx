import './survey.css'
import { useEffect, useMemo, useRef, useState } from 'react'
import { covers, groundOn, latticeOver, postsOf, type Lattice } from '@tgcs/core/grid/terrain.ts'
import { saveFace, saveSimple, saveSurvey } from '@tgcs/core/grid/settings.ts'
import { faceOutline, writeFaceMap } from '@tgcs/core/grid/face-map.ts'
import type { LatLng } from '@tgcs/core/mission/geodesy.ts'
import { writeSurvey } from '@tgcs/core/mission/survey-file.ts'
import { missionSpeed } from '@tgcs/core/mission/survey-mission.ts'
import { cameraAngles } from '@tgcs/core/mission/survey.ts'
import { Button, Dialog, IconButton, Segmented, showMessage, toast } from '../../components/index.ts'
import { readParam, readUnits, useUnits, writeSetting } from '../../stores/index.ts'
import { plan, usePlan } from '../context.ts'
import { FaceCards, SimpleCards, spaced, SurveyCards } from './cards.tsx'
import { compute, missionOf, type Result } from './compute.ts'
import { changeSurvey, closeSurvey, openFile, saveFile, useSurvey, type Kind, type OpenSurvey } from './state.ts'
import { SurveyMap, type Shown } from './SurveyMap.tsx'

const KINDS: { value: Kind; label: string }[] = [{ value: 'survey', label: 'Survey' }, { value: 'simple', label: 'Simple Grid' }, { value: 'face', label: 'Face Map' }]
const TITLES: Record<Kind, string> = { survey: 'Survey (Grid)', simple: 'Simple Grid', face: 'Face Map' }
const TABS: Record<Kind, { value: string; label: string }[]> = {
  survey: [{ value: 'flight', label: 'Flight' }, { value: 'lines', label: 'Lines' }, { value: 'camera', label: 'Camera' }],
  simple: [],
  face: [{ value: 'flight', label: 'Face' }, { value: 'passes', label: 'Passes' }, { value: 'camera', label: 'Camera' }],
}
/** The ground under the area and the photos round it. It comes when it comes; until then there is none. */
function useGroundUnder(points: readonly LatLng[]) {
  const [known, setKnown] = useState<{ lattice: Lattice; heights: (number | undefined)[] }>()
  const asked = useRef<Lattice>(undefined)
  useEffect(() => {
    if (points.length === 0 || (asked.current && covers(asked.current, points))) return
    const lattice = latticeOver(points, 300)
    if (!lattice) return
    asked.current = lattice
    plan().ground(postsOf(lattice)).then((heights) => { if (asked.current === lattice) setKnown({ lattice, heights }) }, (e: unknown) => { console.warn('The terrain was not read', e) })
  }, [points])
  return useMemo(() => (known ? groundOn(known.lattice, known.heights) : () => undefined), [known])
}

function remember(open: OpenSurvey) {
  const units = readUnits()
  const kept = open.kind === 'survey' ? saveSurvey(spaced(open.survey, open.lens), units) : open.kind === 'simple' ? saveSimple(open.simple, units) : saveFace(open.face, units)
  for (const [key, value] of Object.entries(kept)) writeSetting(key, value)
}
const pages: Record<Kind, typeof SurveyCards> = { survey: SurveyCards, simple: SimpleCards, face: FaceCards }

export default function SurveyWindow() {
  const open = useSurvey((s) => s.open)
  return open ? <Window open={open} /> : null
}
function Window({ open }: { open: OpenSurvey }) {
  const p = usePlan()
  const units = useUnits()
  const { kind, area } = open
  const [tab, setTab] = useState('flight')
  const [shown, setShown] = useState<Shown>({ boundary: true, lines: true, waypoints: true })
  const ground = useGroundUnder(area)
  const { home } = p
  const frame = p.settings.altMode
  const feet = units.dist.multiplier !== 1
  const result = useMemo(() => compute(open, { home, frame, ground, feet }), [open, home, frame, ground, feet])
  const Cards = pages[kind]
  const tabs = TABS[kind]

  const load = async () => {
    const loaded = kind === 'simple' ? undefined : await openFile(kind)
    if (loaded) changeSurvey(loaded)
  }
  const save = () => {
    if (kind === 'simple') return
    remember(open)
    void saveFile(kind, kind === 'survey' ? writeSurvey(area, spaced(open.survey, open.lens), readUnits()) : writeFaceMap(area, open.face, readUnits()))
  }
  const accept = () => {
    try {
      const now = plan()
      const speed = missionSpeed((name) => readParam(name)?.value)
      const { items, jumps } = missionOf(open, result, { frame, home: now.home, rows: now.editor.rows.length, speedAfter: speed })
      now.undoGroup(() => {
        // the corners moved here are the polygon's too
        if (open.ref?.kind === 'polygon' && now.editor.polygon(open.ref.key)) now.editor.setPolygon(open.ref.key, area)
        if (jumps.length) now.addItems(jumps, 0)
        now.addItems(items)
      })
      remember(open)
      if (kind === 'survey' && open.survey.camera) {
        // for the photos' footprints on the FLY map
        const { across, along } = cameraAngles(open.lens, open.survey.forward)
        writeSetting('camera_fovh', Number(across.toFixed(2)))
        writeSetting('camera_fovv', Number(along.toFixed(2)))
      }
      closeSurvey()
      toast({ tone: 'success', title: `${TITLES[kind]}: ${items.length + jumps.length} rows added to the mission` })
    } catch (e) {
      void showMessage(TITLES[kind], e instanceof Error ? e.message : String(e))
    }
  }
  return (
    <div className="survey" style={{ display: 'contents' }}>
      <Dialog title={TITLES[kind]} width="min(1320px, calc(100vw - 32px))" onClose={closeSurvey} subtitle={
        <Segmented<Kind> value={kind} options={KINDS.map((k) => ({ ...k, disabled: k.value === 'face' && frame === 10 }))} label="Kind of survey" look="panel" onChange={(k) => { setTab('flight'); changeSurvey({ kind: k }) }} />
      } onKeyDown={(e) => {
        if (!(e.ctrlKey || e.metaKey) || kind === 'simple') return
        if (e.key === 'o') { e.preventDefault(); void load() }
        if (e.key === 's') { e.preventDefault(); save() }
      }}>
        <div className="survey-left">
          <SurveyMap area={area} closed={kind !== 'face' && !(kind === 'survey' && open.survey.pattern === 'corridor')} onArea={(a) => { changeSurvey({ area: a }) }} {...result} shown={shown} feet={feet} />
          {kind === 'face' && <SideView open={open} result={result} />}
          <div className="survey-stats" aria-label="What it comes to">
            {result.stats.map((s) => <div key={s.name} className={s.small ? 'stat small' : 'stat'} data-tip={s.hint}><b>{s.value}</b><span>{s.name}</span></div>)}
            {result.problem && <span className="yl b" role="status">{result.problem}</span>}
          </div>
        </div>
        <aside className="survey-side">
          {tabs.length > 0 && <div className="tabs-row"><Segmented value={tab} options={tabs} onChange={setTab} label="Settings" look="card" /></div>}
          <div className="cards" style={tabs.length ? undefined : { paddingTop: 12 }}>
            <Cards open={open} shown={shown} setShown={setShown} tab={tab} vehicle={p.vehicleClass} connected={p.vehicle !== undefined} />
          </div>
          <div className="foot">
            {kind !== 'simple' && <>
              <IconButton icon="folder" filled label={kind === 'survey' ? 'Open a survey kept in a file (Ctrl+O)' : 'Open a face map kept in a file (Ctrl+O)'} onClick={() => void load()} />
              <IconButton icon="save" filled label={kind === 'survey' ? 'Keep this survey in a file (Ctrl+S)' : 'Keep this face map in a file (Ctrl+S)'} onClick={save} />
            </>}
            <span className="grow" />
            <Button onClick={closeSurvey}>Cancel</Button>
            <span data-tip="Puts the survey's waypoints after those of the mission in PLAN"><Button variant="primary" disabled={result.problem !== undefined} onClick={accept}>Add to Mission</Button></span>
          </div>
        </aside>
      </Dialog>
    </div>
  )
}

/** The benches from the side, and the passes before them. */
function SideView({ open, result }: { open: OpenSurvey; result: Result }) {
  const line = faceOutline(open.face)
  const cameras = result.passes.map((q) => ({ x: q.inward, y: q.alt - open.face.toeHeight }))
  const all = [...line, ...cameras]
  const [left, right] = [Math.min(...all.map((q) => q.x)) - 2, Math.max(...all.map((q) => q.x)) + 2]
  const [low, high] = [Math.min(0, ...all.map((q) => q.y)) - 1, Math.max(...all.map((q) => q.y)) + 2]
  const scale = Math.min(200 / (right - left), 130 / (high - low))
  const at = (q: { x: number; y: number }): [number, number] => [(q.x - left) * scale, (high - q.y) * scale]
  return (
    <svg className="survey-profile" width={(right - left) * scale + 16} height={(high - low) * scale + 16} role="img" aria-label={`The face from the side: ${open.face.benches} benches, ${cameras.length} passes`}>
      <polyline points={line.map((q) => at(q).join(',')).join(' ')} fill="none" stroke="var(--ti)" strokeWidth={2} />
      {cameras.map((q, i) => <circle key={i} cx={at(q)[0]} cy={at(q)[1]} r={2.5} fill="var(--cy)" />)}
    </svg>
  )
}
