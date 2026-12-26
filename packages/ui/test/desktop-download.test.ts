import { expect, test } from 'vitest'
import { installerOf, systemOf } from '../src/connection/DesktopDownload.tsx'

const names = ['ChangeLog.txt', 'checksums.txt', 'TitanPlannerWeb-0.3.0-linux-amd64.deb', 'TitanPlannerWeb-0.3.0-linux-x86_64.AppImage', 'TitanPlannerWeb-0.3.0-mac-arm64.dmg', 'TitanPlannerWeb-0.3.0-mac-arm64.zip', 'TitanPlannerWeb-0.3.0-win-x64-setup.exe', 'TitanPlannerWeb-0.3.0-win-x64.zip', 'version.txt']
const assets = names.map((name) => ({ name, browser_download_url: `https://x/${name}` }))

test('the installer is the system\'s own', () => {
  expect(installerOf(assets, 'macOS')).toBe('https://x/TitanPlannerWeb-0.3.0-mac-arm64.dmg')
  expect(installerOf(assets, 'Windows')).toBe('https://x/TitanPlannerWeb-0.3.0-win-x64-setup.exe')
  expect(installerOf(assets, 'Linux')).toBe('https://x/TitanPlannerWeb-0.3.0-linux-x86_64.AppImage')
  expect(installerOf([], 'Linux')).toBeUndefined()
})
test('a phone or tablet is offered none', () => {
  const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15'
  expect([systemOf(mac, 0), systemOf(mac, 5)]).toEqual(['macOS', undefined])
  expect(systemOf('Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 10)).toBe('Windows')
  expect(systemOf('Mozilla/5.0 (X11; Linux x86_64)', 0)).toBe('Linux')
  expect(systemOf('Mozilla/5.0 (Linux; Android 16; Pixel 9)', 5)).toBeUndefined()
  expect(systemOf('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', 5)).toBeUndefined()
})
