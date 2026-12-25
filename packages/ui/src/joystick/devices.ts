/**
 * The game controllers that are plugged in, by HID. Chromium's own list of gamepads has one only after something on it was pressed
 * (docs/adr/0008-joystick-input.md); TP lists a joystick as it is plugged in (Joystick/JoystickDevices.cs), and so does this. They
 * are listed here and not read: at rest one sends nothing, so that where its sticks are would not be known.
 */
import type { Found } from './gamepad.ts'

interface HidCollection { usagePage?: number; usage?: number }
interface HidDevice { productName: string; vendorId: number; productId: number; collections: readonly HidCollection[] }
interface Hid { getDevices(): Promise<HidDevice[]>; addEventListener(type: 'connect' | 'disconnect', listener: () => void): void }
// WebHID is not in TypeScript's own library
const hid = (): Hid | undefined => (typeof navigator === 'undefined' ? undefined : (navigator as unknown as { hid?: Hid }).hid)

/** HID's generic desktop page: a joystick, a gamepad or a multi-axis controller. USB HID Usage Tables 1.4, section 4. */
const isController = (d: HidDevice): boolean => d.collections.some((c) => c.usagePage === 1 && (c.usage === 4 || c.usage === 5 || c.usage === 8))
const four = (n: number): string => n.toString(16).padStart(4, '0')

/** Those there are now. None where the system or the app's rules give none. */
export async function controllers(): Promise<Found[]> {
  try {
    const all = await hid()?.getDevices() ?? []
    return all.filter(isController).map((d) => ({ name: d.productName.trim() || `Controller ${four(d.vendorId)}:${four(d.productId)}`, vendor: d.vendorId, product: d.productId }))
  } catch {
    return []
  }
}
/** Calls back when one is plugged in or out. */
export function onControllers(changed: () => void): void {
  const h = hid()
  h?.addEventListener('connect', changed)
  h?.addEventListener('disconnect', changed)
}
