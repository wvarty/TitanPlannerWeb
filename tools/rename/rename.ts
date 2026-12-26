/**
 * Gives the app its name, TitanGCS, everywhere it had the former one (until 0.4.0): `node tools/rename/rename.ts`. It can be run
 * again: what has the name already stays. The addresses of the repository too, which has moved to Titan-Dynamics/TitanGCS (or
 * to `--repo owner/name`): GitHub sends the old ones on, not the new ones back.
 *
 * A branch from before the rename takes it in without its conflicts so, where SCRIPT is the commit that is this script and what it
 * changed: `git merge SCRIPT^`, `git merge -s ours SCRIPT`, this script from SCRIPT and a commit, then `git merge` of the rest.
 *
 * What names Titan Planner itself stays: where the C# is cited, what is imported from it, and the formats of its files.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const root = join(import.meta.dirname, '../..')
const at = process.argv.indexOf('--repo')
const repo = at < 0 ? 'Titan-Dynamics/TitanGCS' : process.argv[at + 1] ?? ''
if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error('--repo owner/name')

/** the repository's former address, which is sent on to the new one below, and lines that tell of the former name */
const kept = /wvarty\/TitanPlannerWeb|\bcd TitanPlannerWeb|^.*until 0\.4\.0.*$/gm
const name: [RegExp, string][] = [
  // as it was written on its first day
  [/Titan[ -]GCS/g, 'TitanGCS'],
  [/titan-gcs/g, 'titangcs'],
  [/com\.titandynamics\.titanplannerweb/g, 'com.titandynamics.titangcs'],
  [/com\/titandynamics\/titanplannerweb/g, 'com/titandynamics/titangcs'],
  [/Titan ?Planner Web/g, 'TitanGCS'],
  [/Titan-Planner-Web/g, 'TitanGCS'],
  [/TitanPlannerWeb/g, 'TitanGCS'],
  [/titanplannerweb/g, 'titangcs'],
  [/titan-planner-web/g, 'titangcs'],
  [/@tpn\//g, '@tgcs/'],
  [/\bTPN_(?=[A-Z])/g, 'TGCS_'],
  [/\bTPNTEST/g, 'TGCSTEST'],
  [/\btpn(?=Hosts\b|Native\b)/g, 'tgcs'],
  [/\bX-TPN-/g, 'X-TGCS-'],
  [/\btpn\b/g, 'tgcs'],
]
/** where the app called itself Titan Planner */
const itself: [RegExp, string][] = [
  // its data folder
  [/((?:userData|\bdata|getPath\('documents'\)\)?), )'TitanPlanner'/g, "$1'TitanGCS'"],
  [/\/home\/pilot\/TitanPlanner\b/g, '/home/pilot/TitanGCS'],
  [/Documents\/TitanPlanner\/sitl/g, 'Documents/TitanGCS/sitl'],
  // and in the browser's storage
  [/(['"`])\/TitanPlanner\b/g, '$1/TitanGCS'],
  [/getDirectoryHandle\('TitanPlanner'\)/g, "getDirectoryHandle('TitanGCS')"],
  // to other computers
  [/(['"])TitanPlanner\/0\.1(?=['"])/g, '$1TitanGCS/0.1'],
  // a phone's link to a laptop, and what keeps the phone awake for it
  [/\btitanplanner(?=:\/\/|:\\\/\\\/|:link")/g, 'titangcs'],
  [/NTRIP TitanPlanner\/1\.0/g, 'NTRIP TitanGCS/1.0'],
  // in files
  [/creator="Titan Planner"/g, 'creator="TitanGCS"'],
  [/written by Titan Planner'/g, "written by TitanGCS'"],
  // on the screen
  [/(NS\w+UsageDescription: )Titan Planner/g, '$1TitanGCS'],
  [/serviceName: `Titan Planner/g, 'serviceName: `TitanGCS'],
  [/<title>Titan Planner/g, '<title>TitanGCS'],
  [/<h1>Titan Planner</g, '<h1>TitanGCS<'],
  [/className="h1">TitanPlanner</g, 'className="h1">TitanGCS<'],
  [/name: 'TitanPlanner', level: 1/g, "name: 'TitanGCS', level: 1"],
  [/aria-label="TitanPlanner"/g, 'aria-label="TitanGCS"'],
  [/settings: 'TitanPlanner planner /g, "settings: 'TitanGCS planner "],
  [/TitanPlanner will close and start again/g, 'TitanGCS will close and start again'],
  [/until Titan Planner is closed/g, 'until TitanGCS is closed'],
  [/Titan Planner is free software/g, 'TitanGCS is free software'],
  [/Titan Planner (\$\{[\w.]*offered\.version\}|99\.0\.0) is available/g, 'TitanGCS $1 is available'],
  [/<Line name="Titan Planner">/g, '<Line name="TitanGCS">'],
  [/Disconnect Titan Planner from/g, 'Disconnect TitanGCS from'],
  [/Titan Planner does not open files/g, 'TitanGCS does not open files'],
  [/This copy of Titan Planner can't/g, "This copy of TitanGCS can't"],
  [/Updating closes Titan Planner/g, 'Updating closes TitanGCS'],
  [/This is Titan Planner running in your browser/g, 'This is TitanGCS running in your browser'],
  [/Needs Titan Planner on a laptop/g, 'Needs TitanGCS on a laptop'],
  [/CONFIG's TitanPlanner page/g, "CONFIG's TitanGCS page"],
  [/^( \* )TitanPlanner page/gm, '$1TitanGCS page'],
  [/in CONFIG, TitanPlanner,/g, 'in CONFIG, TitanGCS,'],
  [/for the TitanPlanner settings/g, 'for the TitanGCS settings'],
]

const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 }).split('\0').filter(Boolean)
/** the test that knows the former name, and data of others, in which the letters mean something else */
const others = /^(tools\/rename\/|apps\/desktop\/test\/name\.test\.ts$|testdata\/|packages\/outputs\/src\/data\/|packages\/core\/data\/.*\.(csv|xml)$|packages\/core\/src\/logs\/generated\/)/
let files = 0, places = 0
for (const file of new Set(git('ls-files', '-z', '--cached', '--others', '--exclude-standard'))) {
  const path = join(root, file)
  if (others.test(file) || !existsSync(path)) continue
  const bytes = readFileSync(path)
  if (bytes.includes(0)) continue
  const before = bytes.toString('utf8')
  const rules = file === 'pnpm-lock.yaml' ? name.filter(([, to]) => to === '@tgcs/') : [...name, ...itself]
  const stays: string[] = []
  let text = before.replace(kept, (s) => `\u0001${stays.push(s) - 1}\u0001`)
  for (const [from, to] of rules) text = text.replace(from, (...m: string[]) => { places++; return to.replace('$1', () => m[1]!) })
  // eslint-disable-next-line no-control-regex
  text = text.replace(/\u0001(\d+)\u0001/g, (_, i: string) => stays[Number(i)]!)
  text = text.replaceAll('wvarty/TitanPlannerWeb', repo).replaceAll('cd TitanPlannerWeb', `cd ${repo.split('/')[1]}`)
  if (text !== before) {
    writeFileSync(path, text)
    files++
  }
  const moved = file.replaceAll('titanplannerweb', 'titangcs')
  if (moved !== file) {
    mkdirSync(dirname(join(root, moved)), { recursive: true })
    renameSync(path, join(root, moved))
  }
}
console.log(`${places} places in ${files} files`)
