/**
 * dots-nan-check.mjs: the shader of the dots that follow you (scene/FollowDots.tsx), given the worst it could be given,
 * drawn to float targets and read back: is any number in any pixel not a number, or endless? One such pixel is spread over
 * the whole screen by the bloom, black on a phone (#1365), and no headless picture shows it.
 *
 * Each case is looked at two ways. DRAWN: as the app draws it, blended, to a 32-bit and a 16-bit float target. BARE: every
 * number the vertex shader hands on (colour, alpha, size, place) written out for all 6,859 dots, the culled ones too, so a
 * bad one is seen where clipping would have hidden it. And both with clamp, min, max and smoothstep swapped for ones that let
 * a not-a-number through: what they do with one is up to the graphics chip, this machine's happen to answer 0, a phone's may
 * not. First the controls: a shader broken by hand must be caught both ways, or the check itself fails. A case that should
 * show dots and lights no pixel fails too: it would have proved nothing.
 *
 * No page, no server, no network: it bundles the real module and draws in an empty tab.
 *   node scripts/dots-nan-check.mjs     exit 0 all clean, 1 something found
 */
import { build } from 'esbuild'
import { chromium } from 'playwright'

const page$ = /* ts */ `
import { FloatType, HalfFloatType, Matrix4, NearestFilter, PerspectiveCamera, Points, Scene, ShaderMaterial, WebGLRenderTarget, WebGLRenderer } from 'three'
import { axisPlaces, DotFollower, dotMaterial, feedDots, ringGeometry } from './src/scene/FollowDots'
import { DOT_LOOKS } from './src/scene/dotLooks'

const HOME = { x: 1n << 84n, y: 3n << 82n, z: 5n << 80n }
const PLACES = axisPlaces({ right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } } as never)
const SIDE = 96
const gl = new WebGLRenderer({ antialias: false })
gl.setSize(SIDE, SIDE, false)
const ctx = gl.getContext()
const target = (type: number, w = SIDE, h = SIDE) => new WebGLRenderTarget(w, h, { type: type as never, minFilter: NearestFilter, magFilter: NearestFilter, depthBuffer: false })
const full = target(FloatType), half = target(HalfFloatType)
const N = 6859, BW = 83, BH = 83
const bareT = target(FloatType, BW, BH)

const badIn = (a: Float32Array) => { let n = 0; for (const v of a) if (!Number.isFinite(v)) n++; return n }
const badHalf = (a: Uint16Array) => { let n = 0; for (const v of a) if ((v & 0x7c00) === 0x7c00) n++; return n }

/** clamp, min, max and smoothstep as the worst chip may have them: a comparison with a not-a-number is false, and it stays. */
const PASS = \`
  float nmin(float a, float b) { return b < a ? b : a; }
  float nmax(float a, float b) { return b > a ? b : a; }
  float nclamp(float x, float a, float b) { return nmin(nmax(x, a), b); }
  vec3 nclamp(vec3 v, float a, float b) { return vec3(nclamp(v.x, a, b), nclamp(v.y, a, b), nclamp(v.z, a, b)); }
  float nsmooth(float a, float b, float x) { float t = nclamp((x - a) / (b - a), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
\`
const passing = (glsl: string) => PASS + glsl.replaceAll('smoothstep(', 'nsmooth(').replaceAll('clamp(', 'nclamp(').replaceAll('max(', 'nmax(').replaceAll('min(', 'nmin(')

/** The same vertex shader, each dot given a pixel of its own and its numbers written there raw. */
function bare(m: ShaderMaterial): ShaderMaterial[] {
  return ['vec4(vColour, vAlpha)', 'vec4(vPx, vPulse, gl_PointSize, 0.0)', 'gl_Position'].map((what) => new ShaderMaterial({
    uniforms: m.uniforms, defines: m.defines, depthTest: false, depthWrite: false, blending: 0 as never,
    vertexShader: m.vertexShader.replace('void main()', 'varying vec4 vOut;\\nvoid dotMain()') + \`
      void main() {
        dotMain();
        vOut = \${what};
        gl_PointSize = 1.0;
        gl_Position = vec4((vec2(mod(float(gl_VertexID), \${BW}.0), floor(float(gl_VertexID) / \${BW}.0)) + 0.5) / vec2(\${BW}.0, \${BH}.0) * 2.0 - 1.0, 0.0, 1.0);
      }\`,
    fragmentShader: 'varying vec4 vOut;\\nvoid main() { gl_FragColor = vOut; }',
  }))
}

const f32 = new Float32Array(SIDE * SIDE * 4), f16 = new Uint16Array(SIDE * SIDE * 4), fb = new Float32Array(BW * BH * 4)
const errors: string[] = []
gl.debug.onShaderError = (_g, _p, v, f) => { errors.push(String(ctx.getShaderInfoLog(v)) + String(ctx.getShaderInfoLog(f))) }

type Set = (o: { m: ShaderMaterial; cells: Float32Array; camera: PerspectiveCamera; points: Points; dots: DotFollower }) => void
interface Case { name: string; look?: string; k?: (key: string) => number | undefined; fly?: Array<[number, number, number, number]>; now?: number; elapsed?: number; set?: Set; broken?: (m: ShaderMaterial) => void; dark?: boolean }

function run(c: Case, pass: boolean) {
  let i = 0
  const dots = new DotFollower(c.k ?? (() => 1 + (i++ % 16)), () => {}, () => false, () => {})
  const fly = c.fly ?? [[0, 0, 0, 1000], [0, 0, 0, 5000]]
  for (const [x, y, z, at] of fly) dots.step(x, y, z, HOME, 0, 0, PLACES, at)
  const m = dotMaterial(DOT_LOOKS[c.look ?? 'white'])
  if (c.broken) {
    const was = m.vertexShader + m.fragmentShader
    c.broken(m)
    if (m.vertexShader + m.fragmentShader === was) errors.push(c.name + ': nothing was broken, the line it looks for has changed')
  }
  if (pass) { m.vertexShader = passing(m.vertexShader); m.fragmentShader = passing(m.fragmentShader) }
  const g = ringGeometry(dots.drawn.cells!)
  const end = fly[fly.length - 1]
  // Five seconds on, the field long up: whatever is wrong is there to be seen.
  feedDots(m.uniforms, dots, c.now ?? end[3] + 5000, c.elapsed ?? end[3] / 1000 + 5)
  // Up already, for a clock of its own; but a broken value that came through stays.
  if (c.now !== undefined && Number.isFinite(m.uniforms.uAppear.value)) m.uniforms.uAppear.value = 1
  m.uniforms.uFocus.value.copy(m.uniforms.uCentre.value)
  m.uniforms.uDpr.value = 3
  const points = new Points(g, m)
  points.frustumCulled = false; points.matrixAutoUpdate = false
  points.matrix = new Matrix4().setPosition(dots.middle[0], dots.middle[1], dots.middle[2])
  const camera = new PerspectiveCamera(70, 1, 0.05, 4000)
  // The eye exactly on the dot of the middle cell.
  camera.position.set(dots.middle[0], dots.middle[1], dots.middle[2])
  c.set?.({ m, cells: dots.drawn.cells!, camera, points, dots })
  camera.updateMatrixWorld()
  const scene = new Scene(); scene.add(points)
  const out = { name: c.name + (pass ? ' (let through)' : ''), dark: !!c.dark, drawn32: 0, drawn16: 0, bare: 0, lit: 0, speed: badIn(new Float32Array(dots.speed)) }
  gl.setClearColor(0x05060a, 1)
  gl.setRenderTarget(full); gl.clear(); gl.render(scene, camera)
  gl.readRenderTargetPixels(full, 0, 0, SIDE, SIDE, f32); out.drawn32 = badIn(f32)
  for (let p = 0; p < f32.length; p += 4) if (f32[p] + f32[p + 1] + f32[p + 2] > 0.05) out.lit++
  gl.setRenderTarget(half); gl.clear(); gl.render(scene, camera)
  gl.readRenderTargetPixels(half, 0, 0, SIDE, SIDE, f16); out.drawn16 = badHalf(f16)
  for (const b of bare(m)) { points.material = b; gl.setRenderTarget(bareT); gl.setClearColor(0, 0); gl.clear(); gl.render(scene, camera); gl.readRenderTargetPixels(bareT, 0, 0, BW, BH, fb); out.bare += badIn(fb); b.dispose() }
  g.dispose(); m.dispose()
  return out
}

const all = (v: number, t = -1e6): Set => ({ cells }) => { for (let s = 0; s < N; s++) { cells[s * 2] = v; cells[s * 2 + 1] = t } }
const BIG = 2 ** 85
const controls: Case[] = [
  { name: 'CONTROL: colour made 0/0 in the fragment shader', broken: (m) => { m.fragmentShader = m.fragmentShader.replace(/gl_FragColor = .*/, 'gl_FragColor = vec4(vec3((vAlpha - vAlpha) / (vAlpha - vAlpha)), alpha);') } },
  { name: 'CONTROL: size made 0/0 in the vertex shader', broken: (m) => { m.vertexShader = m.vertexShader.replace(/vPx = [^;]*;/, 'vPx = (uDpr - uDpr) / (uDpr - uDpr);') } },
]
const cases: Case[] = []
for (const look of Object.keys(DOT_LOOKS)) cases.push(
  { name: look + ': at rest, the eye exactly on a dot, zero speed', look },
  { name: look + ': nothing worked out yet', look, k: () => undefined },
  { name: look + ': turning, every moment of it at once', look, set: ({ cells, m }) => { m.uniforms.uNow.value = 100; for (let s = 0; s < N; s++) cells[s * 2 + 1] = 97 + (s % 400) / 100 } },
)
for (const [n, d] of [['a hair off the dot', 1e-7], ['at the near plane', 0.05], ['half a cell off', 0.5], ['far out', 60]] as const) cases.push({ name: 'the eye ' + n, set: ({ camera }) => { camera.position.z += d } })
cases.push(
  { name: 'two frames in the same instant', fly: [[0, 0, 0, 1000], [3, 1, 0, 1000], [6, 1, 0, 1000]] },
  { name: 'a clock that went back', fly: [[0, 0, 0, 5000], [3, 1, 0, 1000]] },
  { name: 'a jump across the universe', fly: [[0, 0, 0, 1000], [BIG / 4, 0, 0, 1016]] },
  { name: 'a jump out past the edge, backwards on every axis', dark: true, fly: [[0, 0, 0, 1000], [-BIG, -BIG, -BIG, 1016]] },
  { name: 'a jump, the eye left behind', dark: true, fly: [[0, 0, 0, 1000], [BIG, BIG, 0, 1016]], set: ({ camera }) => camera.position.set(0, 0, 0) },
  { name: 'a jump of 1e300 cells', dark: true, fly: [[0, 0, 0, 1000], [1e300, 0, 0, 1016]] },
  { name: 'a place that is not a number', fly: [[0, 0, 0, 1000], [NaN, 0, Infinity, 1016]] },
  { name: 'K 0 everywhere', set: all(0), dark: true }, { name: 'K 16 everywhere', set: all(16) }, { name: 'K missing (255), known long ago', set: all(255) },
  { name: 'K negative', set: all(-7) }, { name: 'K not a number', set: all(NaN) }, { name: 'K endless', set: all(Infinity) },
  { name: 'K known at no time', set: all(12, NaN) }, { name: 'K known endlessly long ago', set: all(12, -Infinity) }, { name: 'K known in the future', set: all(12, 1e9) },
)
for (const t of [0, 1e-9, 1e-3, 1e5, 1e7, 1e9, 1e20, 2e38, 1e60]) cases.push({ name: 'the clock at ' + t + ' s', now: t * 1000, elapsed: t }, { name: 'the clock at ' + t + ' s, all of it turning', now: t * 1000, elapsed: t, set: all(16, t) })
cases.push(
  { name: 'a clock that is not a number', now: NaN, elapsed: NaN }, { name: 'an endless clock', now: Infinity, elapsed: Infinity },
  { name: 'reduced motion', set: ({ m }) => { m.uniforms.uEase.value = 0.25; m.uniforms.uSpread.value = 0 } },
  { name: 'no ease at all', set: ({ m }) => { m.uniforms.uEase.value = 0; m.uniforms.uSpread.value = 0 } },
  { name: 'the first frame after a zoom', dark: true, set: ({ m }) => { m.uniforms.uAppear.value = 0 } },
  { name: 'a screen of ratio 0', set: ({ m }) => { m.uniforms.uDpr.value = 0 } },
  { name: 'the cursor across the universe', set: ({ m }) => { m.uniforms.uFocus.value.set(BIG, -BIG, BIG) } },
)
const done = { gpu: ctx.getParameter(ctx.VERSION), floatTarget: !!ctx.getExtension('EXT_color_buffer_float'), floatBlend: !!ctx.getExtension('EXT_float_blend'), controls: controls.map((c) => run(c, false)), cases: [false, true].flatMap((pass) => cases.map((c) => run(c, pass))), errors, glError: ctx.getError() }
;(window as never as { __done: unknown }).__done = done
`

const { outputFiles } = await build({ stdin: { contents: page$, resolveDir: process.cwd(), loader: 'ts' }, bundle: true, write: false, format: 'iife', target: 'es2022', logLevel: 'error', define: { 'import.meta.env': '{"DEV":false,"PROD":true,"MODE":"check"}', 'import.meta.url': '"http://localhost/"' }, loader: { '.png': 'empty', '.wasm': 'empty', '.css': 'empty', '.svg': 'empty' } })
const browser = await chromium.launch({ args: ['--no-sandbox', '--host-resolver-rules=MAP * ~NOTFOUND', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let failed = false
try {
  const ctx = await browser.newContext()
  // An empty page of this machine's own, for a place that has storage. Nothing else is answered.
  await ctx.route('**/*', (r) => r.request().url() === 'http://localhost/' ? r.fulfill({ contentType: 'text/html', body: '<!doctype html>' }) : r.abort())
  await ctx.routeWebSocket(/.*/, () => {})
  const page = await ctx.newPage()
  page.on('pageerror', (e) => console.log('page error', e.message.slice(0, 300)))
  await page.goto('http://localhost/')
  await page.addScriptTag({ content: outputFiles[0].text })
  await page.waitForFunction(() => window.__done, null, { timeout: 120000 })
  const d = await page.evaluate(() => window.__done)
  console.log(`${d.gpu}; float target ${d.floatTarget}, blending on it ${d.floatBlend}; GL error ${d.glError}`)
  for (const e of d.errors) { failed = true; console.log('SHADER', e) }
  if (!d.floatTarget) { failed = true; console.log('no float target here: nothing was checked') }
  const caught = d.controls[0].drawn32 > 0 && d.controls[0].drawn16 > 0 && d.controls[1].bare > 0
  console.log(`controls: ${d.controls.map((c) => `drawn ${c.drawn32}/${c.drawn16}, bare ${c.bare}`).join('; ')}: ${caught ? 'caught' : 'NOT CAUGHT, the check is worth nothing'}`)
  if (!caught) failed = true
  let bad = 0, empty = 0
  for (const c of d.cases) { const n = c.drawn32 + c.drawn16 + c.bare + c.speed; const none = !c.dark && c.lit === 0; if (n) bad++; if (none) empty++; if (n || none || process.env.ALL) console.log(`${n ? 'BAD  ' : none ? 'EMPTY' : 'clean'} ${c.name}: drawn ${c.drawn32} and ${c.drawn16}, bare ${c.bare}, lit pixels ${c.lit}`) }
  console.log(`${d.cases.length} cases, ${bad} with a number that is none, ${empty} that drew nothing and should have`)
  if (bad || empty) failed = true
} finally { await browser.close() }
process.exit(failed ? 1 : 0)
