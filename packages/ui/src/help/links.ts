/** HELP's guides: shown beside their list in the app, and opened in the browser by Search and where the app is a page of one. */
import { repository, webTools, type WebTool } from '@tgcs/core/api/webview.ts'

export { repository }
/** `tool`: the view that shows it (core api/webview.ts) */
export interface HelpLink { name: string; about: string; url: string; words: string; tool: WebTool }
const guide = (name: string, about: string, tool: WebTool, words: string): HelpLink => ({ name, about, tool, words, url: webTools[tool].url })
export const helpLinks: readonly HelpLink[] = [
  guide('ArduPilot documentation', 'ardupilot.org', 'guide-ardupilot', 'wiki docs manual'),
  guide('Plane', 'ardupilot.org', 'guide-plane', 'wiki documentation arduplane fixed wing'),
  guide('Copter', 'ardupilot.org', 'guide-copter', 'wiki documentation arducopter multirotor'),
  guide('Rover', 'ardupilot.org', 'guide-rover', 'wiki documentation ardurover boat'),
  guide('Titan GCS', 'What it is, and how to install it', 'guide-titangcs', 'documentation readme download'),
  guide('TitanLRS', 'Radio link', 'guide-titanlrs', 'radio elrs link firmware repository'),
]
/** A new issue with the build's details in it. Nothing is sent: the person reads it in the browser, and sends it there. */
export const problemUrl = (details: string): string =>
  `${repository}/issues/new?${new URLSearchParams({ body: `What happened:\n\n\nWhat I expected:\n\n\nSteps:\n\n\n${details}` }).toString()}`
