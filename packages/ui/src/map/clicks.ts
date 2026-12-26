/**
 * A press on the map that something drawn on it took for its own: a vehicle that is selected by it, an aircraft whose card it
 * opens or closes. What a press on the bare map does asks, once every listener has had it.
 */
const taken = new WeakSet<Event>()
export const takeClick = (e: Event): void => { taken.add(e) }
export const clickTaken = (e: Event): boolean => taken.has(e)
