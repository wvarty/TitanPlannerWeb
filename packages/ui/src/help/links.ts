/** What HELP and Search open in the browser. */
export interface HelpLink { name: string; about: string; url: string; words: string }
export const repository = 'https://github.com/wvarty/TitanPlannerWeb'
export const helpLinks: readonly HelpLink[] = [
  { name: 'ArduPilot documentation', about: 'ardupilot.org', url: 'https://ardupilot.org/ardupilot/', words: 'wiki docs manual' },
  { name: 'Plane', about: 'ardupilot.org', url: 'https://ardupilot.org/plane/', words: 'wiki documentation arduplane fixed wing' },
  { name: 'Copter', about: 'ardupilot.org', url: 'https://ardupilot.org/copter/', words: 'wiki documentation arducopter multirotor' },
  { name: 'Rover', about: 'ardupilot.org', url: 'https://ardupilot.org/rover/', words: 'wiki documentation ardurover boat' },
  { name: 'Mission Planner guide', about: 'ardupilot.org', url: 'https://ardupilot.org/planner/', words: 'wiki documentation manual' },
  { name: 'Titan GCS', about: 'What it is, and how to install it', url: `${repository}#readme`, words: 'documentation readme download' },
  { name: 'Titan Planner guide', about: 'What differs from Mission Planner', url: 'https://github.com/Titan-Dynamics/TitanPlanner#readme', words: 'documentation readme' },
  { name: 'TitanLRS', about: 'Radio link set up', url: 'https://titan-dynamics.github.io/TitanLRS-Web-Flasher/', words: 'radio flasher elrs link' },
]
/** A new issue with the build's details in it. Nothing is sent: the person reads it in the browser, and sends it there. */
export const problemUrl = (details: string): string =>
  `${repository}/issues/new?${new URLSearchParams({ body: `What happened:\n\n\nWhat I expected:\n\n\nSteps:\n\n\n${details}` }).toString()}`
