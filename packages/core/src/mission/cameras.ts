/** The cameras a survey can be planned for, and the file of the user's own. TP camerasBuiltin.xml, Grid/GridUI.cs xmlcamera. */
import { XMLParser } from 'fast-xml-parser'
import { formatFloat, parseDouble, shortFloat } from './dotnet.ts'
import type { Camera } from './survey.ts'
import { escapeXml } from './survey-file.ts'

const camera = (name: string, focalLength: number, sensorWidth: number, sensorHeight: number, imageWidth: number, imageHeight: number): Camera =>
  ({ name, focalLength, sensorWidth, sensorHeight, imageWidth, imageHeight })
export const CAMERAS: readonly Camera[] = [
  camera('Nikon aw100', 5, 6.16, 4.62, 4608, 3456),
  camera('Canon SX230 HS', 5, 6.16, 4.62, 4000, 3000),
  camera('Samsung s860', 6.3, 5.76, 4.29, 3264, 2448),
  camera('Canon SX260-SX280', 4.5, 6.17, 4.55, 4000, 3000),
  camera('Nex5 25mm', 25, 23.4, 15.6, 4592, 3056),
  camera('Nex5 16mm', 16, 23.4, 15.6, 4592, 3056),
  camera('Nex7 16mm', 16, 23.5, 15.6, 6000, 4000),
  camera('Canon S110-S120', 5.2, 7.6, 5.7, 4000, 3000),
  camera('Canon ELPH 520HS', 4, 6.17, 4.55, 3648, 2736),
  camera('Canon ELPH 330HS', 4.3, 6.17, 4.55, 3648, 2736),
  camera('Canon ELPH 115-130 IS', 5, 6.17, 4.55, 4608, 3072),
  camera('Canon A2300-A2400', 5, 6.17, 4.55, 4608, 3456),
  camera('Canon 5D Mk2', 5, 36, 24, 5616, 3744),
  camera('NX1000', 20, 23.5, 15.7, 5472, 3648),
  camera('FIREFLY 6S', 3, 6.2372, 4.7058, 4000, 3000),
  camera('Sony A6000', 20, 23.5, 15.6, 6000, 4000),
  camera('Sony A7R', 28, 35.9, 24, 7360, 4912),
  camera('Parrot Sequoia Monochrome', 3.98, 4.8, 3.6, 1280, 960),
  camera('Parrot Sequoia RGB', 4.88, 6.17, 4.63, 4608, 3456),
  camera('Canon S120', 5.2, 7.6, 5.7, 4000, 3000),
  camera('WX 500', 4.1, 6.17, 4.55, 4896, 3264),
  camera('RedEdge', 5.5, 4.8, 3.6, 1280, 960),
  camera('FLIR Vue 336 6,8mm', 6.8, 5.712, 4.352, 336, 256),
  camera('FLIR Vue 336 9mm', 9, 5.712, 4.352, 336, 256),
  camera('FLIR Vue 336 13mm', 13, 5.712, 4.352, 336, 256),
  camera('FLIR Vue 640 9mm', 9, 10.88, 8.704, 640, 512),
  camera('FLIR Vue 640 13mm', 13, 10.88, 8.704, 640, 512),
  camera('FLIR Vue 640 19mm', 19, 10.88, 8.704, 640, 512),
  camera('GoPro Hero 4 Black Wide', 2.46, 6.17, 4.56, 4000, 3000),
  camera('Sony a7R2', 5, 6.16, 4.62, 4608, 3456),
  camera('AeroHawk_8MP', 3.039, 3.674, 2.76, 3280, 2464),
]

/** The built in ones with the user's over them, by name. */
export const withCameras = (own: readonly Camera[]): Camera[] => [...new Map([...CAMERAS, ...own].map((c) => [c.name, c])).values()]

/** cameras.xml; an entry whose numbers can't be read is left out. */
export function readCameras(xml: string): Camera[] {
  const root = new XMLParser({ parseTagValue: false, htmlEntities: true, isArray: (name) => name === 'Camera' }).parse(xml) as { Cameras?: { Camera?: Record<string, string>[] } | string }
  if (typeof root.Cameras !== 'object') return []
  return (root.Cameras.Camera ?? []).flatMap((c) => {
    try {
      const n = (key: string) => (c[key] === undefined ? 0 : shortFloat(parseDouble(c[key])))
      return c.name ? [camera(c.name, n('flen'), n('senw'), n('senh'), n('imgw'), n('imgh'))] : []
    } catch {
      return []
    }
  })
}
export function writeCameras(cameras: readonly Camera[]): string {
  // in ASCII, with the rest as character references
  const text = (s: string) => escapeXml(s).replace(/[^\x20-\x7e]/gu, (c) => `&#x${c.codePointAt(0)!.toString(16).toUpperCase()};`)
  const lines = cameras.filter((c) => c.name !== '').flatMap((c) => [
    '  <Camera>', `    <name>${text(c.name)}</name>`, `    <flen>${formatFloat(c.focalLength)}</flen>`, `    <imgh>${formatFloat(c.imageHeight)}</imgh>`,
    `    <imgw>${formatFloat(c.imageWidth)}</imgw>`, `    <senh>${formatFloat(c.sensorHeight)}</senh>`, `    <senw>${formatFloat(c.sensorWidth)}</senw>`, '  </Camera>',
  ])
  return ['<?xml version="1.0" encoding="us-ascii"?>', '<Cameras>', ...lines, '</Cameras>'].join('\r\n')
}
