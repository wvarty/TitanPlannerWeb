/** What the camera's drawing needs of WebGL 2. */
export type GL = WebGL2RenderingContext
export interface Program { program: WebGLProgram; uniforms: Map<string, { at: WebGLUniformLocation; type: number }> }
export interface Target { frame: WebGLFramebuffer; texture: WebGLTexture; width: number; height: number }

/** `inputs`: the vertices' own values, by their place. */
export function program(gl: GL, vertex: string, fragment: string, input: string): Program {
  const p = gl.createProgram()
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const s = gl.createShader(type)
    if (!s) throw new Error('The graphics card was lost')
    gl.shaderSource(s, source)
    gl.compileShader(s)
    gl.attachShader(p, s)
    gl.deleteShader(s)
  }
  gl.bindAttribLocation(p, 0, input)
  gl.linkProgram(p)
  if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) {
    const logs = (gl.getAttachedShaders(p) ?? []).map((s) => gl.getShaderInfoLog(s))
    throw new Error(`The camera's picture can't be drawn: ${[...logs, gl.getProgramInfoLog(p)].filter(Boolean).join('\n')}`)
  }
  const uniforms: Program['uniforms'] = new Map()
  for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) as number; i < n; i++) {
    const { name, type } = gl.getActiveUniform(p, i)!
    uniforms.set(name.replace('[0]', ''), { at: gl.getUniformLocation(p, name)!, type })
  }
  return { program: p, uniforms }
}
export type Values = Record<string, number | readonly number[] | Float32Array>
/** Uses it, with these values; ones the compiler found unused are left out. */
export function use(gl: GL, { program: p, uniforms }: Program, values: Values): void {
  gl.useProgram(p)
  for (const [name, v] of Object.entries(values)) {
    const u = uniforms.get(name)
    if (!u) continue
    const list = typeof v === 'number' ? [v] : v
    switch (u.type) {
      case gl.FLOAT: gl.uniform1fv(u.at, list); break
      case gl.FLOAT_VEC2: gl.uniform2fv(u.at, list); break
      case gl.FLOAT_VEC3: gl.uniform3fv(u.at, list); break
      case gl.FLOAT_VEC4: gl.uniform4fv(u.at, list); break
      case gl.FLOAT_MAT4: gl.uniformMatrix4fv(u.at, false, list); break
      default: gl.uniform1iv(u.at, list) // samplers
    }
  }
}
export function filter(gl: GL, target: number, smooth: { mipmaps?: boolean; repeat?: boolean } = {}): void {
  gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, smooth.mipmaps ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR)
  gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(target, side, smooth.repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE)
}
/** The sharper filter along a surface seen at a slant, up to so many samples. */
export function sharpen(gl: GL, target: number, samples: number): void {
  const e = gl.getExtension('EXT_texture_filter_anisotropic')
  if (e) gl.texParameterf(target, e.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(samples, gl.getParameter(e.MAX_TEXTURE_MAX_ANISOTROPY_EXT) as number))
}
/** A picture to draw into. */
export function target(gl: GL, width: number, height: number, format: number): Target {
  const texture = gl.createTexture(), frame = gl.createFramebuffer()
  gl.bindTexture(gl.TEXTURE_2D, texture)
  gl.texStorage2D(gl.TEXTURE_2D, 1, format, width, height)
  filter(gl, gl.TEXTURE_2D)
  gl.bindFramebuffer(gl.FRAMEBUFFER, frame)
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0)
  return { frame, texture, width, height }
}
