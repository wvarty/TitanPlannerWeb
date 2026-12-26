import './PagedScreen.css'
import { Activity, Suspense, useEffect, useRef, useState, type ComponentType } from 'react'
import { EmptyState, Field, Fold, Icon, IconButton } from '../components/index.ts'
import { useArrive, useGlide } from '../theme/motion.ts'
import { useT } from '../components/text.ts'
import { preload } from '../components/lazy.ts'
import { cx } from '../components/cx.ts'
import { useDisplay, type Display, type DisplayFlag } from '../stores/display.ts'
import { useLinks, useParams, useSelectedVehicle } from '../stores/index.ts'
import { parseSetting, readSetting, useSettingsFrom, writeSetting } from '../stores/settings.ts'
import { useForm } from '../stores/form.ts'
import { useTouchState } from './touch/state.ts'
import { ErrorBoundary } from './ErrorBoundary.tsx'
import { usePage, type Screen } from './navigation.ts'

/** What a page may ask before it is offered. TP InitialSetup.cs and SoftwareConfig.cs HardwareConfig_Load. */
export interface PageContext {
  connected: boolean
  /** every parameter has come */
  params: ReadonlyMap<string, { readonly value: number }>
  /** TP's firmware name: ArduCopter2, ArduPlane, ArduRover, ArduSub, ArduTracker... */
  firmware: string | undefined
}
/** One page at the left of SETUP or CONFIG. A file `pages/<name>.page.ts` exporting `pages: Page[]` is found by itself; View should be lazy. */
export interface Page {
  id: string
  title: string
  /** the section it is listed under; without one it stands by itself */
  section?: string | undefined
  /** its place: pages are listed by it, and a section stands where its first page does */
  order: number
  View: ComponentType
  /** 'vehicle' (the default): greyed until one is connected and its parameters have come; 'link': until one is connected; 'none': always usable; 'no vehicle': only while none is */
  needs?: 'vehicle' | 'link' | 'none' | 'no vehicle'
  /** false leaves it out of the list, such as a copter's page for a plane */
  shown?: (c: PageContext) => boolean
  /** the layout's flag for it (stores/display.ts): a layout without it leaves the page out */
  display?: DisplayFlag
  /** other words, and the parameters on it, that Search everything finds it by */
  keywords?: string
}

/** TP's name of the setting: "MenuOpen_ConfigMandatory" for Hardware, which is its Mandatory Hardware, "MenuOpen_ConfigOptional" */
const keyOf = (section: string) => `MenuOpen_Config${section === 'Hardware' ? 'Mandatory' : section.replace(/ Hardware$/, '').replace(/ /g, '')}`
export function usePageContext(): PageContext {
  const vehicle = useSelectedVehicle()
  const connected = useLinks((s) => vehicle !== undefined && ['open', 'playback'].includes(s.links[vehicle.linkId]?.state ?? ''))
  const params = useParams()
  return { connected, params, firmware: vehicle?.firmware }
}
/** Whether the page is listed at all: by the layout, and by what is connected. */
export const isShown = (p: Page, c: PageContext, display: Display): boolean => (p.display === undefined || display[p.display]) && (p.shown?.(c) ?? true)
export const isUsable = ({ needs = 'vehicle' }: Page, { connected, params }: PageContext): boolean =>
  needs === 'none' || (needs === 'no vehicle' ? !connected : connected && (needs === 'link' || params.size > 0))

export function PagedScreen({ screen, pages, first, label }: { screen: Screen; pages: readonly Page[]; first: string; label: string }) {
  const t = useT()
  const context = usePageContext()
  const display = useDisplay()
  const open = context.connected
  const usable = (p: Page) => isUsable(p, context)
  const shown = pages.filter((p) => isShown(p, context, display)).sort((a, b) => a.order - b.order)
  const [id, go] = usePage<string>(screen, first)
  const page = shown.find((p) => p.id === id) ?? shown.find((p) => p.id === first) ?? shown[0]
  const sections = [...new Set(shown.map((p) => p.section))]
  // TP BackstageViewMenu.cs: the first section starts open, and opening a page opens its section; which are open is kept
  const kept = useSettingsFrom('MenuOpen_')
  const isOpen = (s: string) => parseSetting(kept[keyOf(s)], s === sections.find((x) => x !== undefined))
  const within = page?.section
  useEffect(() => { if (within !== undefined && !readSetting(keyOf(within), within === sections.find((x) => x !== undefined))) writeSetting(keyOf(within), true) }, [page?.id])
  const [seen, setSeen] = useState<readonly string[]>([])
  if (page && usable(page) && !seen.includes(page.id)) setSeen([...seen, page.id])

  useEffect(() => { preload(shown.map((p) => p.View)) }, [])
  const arrive = useArrive(page?.id, page ? shown.indexOf(page) : 0, 'y')
  const list = useRef<HTMLElement>(null)
  useGlide(list, '.tr.on', [{ of: '::before' }, { of: '::after' }])

  const phone = useForm((s) => s.form === 'phone'), listing = useTouchState((s) => s.listing)
  const [find, setFind] = useState(''), [part, setPart] = useState<string>()
  if (phone && listing) {
    const words = find.trim().toLowerCase(), chosen = part ?? sections.find((s) => s !== undefined)
    const open = (p: Page) => { go(p.id); useTouchState.setState({ listing: false }) }
    const those = shown.filter((p) => (words ? `${p.title} ${p.section ?? ''} ${p.keywords ?? ''}`.toLowerCase().includes(words) : p.section === undefined || p.section === chosen))
    return (
      <div className="tpages">
        <Field icon="search" clearable value={find} onChange={setFind} placeholder={`Search ${screen.toUpperCase()}`} aria-label={`Search ${screen.toUpperCase()}`} />
        {!words && <div className="tparts" role="group" aria-label="Sections">{sections.filter((s) => s !== undefined).map((s) => <button key={s} type="button" className={cx('tpart', s === chosen && 'on')} aria-pressed={s === chosen} onClick={() => setPart(s)}>{s}</button>)}</div>}
        <nav className="tpages-list" aria-label={label}>
          {those.map((p) => <button key={p.id} type="button" className={cx('tmore', !usable(p) && 'dis')} onClick={() => open(p)}><span className="col grow"><span className="b">{t(p.title)}</span>{!usable(p) && <span className="t2 s12">{p.needs === 'no vehicle' ? 'Disconnect to use this page' : context.connected ? 'Waiting for the vehicle’s parameters' : 'Connect to a vehicle to use this page'}</span>}</span><Icon name="right" size={18} /></button>)}
          {those.length === 0 && <EmptyState icon="search" title={`Nothing matches “${find.trim()}”.`} />}
        </nav>
      </div>
    )
  }
  const row = (p: Page) => (
    <button key={p.id} type="button" className={cx('tr', p.section === undefined && 'h', p === page && 'on', !usable(p) && 'dis')} aria-current={p === page ? 'page' : undefined} onClick={() => go(p.id)}
      data-tip={usable(p) ? undefined : p.needs === 'no vehicle' ? 'Disconnect to use this page' : 'Connect to a vehicle to use this page'}><span className="el">{t(p.title)}</span></button>
  )
  return (
    <div className="body paged">
      {phone ? <div className="tpages-head"><IconButton icon="left" label="Back" onClick={() => useTouchState.setState({ listing: true })} /><span className="t2 b">{screen.toUpperCase()}</span></div> : <nav ref={list} className={cx('pn tree', sections.every((s) => s === undefined) && 'plain')} aria-label={label}>
        {sections.map((s) => s === undefined ? shown.filter((p) => p.section === undefined).map(row) : (
          <div key={s} className="col" style={{ gap: 1 }}>
            <button type="button" className="tr h" aria-expanded={isOpen(s)} onClick={() => writeSetting(keyOf(s), !isOpen(s))}>{s}<Icon name="right" size={13} /></button>
            <Fold open={isOpen(s)}>{shown.filter((p) => p.section === s).map(row)}</Fold>
          </div>
        ))}
      </nav>}
      <section className="grow pageview" aria-label={t(page?.title)}>
        {page && !usable(page) && <EmptyState icon="link" title={page.title}>{page.needs === 'no vehicle' ? 'Disconnect from the vehicle to use this page.' : open ? 'Waiting for the vehicle’s parameters.' : 'Connect to a vehicle to use this page.'}</EmptyState>}
        {seen.map((s) => shown.find((p) => p.id === s)).filter((p) => p !== undefined).map((p) => (
          // a page that was left keeps what was typed, and does nothing until it is open again
          <Activity key={p.id} mode={p === page && usable(p) ? 'visible' : 'hidden'}><div className="scroll" ref={p === page ? arrive : undefined}><ErrorBoundary name={p.title}><Suspense fallback={null}><p.View /></Suspense></ErrorBoundary></div></Activity>
        ))}
      </section>
    </div>
  )
}
