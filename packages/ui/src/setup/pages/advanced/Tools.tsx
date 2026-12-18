/** SETUP, Advanced: what TP's page opens, which are windows here too. TP ConfigAdvanced.cs. */
import { Button, Card } from '../../../components/index.ts'
import { useSelectedVehicle } from '../../../stores/index.ts'
import { appWindows } from '../../../windows/registry.ts'
import { showWindow } from '../../../windows/WindowHost.tsx'
import { SetupPage, Setting } from '../mandatory/parts.tsx'

const cards: [title: string, tools: [find: RegExp, title: string, text: string][]][] = [
  ['The link', [
    [/^mavlink inspector$/i, 'MAVLink Inspector', 'See every MAVLink message sent and received, field by field, and graph them.'], [/mirror/i, 'MAVLink Mirror', 'Pass the vehicle on to another program or ground station, to watch or control it.'],
    [/support proxy/i, 'Support Proxy', 'Share the link with a support engineer, who can then see and control the vehicle.'], [/signing/i, 'MAVLink Signing', 'Sign the link with a key, so the vehicle only obeys those who have it.'],
  ]],
  ['Position', [[/nmea/i, 'NMEA Output', "Send the vehicle's position to another program or device, as a GPS would."], [/follow me/i, 'Follow Me', 'Have the vehicle follow a GPS plugged into this computer.'], [/moving base/i, 'Moving Base', 'Show where this computer is on the map, from a GPS plugged into it.']]],
  ['Logs', [[/^fft/i, 'FFT', 'Find the frequencies a vehicle vibrates at from a log, to set its notch filter.'], [/spectrogram/i, 'Spectrogram', 'See how those frequencies change during the flight.'], [/anonym/i, 'Anonymize a Log', 'Copy a log with its positions moved, to share it without saying where you flew.']]],
  ['The planner', [[/warning/i, 'Warning Manager', 'Have the planner say something, or color a reading, when a value goes past a limit you set.'], [/^proximity/i, 'Proximity', 'See what a 360 lidar or other proximity sensors see around the vehicle.'], [/parameter descriptions/i, 'Parameter descriptions', 'Download the latest of what the planner says each parameter does.']]],
]
export default function AdvancedTools() {
  const connected = useSelectedVehicle() !== undefined
  return (
    <SetupPage title="Tools">
      <p className="t2">For those who know what they are doing. Each opens in a window of its own.</p>
      {cards.map(([card, tools]) => {
        const there = tools.flatMap(([find, title, text]) => {
          const w = appWindows.find((a) => find.test(a.title))
          return w ? [{ w, title, text }] : []
        })
        return there.length > 0 && <Card key={card} title={card}>{there.map(({ w, title, text }) => <Setting key={w.id} name={title} hint={text}><Button aria-label={`Open: ${title}`} disabled={w.needsVehicle === true && !connected} onClick={() => (w.run ? void w.run() : showWindow(w.id))}>Open</Button></Setting>)}</Card>
      })}
      <div><Button onClick={() => showWindow('tools')}>All Tools</Button></div>
    </SetupPage>
  )
}
