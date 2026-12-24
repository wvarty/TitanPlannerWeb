/** The password in front of SETUP and CONFIG. TP Utilities Password.cs, MainV2.cs MenuSetup_Click and MenuConfigTune_Click, under its keys. */
import { useState } from 'react'
import { Button } from '../components/Button.tsx'
import { Dialog } from '../components/Dialog.tsx'
import { ask, showMessage } from '../components/dialogs.tsx'
import { Field } from '../components/Field.tsx'
import { readSetting, writeSetting } from '../stores/settings.ts'
import { guardScreens } from './navigation.ts'

/** TP's hash: base64 of the SHA-256 of the password and its salt. */
export async function hashOf(password: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${password}MP`))
  return btoa(String.fromCharCode(...new Uint8Array(hash)))
}
function PasswordDialog({ label, onAnswer }: { label: string; onAnswer(text: string | null): void }) {
  const [text, setText] = useState('')
  return (
    <Dialog title="Enter Password" width={420} onClose={() => onAnswer(null)} footer={<><Button variant="primary" disabled={!text} onClick={() => onAnswer(text)}>OK</Button><Button onClick={() => onAnswer(null)}>Cancel</Button></>}>
      <form className="col g8" onSubmit={(e) => {
        e.preventDefault()
        if (text) onAnswer(text)
      }}><span>{label}</span><Field type="password" aria-label={label} autoFocus autoComplete="off" value={text} onChange={setText} /></form>
    </Dialog>
  )
}
const askPassword = (label: string) => ask<string | null>((done) => <PasswordDialog label={label} onAnswer={done} />)

/** Turns the protection on with a new password. Canceled, it stays off (TP leaves it on, with whatever password there was). */
export async function protect(on: boolean): Promise<void> {
  if (on) {
    const password = await askPassword('Please enter a password')
    if (password === null) return
    writeSetting('password', await hashOf(password))
  }
  writeSetting('password_protect', on)
}
guardScreens(async (screen) => {
  if (screen !== 'setup' && screen !== 'settings') return true
  const password = await askPassword('Please enter your password')
  if (password === null) return false
  if ((await hashOf(password)) === readSetting('password', '')) return true
  await showMessage('Bad Password', 'Bad Password')
  return false
}, (screen) => (screen === 'setup' || screen === 'settings') && readSetting('password_protect', false))
