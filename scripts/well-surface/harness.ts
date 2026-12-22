/**
 * harness.ts - a gravity well's core alone on a page, drawn by the app's own mesh and shader (src/scene/wellCore.ts),
 * for a walker set anywhere on it: the pictures and measurements of scripts/well-surface-shots.mjs. No app, no store,
 * no network.
 */
import { BufferAttribute, BufferGeometry, Color, FloatType, Mesh, PerspectiveCamera, Points, PointsMaterial, Raycaster, RGBAFormat, Scene, ShaderMaterial, Sphere, SphereGeometry, Vector2, Vector3, WebGLRenderer, WebGLRenderTarget, Vector4 } from 'three'
import { latticeOf } from '../../src/scene/wellSurface'
import { coreFragment, coreGeometry, coreMesh, coreMeshInset, coreQuads, coreQuadsSeen, CORE_FAR, CORE_VERTEX, surfaceAmount } from '../../src/scene/wellCore'
import { silverUniforms, SILVER_FUNCTIONS } from '../../src/scene/silverEnv'
import { CANDIDATES } from './candidates'

/** Today's core, as on v2 before this change: its 40 by 20 ball and its shader, word for word. */
const OLD_GEOMETRY = new SphereGeometry(1, 40, 20)
const OLD_VERTEX = `
varying vec3 vWorld;
varying vec3 vN;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * w;
}`
const OLD_FRAGMENT = `
uniform float uFade;
uniform float uReflOn;
uniform samplerCube uRefl;
uniform float uReflD;
uniform vec3 uCentre;
varying vec3 vWorld;
varying vec3 vN;
${SILVER_FUNCTIONS}
void main() {
  vec3 N = normalize(vN);
  vec3 I = normalize(vWorld - cameraPosition);
  vec3 R = reflect(I, N);
  float w = max(length(fwidth(normalize(goldSkyFrame * R))), 1e-5);
  vec3 c = silverAt(I, N, w);
  vec3 P = vWorld - uCentre;
  float along = dot(P, R);
  float out2 = max(uReflD * uReflD - dot(P, P), 0.0);
  vec3 way = P + R * (sqrt(along * along + out2) - along);
  vec3 view = textureLod(uRefl, way, 0.0).rgb;
  float lum = dot(view, vec3(0.299, 0.587, 0.114));
  vec3 mirror = mix(vec3(lum), view, 0.8) * vec3(0.93, 0.95, 0.99);
  c = mix(c, min(c * 0.3 + mirror, vec3(0.95)), uReflOn);
  gl_FragColor = vec4(c, uFade);
  #include <colorspace_fragment>
}`
/** Only the marks, white on black, over nothing: for measuring where a mark is. */
const MASK_TAIL = `
void main() {
  highp vec3 P = vWorld - uCentre;
  highp float pl = max(length(P), 1e-6);
  vec3 out3 = P / pl;
  highp float rc = pl * uGib;
  highp vec3 p = out3 * rc;
  float px = clamp(max(length(dFdx(p)), length(dFdy(p))), 1e-5, 1e4);
  float shade = 0.0; vec3 light = vec3(0.0);
  wellSurface(p, out3, rc, length(cameraPosition - vWorld) * uGib, px, normalize(cameraPosition - vWorld), shade, light);
  shade *= uDetail; light *= uDetail;
  gl_FragColor = vec4(vec3(clamp(shade + dot(light, vec3(1.0)), 0.0, 1.0)), 1.0);
}`

const canvas = document.querySelector('canvas') as HTMLCanvasElement
const gl = new WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: true })
const scene = new Scene()
scene.background = new Color(0x020308)
const camera = new PerspectiveCamera(55, 1, 0.05, 4000)

// A still sky of faint stars, far off: they move only when you turn, as the app's sky does.
{
  const n = 900
  const pos = new Float32Array(n * 3)
  let seed = 7
  const rnd = (): number => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296 }
  for (let i = 0; i < n; i++) {
    const z = rnd() * 2 - 1, a = rnd() * Math.PI * 2, r = Math.sqrt(1 - z * z)
    pos.set([r * Math.cos(a) * 3000, z * 3000, r * Math.sin(a) * 3000], i * 3)
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(pos, 3))
  scene.add(new Points(g, new PointsMaterial({ color: 0x8f9bb8, size: 1.6, sizeAttenuation: false })))
}

const materials = new Map<string, ShaderMaterial>()
function material(look: string): ShaderMaterial {
  const had = materials.get(look)
  if (had) return had
  const mask = look.endsWith(':mask')
  const name = mask ? look.slice(0, -5) : look
  const frag = name === 'today' ? OLD_FRAGMENT : mask ? coreFragment(CANDIDATES[name]).replace(/void main\(\) \{[\s\S]*$/, MASK_TAIL) : coreFragment(CANDIDATES[name])
  const m = new ShaderMaterial({
    vertexShader: name === 'today' ? OLD_VERTEX : CORE_VERTEX, fragmentShader: frag,
    uniforms: { uFade: { value: 1 }, uReflOn: { value: 0 }, uRefl: { value: null }, uReflD: { value: 1 }, uCentre: { value: new Vector3() }, uGib: { value: 1 }, uDetail: { value: 1 }, uLattice: { value: new Vector4(1, 1, 1, 0) }, ...silverUniforms() },
    toneMapped: false, fog: false,
  })
  materials.set(look, m)
  return m
}

const ball = new Mesh(OLD_GEOMETRY, material('today'))
scene.add(ball)

export interface Shot {
  /** today, none, arcs, inlays, brushed; with ":mask" only the marks. */
  look: string
  /** The ball's radius, gibsons. */
  rc: number
  /** Gibsons walked along the path, the eye's height over the true sphere, and how far the eye looks down, degrees. */
  walked?: number
  eye?: number
  down?: number
  /** Turned this far to the left of the way walked, degrees. */
  turn?: number
  /** Where the walk starts and which way it goes: two ways, made square to each other here. */
  from?: [number, number, number]
  toward?: [number, number, number]
  /** Drawing units to a gibson (the app's zoom), and where the ball's centre is drawn. */
  unit?: number
  centre?: [number, number, number]
  /** The camera's upright field of view, degrees. */
  fov?: number
  /** today's mesh under a new look, or the new mesh under today's. */
  mesh?: 'old' | 'new'
  /** Quads along a face, in place of the core's own. */
  quads?: number
  /** How much of the marks to show; the core's own share by its size when left out. */
  detail?: number
}

const u0 = new Vector3(), t0 = new Vector3(), up = new Vector3(), fwd = new Vector3(), left = new Vector3(), look = new Vector3(), at = new Vector3()

/** Draw one picture: the walker `walked` gibsons along a great circle of the ball. */
export function draw(s: Shot): { inset: number; quads: number } {
  const unit = s.unit ?? 1
  const c = s.centre ?? [0, 0, 0]
  const name = s.look.replace(/:mask$/, '')
  const old = s.mesh ? s.mesh === 'old' : name === 'today'
  ball.geometry = old ? OLD_GEOMETRY : s.quads ? coreMesh(s.quads) : coreGeometry(s.rc)
  const m = material(s.look)
  ball.material = m
  ball.position.set(c[0], c[1], c[2])
  ball.scale.setScalar(s.rc * unit)
  ;(m.uniforms.uCentre.value as Vector3).copy(ball.position)
  m.uniforms.uGib.value = 1 / unit
  m.uniforms.uDetail.value = s.detail ?? surfaceAmount(s.rc)
  ;(m.uniforms.uLattice.value as Vector4).fromArray(latticeOf(s.rc))
  u0.set(...(s.from ?? [0.31, 0.83, 0.46])).normalize()
  t0.set(...(s.toward ?? [0.74, -0.1, -0.66]))
  t0.addScaledVector(u0, -t0.dot(u0)).normalize()
  const a = (s.walked ?? 0) / s.rc
  up.copy(u0).multiplyScalar(Math.cos(a)).addScaledVector(t0, Math.sin(a))
  fwd.copy(t0).multiplyScalar(Math.cos(a)).addScaledVector(u0, -Math.sin(a))
  left.crossVectors(up, fwd)
  const turn = ((s.turn ?? 0) * Math.PI) / 180
  look.copy(fwd).multiplyScalar(Math.cos(turn)).addScaledVector(left, Math.sin(turn))
  const down = ((s.down ?? 0) * Math.PI) / 180
  camera.position.copy(up).multiplyScalar((s.rc + (s.eye ?? 1.6)) * unit).add(ball.position)
  at.copy(look).multiplyScalar(Math.cos(down)).addScaledVector(up, -Math.sin(down)).add(camera.position)
  // Looking straight down, the way walked is the top of the picture.
  camera.up.copy(Math.abs(down) > 1.5 ? look : up)
  camera.fov = s.fov ?? 55
  camera.aspect = canvas.width / canvas.height
  camera.near = 0.02 * unit
  camera.far = 4000
  camera.updateProjectionMatrix()
  camera.lookAt(at)
  gl.render(scene, camera)
  return { inset: old ? NaN : coreMeshInset(coreQuads(s.rc)) * s.rc, quads: old ? 40 : coreQuads(s.rc) }
}

/** The canvas at `w` by `h` CSS pixels and `dpr` drawn pixels to one. */
export function size(w: number, h: number, dpr = 1): void {
  gl.setPixelRatio(dpr)
  gl.setSize(w, h, true)
}

/** The picture just drawn, RGBA rows from the bottom. */
export function pixels(): { w: number; h: number; data: Uint8Array } {
  const c = gl.getContext()
  const w = c.drawingBufferWidth, h = c.drawingBufferHeight
  const data = new Uint8Array(w * h * 4)
  c.readPixels(0, 0, w, h, c.RGBA, c.UNSIGNED_BYTE, data)
  return { w, h, data }
}

/** Milliseconds a frame of `s` takes, drawn `n` times and read back once each so it is really made. */
export function cost(s: Shot, n = 12): number {
  const c = gl.getContext()
  const one = new Uint8Array(4)
  draw(s); c.readPixels(0, 0, 1, 1, c.RGBA, c.UNSIGNED_BYTE, one)
  const t = performance.now()
  for (let i = 0; i < n; i++) { draw({ ...s, walked: (s.walked ?? 0) + i * 0.3 }); c.readPixels(0, 0, 1, 1, c.RGBA, c.UNSIGNED_BYTE, one) }
  return (performance.now() - t) / n
}

/** Any shader that did not compile, as the driver says it. */
export function problems(): string[] {
  const out: string[] = []
  const c = gl.getContext()
  for (const p of gl.info.programs ?? []) {
    const prog = (p as unknown as { program: WebGLProgram }).program
    if (!c.getProgramParameter(prog, c.LINK_STATUS)) out.push(c.getProgramInfoLog(prog) ?? 'link failed')
  }
  return out
}

const ray = new Raycaster(), ndc = new Vector2(), hit = new Vector3(), sphere = new Sphere()

/** The way out of the ball (unit, from its centre) of the point drawn at CSS pixel x, y of the last picture; null off the ball. */
export function onBall(x: number, y: number): [number, number, number] | null {
  const c = gl.domElement
  ndc.set((x / c.clientWidth) * 2 - 1, 1 - (y / c.clientHeight) * 2)
  ray.setFromCamera(ndc, camera)
  sphere.center.copy(ball.position)
  sphere.radius = ball.scale.x
  if (!ray.ray.intersectSphere(sphere, hit)) return null
  hit.sub(ball.position).normalize()
  return [hit.x, hit.y, hit.z]
}

/** Where the point of the ball that way out is drawn in the last picture, CSS pixels. */
export function onScreen(way: [number, number, number]): { x: number; y: number } {
  const c = gl.domElement
  hit.set(...way).multiplyScalar(ball.scale.x).add(ball.position).project(camera)
  return { x: ((hit.x + 1) / 2) * c.clientWidth, y: ((1 - hit.y) / 2) * c.clientHeight }
}

/**
 * Where a core of `rc` gibsons changes its mesh as you go away, on a screen `focal` pixels deep: gibsons over its
 * surface, and the quads before and after. `deepPx` in place of the app's own.
 */
export function changes(rc: number, focal: number, deepPx: number = CORE_FAR.deepPx): { off: number; px: number; from: number; to: number }[] {
  const out: { off: number; px: number; from: number; to: number }[] = []
  let had = coreQuads(rc)
  for (let off = CORE_FAR.off; off < 20000; off *= 1.002) {
    const px = (rc / Math.sqrt((rc + off) ** 2 - rc * rc)) * focal
    // As if the screen were that much finer: the rule itself is the app's.
    const n = coreQuadsSeen(rc, off, px * (CORE_FAR.deepPx / deepPx), had)
    if (n !== had) { out.push({ off, px, from: had, to: n }); had = n }
  }
  return out
}

let floats: WebGLRenderTarget | null = null

/** How many pixels of `s`, drawn into a float picture, are not a number or lie outside 0 to 1. */
export function notNumbers(s: Shot): number {
  const c = gl.domElement
  if (!floats || floats.width !== c.width || floats.height !== c.height) { floats?.dispose(); floats = new WebGLRenderTarget(c.width, c.height, { type: FloatType, format: RGBAFormat }) }
  gl.setRenderTarget(floats)
  draw(s)
  const data = new Float32Array(c.width * c.height * 4)
  gl.readRenderTargetPixels(floats, 0, 0, c.width, c.height, data)
  gl.setRenderTarget(null)
  let bad = 0
  for (let i = 0; i < data.length; i++) if (!(data[i] >= 0 && data[i] <= 1.0001)) bad++
  return bad
}

Object.assign(window, { well: { draw, size, pixels, cost, problems, onBall, onScreen, notNumbers, changes, looks: Object.keys(CANDIDATES) } })
