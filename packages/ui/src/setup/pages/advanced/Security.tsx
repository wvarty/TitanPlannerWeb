/** SETUP, Security: secure boot. TP ConfigSecureAP.cs. */
import { useState, type ReactNode } from 'react'
import { Button, Card, cx, prompt, showMessage } from '../../../components/index.ts'
import { desktop, services } from '../../../stores/index.ts'
import { SetupPage } from '../mandatory/parts.tsx'

const GUIDE = 'https://ardupilot.org/dev/docs/secure-firmware.html'
type Result = { text: string; bad?: boolean } | undefined
const base = (path: string) => path.split(/[\\/]/).at(-1)!
const reason = (e: unknown) => (e instanceof Error ? e.message : String(e))

function Action({ title, text, result, children }: { title: string; text: string; result: Result; children: ReactNode }) {
  return (
    <Card title={title}>
      <p className="t2">{text}</p>
      <div className="fx g8 wrap">{children}<span role="status" className={cx('s12', result?.bad ? 'rd' : 'gn')} style={{ marginLeft: 'auto', overflowWrap: 'anywhere' }}>{result?.text}</span></div>
    </Card>
  )
}
export default function Security() {
  const [key, setKey] = useState<string>()
  const [results, setResults] = useState<Record<'key' | 'bootloader' | 'firmware', Result>>({ key: undefined, bootloader: undefined, firmware: undefined })
  const say = (of: keyof typeof results, text: string, bad = false) => setResults((r) => ({ ...r, [of]: { text, bad } }))
  const work = (of: keyof typeof results, f: () => Promise<string | undefined>) => void f().then((t) => t && say(of, t), (e) => say(of, `That file can't be used: ${reason(e)}`, true))
  const use = (k: { key: string; publicKey: string }) => {
    setKey(k.key)
    return `Using ${base(k.key)}. Its public key is ${k.publicKey}`
  }
  const create = async () => {
    const folder = await desktop.call('file.choosePath', { title: 'Folder for the key', directory: true, filters: [] })
    if (!folder) return undefined
    const name = await prompt({ title: 'Create Key', label: 'Name of the key', action: 'Create Key', check: (t) => (/^[^\\/:*?"<>|]+$/.test(t.trim()) ? undefined : 'A name for a file') })
    if (!name) return undefined
    const made = await services.call('secure.createKey', { path: `${folder}${folder.includes('\\') ? '\\' : '/'}${name.trim()}` })
    await showMessage('Create Key', `${made.files.map(base).join('\n')}\n\nProtect your private key, if lost there is no method to get it back.`)
    return use(made)
  }
  const open = async () => {
    const path = await desktop.call('file.choosePath', { title: 'Private key', directory: false, filters: [{ name: 'Private key', extensions: ['pem', 'dat'] }] })
    return path ? use(await services.call('secure.openKey', { path })) : undefined
  }
  const sign = async (what: 'secure.signBootloader' | 'secure.signFirmware', title: string, extension: string) => {
    const file = key && await desktop.call('file.choosePath', { title, directory: false, filters: [{ name: title, extensions: [extension] }] })
    return file ? `Saved as ${base((await services.call(what, { key, file })).file)}, beside the file you picked.` : undefined
  }
  return (
    <SetupPage title="Security">
      <p className="t2">Make a flight controller run only firmware you have signed (secure boot).</p>
      <Card title="What this is for">
        <p className="t2">Normally, anyone with a USB cable can put any firmware on a flight controller. With secure boot, its bootloader checks who signed the firmware each time it starts, and doesn't run it if it wasn't signed with a key it knows. Vendors use it to keep the vehicles they sell, and their Remote ID, from being tampered with.</p>
        <p className="t2">You don't need it to fly, or to install and update ArduPilot. It is for firmware and bootloaders you build yourself with ArduPilot's secure boot options: the ones from the Install Firmware page can't be signed.</p>
        <div><Button onClick={() => void desktop.call('shell.openExternal', { url: GUIDE })}>Read the Guide</Button></div>
      </Card>
      <h2 className="cap">Sign your firmware</h2>
      <Action title="1. Your key" result={results.key} text="The private key signs your firmware, and the public key goes in the bootloader. Create them once, and keep the private key file safe and to yourself: it can't be recovered, and you need it to sign every update and to turn secure boot off again.">
        <Button variant={key ? 'default' : 'primary'} onClick={() => work('key', create)}>Create Key</Button><Button onClick={() => work('key', open)}>Open Key</Button>
      </Action>
      <Action title="2. Bootloader" result={results.bootloader} text="Puts your public key, beside ArduPilot's own, in a secure bootloader (.bin) and saves it as a new file. Install that once, with Load File on the Install Firmware page and the board in DFU mode. From then on the board only runs signed firmware.">
        <Button disabled={!key} onClick={() => work('bootloader', () => sign('secure.signBootloader', 'Bootloader', 'bin'))}>Sign Bootloader</Button>
      </Action>
      <Action title="3. Firmware" result={results.firmware} text="Signs a firmware file (.apj) and saves it as a new one, to install with Load File on the Install Firmware page. Every version you install has to be signed.">
        <Button disabled={!key} onClick={() => work('firmware', () => sign('secure.signFirmware', 'Firmware', 'apj'))}>Sign Firmware</Button>
      </Action>
    </SetupPage>
  )
}
