import { Button, Icon } from '../../components/index.ts'
import { leaveLaptop, useLaptop } from '../../connection/laptop.ts'
import { useTouchState } from '../../shell/touch/state.ts'
import { nativeLinks } from '../../stores/browser.ts'

/** The laptop is out of reach: it still has the aircraft's link, and took back control by itself. Nothing is asked of it again when it is there. */
export function NoLaptop() {
  const { name, refused } = useLaptop()
  const toLink = () => useTouchState.setState({ page: 'link' })
  return (
    <section className="tpanel tlost" role="alert">
      <div className="fx g12"><span className="tlost-mark"><Icon name="warn" size={28} /></span><span className="h1">Can’t reach {name}</span></div>
      <span className="t2">The laptop holds the aircraft’s link, so losing this device doesn’t end it.</span>
      <div className="tlost-next"><span role="status">{refused ?? 'Trying again by itself. Control is with the laptop.'}</span></div>
      <div className="fx g8">
        <Button size="large" onClick={toLink}>Scan the Code Again</Button>
        <Button size="large" onClick={() => { leaveLaptop(); toLink() }}>{nativeLinks() ? 'Plug the Module Into This Device' : 'Use This Device’s Own Link'}</Button>
      </div>
    </section>
  )
}
