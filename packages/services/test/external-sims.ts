/**
 * Stand-ins for the simulators that some of ArduPilot's models fly in: a vehicle at rest, spoken in each one's own packets
 * (libraries/SITL/SIM_*.h). Without one of them such a model waits, and sends nothing.
 */
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs'
import { createSocket } from 'node:dgram'
import { createServer, type Server, type Socket } from 'node:net'
import { join } from 'node:path'

type Stop = () => void
const G = 9.81
const doubles = (...v: number[]): Buffer => {
  const b = Buffer.alloc(8 * v.length)
  v.forEach((x, i) => b.writeDoubleLE(x, 8 * i))
  return b
}

/** Answers each servo packet with the next state. */
function udp(port: number, state: (t: number) => Buffer): Promise<Stop> {
  const s = createSocket('udp4')
  let t = 1
  s.on('message', (_, from) => s.send(state((t += 0.0025)), from.port, from.address))
  return new Promise((resolve, reject) => {
    s.once('error', reject).bind(port, '127.0.0.1', () => resolve(() => s.close()))
  })
}
function tcp(port: number, client: (s: Socket) => void): Promise<Stop> {
  const sockets = new Set<Socket>()
  const server: Server = createServer((s) => {
    sockets.add(s)
    s.on('error', () => undefined).on('close', () => sockets.delete(s))
    client(s)
  })
  return new Promise((resolve, reject) => {
    server.once('error', reject).listen(port, '127.0.0.1', () => resolve(() => {
      server.close()
      sockets.forEach((s) => s.destroy())
    }))
  })
}

/** SIM_XPlane.cpp's data: a code and eight floats. */
function xplane(): Promise<Stop> {
  const s = createSocket('udp4')
  const started = Date.now()
  const row = (code: number, values: number[]) => {
    const b = Buffer.alloc(36)
    b.writeInt32LE(code)
    values.forEach((v, i) => b.writeFloatLE(v, 4 + 4 * i))
    return b
  }
  const timer = setInterval(() => {
    const seconds = (Date.now() - started) / 1000 + 1
    s.send(Buffer.concat([Buffer.from('DATA*'), row(1, [0, 0, seconds]), row(20, [34.174424, -118.480992, 787, 0]), row(3, []), row(17, [0, 0, 324]), row(21, []),
      row(4, [0, 0, 0, 0, 1, 0, 0]), row(16, [])]), 49001, '127.0.0.1')
  }, 10)
  // it is asked for its version and for what to send
  return new Promise((resolve, reject) => {
    s.once('error', reject).bind(49000, '127.0.0.1', () => resolve(() => {
      clearInterval(timer)
      s.close()
    }))
  })
}

/** RealFlight's SOAP service: SIM_FlightAxis.h's keys, in its order. */
function flightaxis(): Promise<Stop> {
  const keys = `airspeed-MPS altitudeASL-MTR altitudeAGL-MTR groundspeed-MPS pitchRate-DEGpSEC rollRate-DEGpSEC yawRate-DEGpSEC azimuth-DEG inclination-DEG roll-DEG
    aircraftPositionX-MTR aircraftPositionY-MTR velocityWorldU-MPS velocityWorldV-MPS velocityWorldW-MPS velocityBodyU-MPS velocityBodyV-MPS velocityBodyW-MPS
    accelerationWorldAX-MPS2 accelerationWorldAY-MPS2 accelerationWorldAZ-MPS2 accelerationBodyAX-MPS2 accelerationBodyAY-MPS2 accelerationBodyAZ-MPS2 windX-MPS windY-MPS
    windZ-MPS propRPM heliMainRotorRPM batteryVoltage-VOLTS batteryCurrentDraw-AMPS batteryRemainingCapacity-MAH fuelRemaining-OZ isLocked hasLostComponents
    anEngineIsRunning isTouchingGround currentAircraftStatus currentPhysicsTime-SEC currentPhysicsSpeedMultiplier orientationQuaternion-X orientationQuaternion-Y
    orientationQuaternion-Z orientationQuaternion-W flightAxisControllerIsActive resetButtonHasBeenPressed`.split(/\s+/)
  const still: Record<string, string> = { 'accelerationBodyAZ-MPS2': `${-G}`, 'batteryVoltage-VOLTS': '12', 'isTouchingGround': 'true', 'currentPhysicsSpeedMultiplier': '1', 'orientationQuaternion-W': '1', 'flightAxisControllerIsActive': 'true', 'resetButtonHasBeenPressed': 'false' }
  let t = 1
  return tcp(18083, (s) => {
    let request = ''
    s.on('data', (d) => {
      request += d.toString()
      if (!request.includes('</soap:Envelope>')) return
      t += 0.004
      const body = '<item>0.5</item>'.repeat(12) + keys.map((k) => `<m-${k}>${k === 'currentPhysicsTime-SEC' ? t.toFixed(4) : still[k] ?? '0'}</m-${k}>`).join('')
      s.write(`HTTP/1.1 200 OK\r\nContent-Length: ${body.length}\r\n\r\n${body}`)
      request = ''
    })
  })
}

/** MORSE: sensors as lines of JSON from one port, what to do to another. */
async function morse(): Promise<Stop> {
  const started = Date.now()
  const sensors = await tcp(60000, (s) => {
    const timer = setInterval(() => s.write(`{"timestamp": ${(Date.now() - started) / 1000 + 1}, "rover.imu": {"angular_velocity": [0.0, 0.0, 0.0], "linear_acceleration": [0.0, 0.0, ${G}], "magnetic_field": [0.2, 0.0, 0.4]}, "rover.gps": {"x": 0.0, "y": 0.0, "z": 0.0}, "rover.pose": {"roll": 0.0, "pitch": 0.0, "yaw": 0.0}, "rover.velocity": {"world_linear_velocity": [0.0, 0.0, 0.0]}}\n`), 5)
    s.on('close', () => clearInterval(timer))
  })
  const control = await tcp(60001, (s) => s.resume())
  return () => {
    sensors()
    control()
  }
}

/** A program called JSBSim, which ArduPilot starts. It checks that its aircraft is where it was told to look. */
const JSBSIM = `
const { existsSync, readFileSync } = require('node:fs')
const script = readFileSync(process.argv.find((a) => a.startsWith('--script=')).slice(9), 'utf8')
const fgout = readFileSync(process.argv.find((a) => a.startsWith('--logdirectivefile=')).slice(19), 'utf8')
const aircraft = 'aircraft/' + /aircraft="([^"]+)"/.exec(script)[1]
for (const f of [aircraft + '/Rascal.xml', aircraft + '/reset.xml', aircraft + '/Engines/Zenoah_G-26A.xml']) if (!existsSync(f)) throw new Error('no ' + f)
const fdm = Number(/port="(\\d+)"/.exec(fgout)[1])
const udp = require('node:dgram').createSocket('udp4')
let time = 0
require('node:net').createServer((s) => {
  s.on('error', () => process.exit()).on('close', () => process.exit())
  s.on('data', (d) => {
    for (const _ of d.toString().matchAll(/iterate 1/g)) {
      const b = Buffer.alloc(408)
      b.writeDoubleBE(-118.480992 * Math.PI / 180, 8)
      b.writeDoubleBE(34.174424 * Math.PI / 180, 16)
      b.writeFloatBE(-32.2, 108)
      b.writeUInt32BE((time += 833), 356)
      udp.send(b, fdm, '127.0.0.1')
    }
  })
}).listen(Number(/<input port="(\\d+)"/.exec(script)[1]), '127.0.0.1', () => console.log('\\nJSBSim Execution beginning')) // ArduPilot reads one character before it looks for the words
setTimeout(() => process.exit(), 60000)
`
/** `dir` is the model's folder, which is on its PATH. */
export function installJsbsim(dir: string): void {
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'jsbsim.cjs'), JSBSIM)
  writeFileSync(join(dir, 'JSBSim'), `#!/bin/sh\nexec '${process.execPath}' '${join(dir, 'jsbsim.cjs')}' "$@"\n`)
  chmodSync(join(dir, 'JSBSim'), 0o755)
}

/** The simulator that a model needs, by the model's name; `instance` is ArduPilot's -I. */
export const externalSims: Record<string, (instance: number) => Promise<Stop>> = {
  'xplane': xplane,
  'xplane-heli': xplane,
  // timestamp; angular velocity; acceleration; quaternion; velocity; position
  'gazebo': (i) => udp(9002 + 10 * i, (t) => doubles(t, 0, 0, 0, 0, 0, -G, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0)),
  // timestamp, latitude, longitude, altitude, heading; speed; acceleration; rates; attitude; airspeed
  'crrcsim': () => udp(9002, (t) => doubles(t, 34.174424, -118.480992, 0, 0, 0, 0, 0, 0, 0, -G, 0, 0, 0, 0, 0, 0, 0)),
  'last_letter': () => udp(5002, (t) => {
    const b = doubles(0, 34.174424, -118.480992, 240, 0, 0, 0, 0, 0, 0, -G, 0, 0, 0, 0, 0, 0, 0)
    b.writeBigUInt64LE(BigInt(Math.round(t * 1e6)))
    return b
  }),
  flightaxis,
  'morse-rover': morse,
}
