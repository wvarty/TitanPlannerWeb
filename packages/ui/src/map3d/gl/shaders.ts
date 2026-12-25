/**
 * The 3D map's shaders: TP Rendering/Shaders.cs in GLSL ES 3. Everything is drawn around the camera, which is at 0, 0, 0:
 * positions are taken from its place in doubles before they go to the card, whose floats would make a near model tremble.
 */
const head = 'precision highp float;\n'

export const terrainVertex = `${head}
in vec3 position;
in vec2 uv;
uniform mat4 modelViewMatrix;
uniform mat4 projectionMatrix;
out vec2 vUv;
out float vDistance;
void main() {
  vec4 p = modelViewMatrix * vec4(position, 1.0);
  vDistance = length(p.xyz);
  vUv = uv;
  gl_Position = projectionMatrix * p;
}`
/**
 * A picture that fades into the horizon's color with distance. A tile that stands in for finer ones fades out where its
 * texels are many pixels wide, to the grid under it: texelAngle is their size over a pixel's angle, so the pixels one
 * covers times the distance, or 0 for a tile that is as fine as it gets. The picture has the theme's tone: `toneFactors`.
 */
export const terrainFragment = `${head}
uniform sampler2D map;
uniform vec2 fog;
uniform vec3 fogColor;
uniform float texelAngle;
uniform float fadeFrom;
uniform vec3 tone;
in vec2 vUv;
in float vDistance;
out vec4 color;
void main() {
  float solid = 1.0 - smoothstep(fadeFrom, fadeFrom * 2.5, texelAngle / max(vDistance, 0.01));
  if (solid < 0.01) discard;
  vec3 ground = texture(map, vUv).rgb;
  ground += (dot(ground, vec3(1.0 / 3.0)) - ground) * tone.x;
  ground = clamp(((ground - 0.5) * tone.y + 0.5) * tone.z, 0.0, 1.0);
  color = vec4(mix(ground, fogColor, smoothstep(fog.x, fog.y, vDistance)), solid);
}`

/** `map.imagery` for the terrain's shader, which does with it what MapLibre's raster layers do, so that the 2D and the 3D map look alike. */
export const toneFactors = (saturation: number, contrast: number, brightness: number): [saturation: number, contrast: number, brightness: number] =>
  [saturation > 0 ? 1 - 1 / (1.001 - saturation) : -saturation, contrast > 0 ? 1 / (1 - contrast) : 1 + contrast, brightness]

/** A horizontal sheet around the camera: the floor under terrain that is still loading, and the clouds. */
export const sheetVertex = `${head}
in vec3 position;
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
uniform float halfSize;
uniform float z;
out vec3 vPosition;
void main() {
  vPosition = vec3(position.xy * halfSize, z);
  gl_Position = projectionMatrix * viewMatrix * vec4(vPosition, 1.0);
}`
/** Lines every 10, 100 and 1000 m, about a pixel wide at any distance and gone once they would run together. */
export const gridFragment = `${head}
uniform vec2 origin;
uniform vec2 fade;
uniform vec3 horizon;
in vec3 vPosition;
out vec4 color;
float lines(float apart, float width) {
  vec2 at = (vPosition.xy + origin) / apart;
  vec2 pixel = max(fwidth(at), vec2(0.000001));
  vec2 away = abs(fract(at - 0.5) - 0.5) / pixel;
  vec2 line = clamp(width - away, 0.0, 1.0) * (1.0 - smoothstep(0.1, 0.4, pixel));
  return max(line.x, line.y);
}
void main() {
  float line = max(0.25 * lines(10.0, 1.0), max(0.5 * lines(100.0, 1.2), 0.85 * lines(1000.0, 1.6)));
  vec3 ground = mix(horizon, vec3(0.16, 0.19, 0.22), 0.82);
  color = vec4(mix(ground, mix(horizon, vec3(1.0), 0.35), line), 1.0 - smoothstep(fade.x, fade.y, length(vPosition.xy)));
}`
/**
 * Cloud from a tiling density texture sampled three times: the shape, finer detail, each drifting with the wind, and a much
 * larger weather pattern that moves the coverage. Darker where it is thicker, thinned out with distance and fogged as the terrain is.
 */
export const cloudFragment = `${head}
uniform sampler2D map;
uniform vec2 scale;
uniform vec2 offset;
uniform float detailFactor;
uniform vec2 detailOffset;
uniform float detailWeight;
uniform float weatherFactor;
uniform vec2 weatherOffset;
uniform float weatherStrength;
uniform float coverage;
uniform float softness;
uniform float opacity;
uniform vec2 fade;
uniform vec2 fog;
uniform vec3 fogColor;
in vec3 vPosition;
out vec4 color;
void main() {
  vec2 uv = vPosition.xy * scale;
  float density = mix(texture(map, uv + offset).r, texture(map, uv * detailFactor + detailOffset).r, detailWeight);
  float weather = texture(map, uv * weatherFactor + weatherOffset).r;
  float from = coverage + (0.5 - weather) * 2.0 * weatherStrength;
  float alpha = smoothstep(from, from + softness, density) * opacity * (1.0 - smoothstep(fade.x, fade.y, length(vPosition.xy)));
  if (alpha < 0.004) discard;
  vec3 cloud = mix(vec3(0.98, 0.98, 0.99), vec3(0.64, 0.67, 0.72), smoothstep(from, 1.0, density));
  color = vec4(mix(cloud, fogColor, smoothstep(fog.x, fog.y, length(vPosition))), alpha);
}`

/** The whole picture; the gradient follows the real horizon through any pitch and roll. */
export const skyVertex = `${head}
in vec3 position;
uniform vec3 right;
uniform vec3 up;
uniform vec3 forward;
out vec3 vDirection;
void main() {
  vDirection = forward + position.x * right + position.y * up;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`
export const skyFragment = `${head}
uniform vec3 top;
uniform vec3 horizon;
in vec3 vDirection;
out vec4 color;
void main() {
  color = vec4(mix(horizon, top, smoothstep(0.0, 0.6, normalize(vDirection).z)), 1.0);
}`

/** A line as wide as it says in pixels: WebGL has none wider than one. It is cut where it goes behind the camera. */
export const lineVertex = `${head}
in vec3 position;
in vec3 from;
in vec3 to;
in vec4 tint;
in float width;
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
uniform vec2 viewport;
uniform float near;
out vec4 vColor;
void main() {
  vColor = tint;
  vec4 a = viewMatrix * vec4(from, 1.0);
  vec4 b = viewMatrix * vec4(to, 1.0);
  float edge = -near * 1.001;
  if (a.z > edge && b.z > edge) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  if (a.z > edge) a = mix(a, b, (edge - a.z) / (b.z - a.z));
  else if (b.z > edge) b = mix(b, a, (edge - b.z) / (a.z - b.z));
  vec4 p = projectionMatrix * a;
  vec4 q = projectionMatrix * b;
  vec2 along = (q.xy / q.w - p.xy / p.w) * viewport;
  float l = length(along);
  vec2 side = l > 0.0001 ? vec2(-along.y, along.x) / l : vec2(0.0, 1.0);
  gl_Position = position.x < 0.5 ? p : q;
  gl_Position.xy += side * position.y * width / viewport * gl_Position.w;
}`
export const colorFragment = `${head}
in vec4 vColor;
out vec4 color;
void main() {
  color = vColor;
}`

/** Colored triangles that are placed as a whole. */
export const wallVertex = `${head}
in vec3 position;
in vec4 tint;
uniform mat4 modelViewMatrix;
uniform mat4 projectionMatrix;
out vec4 vColor;
void main() {
  vColor = tint;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`
/** Pictures in the scene, from one texture with its color times its alpha, each in a tint. */
export const quadVertex = `${head}
in vec3 position;
in vec2 uv;
in float opacity;
in vec3 tint;
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
out vec2 vUv;
out float vOpacity;
out vec3 vTint;
void main() {
  vUv = uv;
  vOpacity = opacity;
  vTint = tint;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}`
export const quadFragment = `${head}
uniform sampler2D map;
in vec2 vUv;
in float vOpacity;
in vec3 vTint;
out vec4 color;
void main() {
  // a picture in white takes the color it is given: the 2D map's markers, in any theme's colors
  color = texture(map, vUv) * vec4(vTint, 1.0) * vOpacity;
}`

/** A model lit in the world's directions, so that the shading stays put as it turns. */
export const modelVertex = `${head}
in vec3 position;
in vec3 normal;
uniform mat4 modelMatrix;
uniform mat4 modelViewMatrix;
uniform mat4 projectionMatrix;
uniform vec4 base;
out vec4 vColor;
const vec3 light = vec3(0.39801, 0.597022, 0.696526);
void main() {
  vec3 n = normalize((modelMatrix * vec4(normal, 0.0)).xyz);
  vColor = vec4(base.rgb * min(1.0, 0.3 + 0.7 * max(dot(n, light), 0.0)), base.a);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`
