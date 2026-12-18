// apart from web.ts, so that the start does not load the plan
import { desktop, readSetting } from '../../stores/index.ts'

/** TP's */
export const WEB_PORT = 56781
export const webConfig = async () => ({
  on: readSetting('WebServer_on', false), port: readSetting('WebServer_port', WEB_PORT), lan: readSetting('WebServer_lan', false), dataDir: (await desktop.call('app.info', {})).dataDir,
})
