import { Button, type ButtonProps } from '../components/Button.tsx'
import { showError } from '../components/dialogs.tsx'
import { inBrowser } from '../stores/browser.ts'

// What is used of Web Serial and WebUSB; TypeScript's DOM library has neither.
interface Askable { requestPort?(): Promise<unknown>; requestDevice?(o: object): Promise<unknown> }
type Asking = { serial?: Askable; usb?: Askable }

/** The browser's own list of ports or devices: what is chosen there, this site may use from then on. */
async function allow(kind: 'serial' | 'dfu'): Promise<void> {
  const { serial, usb } = navigator as Asking
  if (kind === 'serial' ? !serial : !usb) return showError('Connect', `This browser has no ${kind === 'serial' ? 'Web Serial' : 'WebUSB'}. Use Chrome or Edge, or the desktop app.`)
  try {
    // the bootloader in ST's chips, and the class other DFU bootloaders have
    await (kind === 'serial' ? serial!.requestPort!() : usb!.requestDevice!({ filters: [{ vendorId: 0x0483, productId: 0xdf11 }, { classCode: 0xfe, subclassCode: 1 }] }))
  } catch (e) {
    // none was chosen
    if (!(e instanceof DOMException && e.name === 'NotFoundError')) await showError('Connect', e)
  }
}
/** Nothing in the desktop app, which sees every port. */
export function AllowPort({ kind = 'serial', ...props }: { kind?: 'serial' | 'dfu' } & Omit<ButtonProps, 'onClick' | 'children'>) {
  return inBrowser && <Button size="small" {...props} onClick={() => void allow(kind)}>{kind === 'serial' ? 'Add a Serial Port…' : 'Add a DFU Device…'}</Button>
}
