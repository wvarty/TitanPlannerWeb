/** The quaternions the gimbal's pointing needs. TP Quaternion.cs. */
export type Quat = readonly [w: number, x: number, y: number, z: number]
export type Vec3 = readonly [x: number, y: number, z: number]
export const RAD = Math.PI / 180

export function fromEuler(roll: number, pitch: number, yaw: number): Quat {
  const [cr, cp, cy] = [Math.cos(roll / 2), Math.cos(pitch / 2), Math.cos(yaw / 2)]
  const [sr, sp, sy] = [Math.sin(roll / 2), Math.sin(pitch / 2), Math.sin(yaw / 2)]
  return [cr * cp * cy + sr * sp * sy, sr * cp * cy - cr * sp * sy, cr * sp * cy + sr * cp * sy, cr * cp * sy - sr * sp * cy]
}
export function fromAxisAngle([x, y, z]: Vec3, angle: number): Quat {
  const s = Math.sin(angle / 2)
  return [Math.cos(angle / 2), x * s, y * s, z * s]
}
export const multiply = ([w1, x1, y1, z1]: Quat, [w2, x2, y2, z2]: Quat): Quat => [
  w1 * w2 - x1 * x2 - y1 * y2 - z1 * z2, w1 * x2 + x1 * w2 + y1 * z2 - z1 * y2, w1 * y2 - x1 * z2 + y1 * w2 + z1 * x2, w1 * z2 + x1 * y2 - y1 * x2 + z1 * w2,
]
/** radians */
export const eulerOf = ([w, x, y, z]: Quat): { roll: number; pitch: number; yaw: number } => ({
  roll: Math.atan2(2 * (w * x + y * z), 1 - 2 * (x * x + y * y)),
  pitch: Math.asin(Math.max(-1, Math.min(1, 2 * (w * y - z * x)))),
  yaw: Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z)),
})
export function rotate(q: Quat, [x, y, z]: Vec3): Vec3 {
  const [, a, b, c] = multiply(multiply(q, [0, x, y, z]), [q[0], -q[1], -q[2], -q[3]])
  return [a, b, c]
}
export const wrap180 = (degrees: number): number => {
  const a = ((degrees % 360) + 360) % 360
  return a > 180 ? a - 360 : a
}
