/** Named profiles of settings. TP ConfigPlanner.cs BUT_saveProfile, Settings.cs. */
import { confirm, prompt, showError, showMessage } from '../../../components/index.ts'
import { desktop } from '../../../stores/index.ts'

export function checkProfileName(name: string): string | undefined {
  if (!name.trim()) return 'Please enter a configuration name.'
  if (name.trim().length > 20) return 'Configuration names can be at most 20 characters long.'
  return /^\w+$/.test(name.trim()) ? undefined : 'Configuration name can only contain letters (A-Z), numbers (0-9), and underscores.'
}
/** True when one was saved. */
export async function saveProfile(names: readonly string[], current: string): Promise<boolean> {
  const name = (await prompt({ title: 'Save Profile', label: 'Save the current settings as a profile named:', value: current, action: 'Save', check: checkProfileName }))?.trim()
  if (!name) return false
  const there = names.find((n) => n.toLowerCase() === name.toLowerCase())
  if (there !== undefined && !(await confirm({ title: 'Save Profile', text: `A profile named '${there}' exists. Replace it with the current settings?`, action: 'Replace' }))) return false
  try {
    await desktop.call('profiles.save', { name: there ?? name })
  } catch (e) {
    await showError('Save Profile', e)
    return false
  }
  await showMessage('Save Profile', `Configuration saved as '${there ?? name}'.`)
  return true
}
export async function loadProfile(name: string): Promise<void> {
  await desktop.call('profiles.load', { name }).catch((e: unknown) => showError('The profile was not loaded', e))
}
export async function resetSettings(current: string): Promise<void> {
  if (!(await confirm({ title: 'Reset Settings', text: `Reset all settings to their defaults${current ? ` in the '${current}' profile` : ''}?\n\nTitanPlanner will close and start again.`, action: 'Reset', danger: true }))) return
  await desktop.call('settings.reset', {}).catch((e: unknown) => showError('The settings were not reset', e))
}
