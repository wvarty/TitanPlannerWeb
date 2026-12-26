/** The planner's own settings, by the names its page has: Search opens the page they are on. */
export const plannerSettings: readonly { name: string; words: string }[] = [
  { name: 'Units', words: 'distance speed altitude meters feet knots mph' }, { name: 'Theme', words: 'dark light appearance colors' }, { name: 'HUD shape', words: 'aspect 16:9 4:3' },
  { name: 'Layout', words: 'basic advanced custom display' }, { name: 'Aircraft icon', words: 'custom picture map' }, { name: 'Always start full screen', words: 'window maximize' },
  { name: 'Telemetry rates', words: 'stream attitude position sensors RC Hz' }, { name: 'Auto-connect over USB', words: 'connection plug' }, { name: 'Load waypoints on connect', words: 'mission read' },
  { name: 'Params in background', words: 'parameters connect download load' }, { name: 'Reboot board on serial connect (DTR)', words: 'reset USB' }, { name: 'GCS ID', words: 'system id sysid 255 ground station' }, { name: 'Track length', words: 'trail path map' },
  { name: 'Speech', words: 'voice audio call-outs warnings battery mode waypoint' }, { name: 'Message severity', words: 'messages warning error info' }, { name: 'No RC receiver', words: 'radio failsafe' },
  { name: 'Vario', words: 'tone climb beep' }, { name: 'Log folder', words: 'tlog directory path' }, { name: 'Ask before changing mode', words: 'confirm' }, { name: 'Password protect SETUP and CONFIG', words: 'lock' },
  { name: 'Profile in use', words: 'save reset configuration settings' }, { name: 'Page transition animations', words: 'motion screens' }, { name: 'Import from Titan Planner', words: 'settings files folder migrate' }, { name: 'Dev updates', words: 'beta channel version' },
]
