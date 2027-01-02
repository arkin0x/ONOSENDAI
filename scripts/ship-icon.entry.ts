/**
 * ship-icon.entry.ts: THE SHIP BAY, where every ship's hotbar picture is taken (scripts/ship-icon.mjs). Served by the
 * dev server and never part of the app.
 *
 * One bay for every ship, now and later (owner, 2026-12-22: "the angles should be consistent for every ship hotbar icon,
 * like you're taking a picture from the corner of a ship bay and the ship is parked in the same spot", "accounting for
 * size with zoom of course"):
 *   - THE CAMERA NEVER MOVES. It stands in one corner of the bay, a little above, and every ship is parked with its
 *     middle on the same mark, facing the same way, its nose toward the camera and to one side.
 *   - A small ship and a large one fill the picture alike by ZOOM alone: a narrower or wider lens from that same spot,
 *     turned to centre the ship's outline as seen from there. The outline is the measure (not the longest side), so a
 *     long thin ship and a wide one both fill the frame. Nothing about the viewpoint changes from ship to ship.
 *   - THE REAL LOOK: the ship's own outside as the game draws it (lib/ships/outside.ts), in its own black metal
 *     (skiff/metal.ts), with somebody aboard so its lights are on, a breathing light caught at its brightest. Black metal is seen by what it mirrors, so the bay
 *     gives it long soft strips of light overhead, a low band along the far wall for the rim, and a dark floor. The
 *     body stays black; the edges read as bright clean lines.
 *   - CLEAR BEHIND, BUT FOR THE BAY'S BACK LIGHT: black on a dark slot shows only with light behind it, so a soft pool
 *     of cool light stands behind the middle of the hull and fades to nothing well inside the picture's edges. No box,
 *     no floor, no shadow, no outline drawn on.
 *   - MADE FOR THE SIZE IT IS SEEN AT (about 38 pixels): the hull fills nine tenths of the picture, and hair-thin tips
 *     (a nose probe, a fin's point) may run past the edge; the hull's hairline panel seams are left out, since they
 *     average to gray that small, so black stays black under a few broad highlights; and the ship's own lights glow,
 *     as the game's bloom makes them, so each ship has its colour at a glance.
 *
 *   ?ship=<id>   the ship kind's id (lib/ships/shipDef.ts)
 *   &size=192    the picture's side in pixels   &ss=4  how many times finer it is drawn before it is brought down
 *   &fill=0.9    how much of the frame the hull fills      &thin=3  parts thinner than this (of 256) do not count as hull
 *   &calm=0      keep the panel seams (for a large picture)   &pool=0  no back light   &glow=0  no glow   &power=1  engines on
 *   &back=1      for looking only: the bay's light drawn behind the ship, so what the metal mirrors can be seen
 */
import { BackSide, Box3, Color, CubeTexture, DataTexture, DataUtils, FloatType, GLSL3, Group, HalfFloatType, LinearFilter, Mesh, MeshBasicMaterial, NearestFilter, NoBlending, OrthographicCamera, PerspectiveCamera, PlaneGeometry, RGBAFormat, Scene, ShaderMaterial, SphereGeometry, Vector3, WebGLRenderTarget, WebGLRenderer, type Material, type Object3D } from 'three'
import { shipFlight } from '../src/lib/ships/flight'
import { shipOutside } from '../src/lib/ships/outside'
import { shipKind } from '../src/lib/ships/shipDef'
import { SHIP_PARTS } from '../src/lib/ships/looks'
import { cubeDirection } from '../src/lib/ships/skiff/sky'

const q = new URLSearchParams(location.search)
const W = window as unknown as Record<string, unknown>
const num = (k: string, d: number): number => (q.has(k) ? Number(q.get(k)) : d)

// ---- THE BAY -------------------------------------------------------------------------------------------------------
/** Where every ship's middle is parked. The nose points along -Z from here, as every ship's outside is built. */
export const BAY_MARK: readonly [number, number, number] = [0, 0, 0]
/** Where the camera stands, for every ship: ahead of the nose and off to one side, a little above, well back. */
export const BAY_CAMERA: readonly [number, number, number] = [num('cx', -25), num('cy', 34), num('cz', -32)]
/** How much of the frame a ship's outline fills, on its longer side. */
export const BAY_FILL = 0.9

/** The bay's lights, each as a gain; the address bar can try others (&strip= &wide= &rim= &wall= &fall= &wash= &floor= &side=). */
// As set here they suit the small picture, whose hull has no panels to break the light up; ship-icon.mjs gives the large one more.
const K = { strip: num('strip', 1.6), wide: num('wide', 0.13), rim: num('rim', 6), wall: num('wall', 0.2), fall: num('fall', 0.5), wash: num('wash', 0.2), floor: num('floor', 0.1), side: num('side', 1) }
const mix = (a: number, b: number, t: number): number => a + (b - a) * t
const smooth = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
const bell = (x: number, w: number): number => Math.exp(-(x * x) / (w * w))

/**
 * What the black metal sees in the unit direction (x, y, z); `r` is how blurred, 0 a mirror to 1 a soft glow. A dark
 * bay: five long strips of light overhead running the ship's length, one low band along the far wall (it is what a
 * surface turned away from the camera mirrors, so it draws the rim), a soft panel on the camera's side, and a dark
 * polished floor that shows all of it dimly.
 */
export function bayAt(x: number, y: number, z: number, r: number, out: number[]): void {
  // The floor is dark and polished: it shows the bay above it, dimly.
  const floor = y < 0
  if (floor) y = -y
  const up = y * 0.5 + 0.5
  let c = mix(0.0025, 0.011, up * up)
  // Five long strips overhead, running the ship's length.
  if (y > 0.02) {
    const u = x / y, w = z / y, wide = mix(K.wide, 0.5, r), ends = smooth(7.5, 4.5, Math.abs(w)) * smooth(0.02, 0.16, y)
    c += (bell(u + 3.1, wide) * 0.8 + bell(u + 1.55, wide) * 1.0 + bell(u - 0.1, wide) * 1.25 + bell(u - 1.75, wide) * 0.9 + bell(u - 3.3, wide) * 0.8) * ends * mix(2.6, 0.55, r) * K.strip
  }
  // The far wall, away from the camera's corner: one low bright band (what a surface turned away from the camera
  // mirrors: the rim), and above it a soft glow that fades upward, so a flat top shows a sheen that is not one flat tone.
  const far = smooth(-0.15, 0.7, x * 0.62 + z * 0.78)
  c += bell(y - 0.1, mix(0.05, 0.3, r)) * far * mix(2.2, 0.5, r) * K.rim
  c += far * smooth(0.02, 0.12, y) * Math.exp(-Math.max(0, y - 0.12) / K.fall) * K.wall
  // A broad soft panel high on the camera's side, so the faces turned to the camera are not a void.
  const near = Math.max(0, -x * 0.5 + y * 0.6 - z * 0.62)
  c += near * near * near * near * K.wash
  // And a dim glow on the side wall behind the camera's shoulder: an upright side (a fin) shows it in the floor.
  c += smooth(0.2, 0.8, -x * 0.7 + z * 0.5) * Math.exp(-y / 0.4) * K.side
  if (floor) c *= K.floor
  out[0] = c * 0.9; out[1] = c * 0.95; out[2] = c
}

function bayMaps(): CubeTexture[] {
  const c = [0, 0, 0], one = DataUtils.toHalfFloat(1)
  return ([[256, 0.03], [64, 0.3], [16, 1]] as const).map(([size, blur]) => {
    const faces: DataTexture[] = []
    for (let f = 0; f < 6; f++) {
      const data = new Uint16Array(size * size * 4)
      for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
        const d = cubeDirection(f, ((i + 0.5) / size) * 2 - 1, ((j + 0.5) / size) * 2 - 1)
        bayAt(d[0], d[1], d[2], blur, c)
        const o = (j * size + i) * 4
        data[o] = DataUtils.toHalfFloat(c[0]); data[o + 1] = DataUtils.toHalfFloat(c[1]); data[o + 2] = DataUtils.toHalfFloat(c[2]); data[o + 3] = one
      }
      faces.push(new DataTexture(data, size, size, RGBAFormat, HalfFloatType))
    }
    const cube = new CubeTexture(faces as unknown as HTMLImageElement[])
    cube.format = RGBAFormat; cube.type = HalfFloatType; cube.minFilter = LinearFilter; cube.magFilter = LinearFilter; cube.generateMipmaps = false; cube.needsUpdate = true
    return cube
  })
}

// ---- THE PICTURE ---------------------------------------------------------------------------------------------------
const FULL_V = `out vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`
/**
 * The fine picture brought down to the slot's size: each pixel is the mean of its square of fine ones. uMode 0: the
 * ship as the game shows linear light (sRGB), with how much of the pixel is solid ship in alpha. uMode 1: only what
 * glows (the pixels the game's bloom would take: tagged in alpha, or bright and strongly coloured), in linear light.
 */
const DOWN_F = `precision highp float; uniform sampler2D uShip; uniform sampler2D uSolid; uniform int uFine; uniform int uMode; in vec2 vUv; out vec4 o;
vec3 shown(vec3 c) { c = clamp(c, 0.0, 1.0); return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
void main() { ivec2 at = ivec2(gl_FragCoord.xy) * uFine; vec3 sum = vec3(0.0); float solid = 0.0;
  for (int j = 0; j < uFine; j++) for (int i = 0; i < uFine; i++) { vec4 t = texelFetch(uShip, at + ivec2(i, j), 0); vec3 c = max(t.rgb, vec3(0.0));
    if (uMode == 0) { sum += shown(c); solid += texelFetch(uSolid, at + ivec2(i, j), 0).r; }
    else { float hi = max(c.r, max(c.g, c.b)), lo = min(c.r, min(c.g, c.b)); sum += min(c, vec3(4.0)) * max(step(0.5, t.a) * step(0.2, hi), smoothstep(0.35, 0.6, (hi - lo) / max(hi, 1e-4)) * smoothstep(0.2, 0.5, hi)); } }
  float n = float(uFine * uFine); o = vec4(sum / n, solid / n); }`
/** The picture put together: the bay's back light, the ship over it, and the glow of the ship's own lights over both. */
const LAST_F = `precision highp float; uniform sampler2D uShip; uniform sampler2D uGlow; uniform float uPool; uniform float uGain; uniform float uBack; uniform float uSize; in vec2 vUv; out vec4 o;
vec3 shown(vec3 c) { c = clamp(c, 0.0, 1.0); return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
void main() { ivec2 at = ivec2(gl_FragCoord.xy); vec4 ship = texelFetch(uShip, at, 0);
  // The glow: what glows, spread as the game's bloom spreads it, about a twentieth of the picture wide.
  vec3 g = vec3(0.0); float w = 0.0; float s = uSize / 192.0;
  for (int j = -12; j <= 12; j++) for (int i = -12; i <= 12; i++) { float k = exp(-float(i * i + j * j) / 26.0); g += k * texture(uGlow, (gl_FragCoord.xy + vec2(float(i), float(j)) * s) / uSize).rgb; w += k; }
  vec3 glow = shown(g / w * uGain);
  // The back light: brightest behind the middle, gone before the edges.
  float d = length((vUv - 0.5) * vec2(1.0, 1.15)) / 0.46; float p = 1.0 - smoothstep(0.0, 1.0, d); p = p * p * uPool;
  vec3 c = ship.rgb + vec3(0.5, 0.74, 1.0) * p * (1.0 - ship.a) + glow;
  float a = max(uBack, max(ship.a + p * (1.0 - ship.a), max(c.r, max(c.g, c.b))));
  o = vec4(min(c, vec3(a)), min(a, 1.0)); }`

function main(): void {
  const id = q.get('ship') ?? ''
  const look = shipOutside(id)
  if (!look) { W.__error = `no ship kind "${id}" has an outside (src/lib/ships/outside.ts)`; W.__ready = true; return }
  const size = num('size', 192), fine = Math.max(1, Math.round(num('ss', 4))), big = size * fine
  const canvas = document.getElementById('view') as HTMLCanvasElement
  const gl = new WebGLRenderer({ canvas, antialias: false, alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: true })
  gl.setPixelRatio(1); gl.setSize(size, size, false); gl.setClearColor(new Color(0), 0)
  // Somebody aboard and standing still: its lights on, its fire at rest (&power=1: on the first throttle step).
  const steps = shipKind(id)?.steps ?? [0], go = num('power', 0) > 0 ? steps[Math.min(1, steps.length - 1)] : 0
  shipFlight.seated = true; shipFlight.kind = id; shipFlight.step = go > 0 ? 1 : 0; shipFlight.speed = go; shipFlight.asked = go; shipFlight.burn = 0; shipFlight.fuel = 1; shipFlight.fuelLow = false
  const scene = new Scene()
  const built = look.build()
  const holder = new Group(); holder.add(built.object); scene.add(holder)
  // The bay's light in the metal, in place of the game's sky. And for the small picture the hull's panels are left
  // out (their seams, their fasteners, their different shades): this picture's copy of the metal only.
  const maps = bayMaps(), calm = num('calm', 1) > 0
  const PANELS = 'if (vF.z > 0.0) {'
  let calmed = 0
  const wear = (): void => built.object.traverse((o) => {
    const m = (o as Mesh).material as ShaderMaterial | undefined
    // A ship of plain lit materials (the Cyber Hornet's) mirrors the same bay: the sharpest of its maps.
    // The bay's maps are as bright as the black metal's shader wants them: a plain material takes them at `lit` of its own
    // strength (&lit=0.375), so its sheen reads as the others' does.
    const lit = m as unknown as { isMeshStandardMaterial?: boolean; envMap: CubeTexture | null; envMapIntensity: number; needsUpdate: boolean; userData: Record<string, number> } | undefined
    // A material that writes the world bloom's tag in place of its alpha (TRIARCH's chrome: lib/ships/triarch/body.ts
    // tagged) is drawn whole here: the bay has no bloom after it, and the tag would leave a hole in the picture.
    const tag = m as unknown as { userData?: Record<string, unknown>; onBeforeCompile: () => void; customProgramCacheKey: () => string; needsUpdate: boolean } | undefined
    if (tag?.userData?.bloomTag) { tag.userData.bloomTag = false; tag.onBeforeCompile = () => undefined; tag.customProgramCacheKey = () => 'bay-whole'; tag.needsUpdate = true }
    if (lit && lit.isMeshStandardMaterial && lit.envMap !== maps[0]) {
      lit.userData.bayEnv ??= lit.envMapIntensity
      lit.envMap = maps[0]; lit.envMapIntensity = lit.userData.bayEnv * num('lit', 0.375); lit.needsUpdate = true
    }
    if (!m || !m.uniforms || !m.uniforms.uSky0) return
    m.uniforms.uSky0.value = maps[0]; m.uniforms.uSky1.value = maps[1]; m.uniforms.uSky2.value = maps[2]
    if (calm && m.fragmentShader.includes(PANELS)) { m.fragmentShader = m.fragmentShader.replace(PANELS, 'tint *= 0.6; if (false) {'); m.needsUpdate = true; calmed++ }
  })
  wear()
  // Parked: its middle on the mark.
  scene.updateMatrixWorld(true)
  const solidOf = (o: Object3D): boolean => { const m = (o as Mesh).material as Material | undefined; return !!(o as Mesh).isMesh && !!m && (m.depthWrite || (m as ShaderMaterial).uniforms?.uSky0 !== undefined) && o.visible }
  const points: Vector3[] = []
  const box = new Box3()
  built.object.traverse((o) => { if (!solidOf(o)) return; const p = (o as Mesh).geometry.getAttribute('position'); for (let i = 0; i < p.count; i++) { const v = new Vector3().fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld); points.push(v); box.expandByPoint(v) } })
  const middle = box.getCenter(new Vector3())
  holder.position.set(BAY_MARK[0] - middle.x, BAY_MARK[1] - middle.y, BAY_MARK[2] - middle.z)
  for (const p of points) p.add(holder.position)
  // The ship as a plain shape: every solid part white on nothing.
  const white = new MeshBasicMaterial({ color: 0xffffff })
  const shape = (target: WebGLRenderTarget, camera: PerspectiveCamera): void => {
    const kept: Array<[Mesh, Material | Material[]]> = [], hidden: Object3D[] = []
    scene.traverse((o) => { const m = o as Mesh; if (!m.isMesh) return; if (solidOf(o)) { kept.push([m, m.material]); m.material = white } else if (o.visible) { hidden.push(o); o.visible = false } })
    gl.setRenderTarget(target); gl.setClearColor(0, 0); gl.clear(); gl.render(scene, camera)
    for (const [m, was] of kept) m.material = was
    for (const o of hidden) o.visible = true
    gl.setRenderTarget(null)
  }
  // The lens: from the camera's one spot, turned to centre the outline and narrowed until it fills the frame.
  const camera = new PerspectiveCamera(20, 1, 1, 400)
  camera.position.set(...BAY_CAMERA)
  const aim = new Vector3(...BAY_MARK), fill = num('fill', BAY_FILL), away = camera.position.distanceTo(new Vector3(...BAY_MARK))
  let half = 0.1
  const lens = (x0: number, x1: number, y0: number, y1: number, share: number): void => {
    half = Math.max(x1 - x0, y1 - y0) / 2 / share
    // Turn toward the outline's centre: a point ahead of the camera, moved across by where the centre is seen.
    aim.set((x0 + x1) / 2, (y0 + y1) / 2, -1).multiplyScalar(away).applyMatrix4(camera.matrixWorld)
    camera.fov = (Math.atan(half) * 360) / Math.PI; camera.lookAt(aim); camera.updateProjectionMatrix(); camera.updateMatrixWorld(true)
  }
  for (let pass = 0; pass < 8; pass++) {
    camera.lookAt(aim); camera.updateMatrixWorld(true)
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
    const v = new Vector3()
    for (const p of points) { v.copy(p).applyMatrix4(camera.matrixWorldInverse); const tx = v.x / -v.z, ty = v.y / -v.z; if (tx < x0) x0 = tx; if (tx > x1) x1 = tx; if (ty < y0) y0 = ty; if (ty > y1) y1 = ty }
    lens(x0, x1, y0, y1, 0.96)
  }
  // The HULL is the measure, not its hair-thin tips: the shape is drawn small, whatever is thinner than `thin` pixels
  // of 256 is worn away, and the lens is set again on what is left. The tips may then run past the picture's edge.
  const thin = Math.round(num('thin', 3))
  if (thin > 0) {
    const N = 256, small = new WebGLRenderTarget(N, N), px = new Uint8Array(N * N * 4)
    shape(small, camera); gl.readRenderTargetPixels(small, 0, 0, N, N, px); small.dispose()
    const on = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < N && y < N && px[(y * N + x) * 4] > 127
    const h = Math.floor(thin / 2)
    let x0 = N, x1 = -1, y0 = N, y1 = -1
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      let thick = true
      for (let j = -h; j <= h && thick; j++) for (let i = -h; i <= h; i++) if (!on(x + i, y + j)) { thick = false; break }
      if (thick) { if (x - h < x0) x0 = x - h; if (x + h > x1) x1 = x + h; if (y - h < y0) y0 = y - h; if (y + h > y1) y1 = y + h }
    }
    if (x1 > x0 && y1 > y0) { const t = (n: number): number => ((n / N) * 2 - 1) * half; lens(t(x0), t(x1 + 1), t(y0), t(y1 + 1), fill) }
  }
  if (q.has('back')) {
    const dome = new Mesh(new SphereGeometry(300, 48, 32), new ShaderMaterial({ uniforms: { uSky: { value: maps[0] } }, side: BackSide, depthWrite: false,
      vertexShader: `varying vec3 vD; void main() { vD = position; gl_Position = projectionMatrix * viewMatrix * vec4(position + cameraPosition, 1.0); }`,
      fragmentShader: `uniform samplerCube uSky; varying vec3 vD; void main() { gl_FragColor = vec4(textureCube(uSky, normalize(vD)).rgb, 0.0); }` }))
    dome.renderOrder = -10; dome.frustumCulled = false; scene.add(dome)
  }
  // Drawn fine, in linear light as the game draws it; and once more as a plain shape, for where the ship is solid.
  const ctx = gl.getContext()
  const float = !!(ctx.getExtension('EXT_color_buffer_half_float') || ctx.getExtension('EXT_color_buffer_float'))
  const near = { magFilter: NearestFilter, minFilter: NearestFilter } as const
  const fineShip = new WebGLRenderTarget(big, big, { type: float ? HalfFloatType : FloatType, samples: 4, ...near })
  const flat = new WebGLRenderTarget(big, big, { type: HalfFloatType, ...near }), flatSolid = new WebGLRenderTarget(big, big, near)
  const smallShip = new WebGLRenderTarget(size, size, { type: HalfFloatType, ...near }), smallGlow = new WebGLRenderTarget(size, size, { type: HalfFloatType, magFilter: LinearFilter, minFilter: LinearFilter })
  const post = new OrthographicCamera(-1, 1, 1, -1, 0, 1)
  const pass = (frag: string, uniforms: Record<string, { value: unknown }>): { scene: Scene; material: ShaderMaterial } => {
    const material = new ShaderMaterial({ glslVersion: GLSL3, uniforms, vertexShader: FULL_V, fragmentShader: frag, blending: NoBlending, depthTest: false })
    const sc = new Scene(); sc.add(new Mesh(new PlaneGeometry(2, 2), material)); return { scene: sc, material }
  }
  const copy = pass(`precision highp float; uniform sampler2D uT; in vec2 vUv; out vec4 o; void main() { o = texture(uT, vUv); }`, { uT: { value: fineShip.texture } })
  const down = pass(DOWN_F, { uShip: { value: flat.texture }, uSolid: { value: flatSolid.texture }, uFine: { value: fine }, uMode: { value: 0 } })
  const last = pass(LAST_F, { uShip: { value: smallShip.texture }, uGlow: { value: smallGlow.texture }, uPool: { value: q.has('back') ? 0 : num('pool', 0.55) }, uGain: { value: num('glow', 2.2) }, uBack: { value: q.has('back') ? 1 : 0 }, uSize: { value: size } })
  const draw = (): void => {
    gl.setRenderTarget(fineShip); gl.setClearColor(0, 0); gl.clear(); gl.render(scene, camera)
    // Out of the many-sampled picture into a plain one the next step can read a texel at a time.
    gl.setRenderTarget(flat); gl.clear(); gl.render(copy.scene, post)
    shape(flatSolid, camera)
    down.material.uniforms.uMode.value = 0; gl.setRenderTarget(smallShip); gl.clear(); gl.render(down.scene, post)
    down.material.uniforms.uMode.value = 1; gl.setRenderTarget(smallGlow); gl.clear(); gl.render(down.scene, post)
    gl.setRenderTarget(null); gl.clear(); gl.render(last.scene, post)
  }
  let frame = 0
  const frames = num('frames', 12)
  const tick = (): void => {
    wear(); draw(); frame++
    if (frame < frames) { setTimeout(tick, 60); return }
    // A light that breathes (the Sailfin's core, `uBeat` in sailfin/lights.ts) is caught at its brightest.
    let beat = 1
    built.object.traverse((o) => { const u = ((o as Mesh).material as ShaderMaterial | undefined)?.uniforms?.uBeat; if (u) beat = Math.min(beat, u.value as number) })
    if (beat < 0.97 && frame < frames + 400) { setTimeout(tick, 60); return }
    const parts: string[] = []
    built.object.traverse((o) => { const m = (o as Mesh).material as ShaderMaterial | undefined; if ((o as Mesh).isMesh && m) parts.push(`${o.name || o.type}:${m.type}:${m.defines && 'SIMPLE' in m.defines ? 'SIMPLE' : 'full'}:${solidOf(o) ? 'solid' : 'light'}`) })
    const sizeOf = box.getSize(new Vector3())
    let skyMetal = 0
    built.object.traverse((o) => { if (((o as Mesh).material as ShaderMaterial | undefined)?.uniforms?.uSky0) skyMetal++ })
    W.__stats = { ship: id, skyMetal, fov: Math.round(camera.fov * 100) / 100, aim: aim.toArray().map((n) => Math.round(n * 100) / 100), box: sizeOf.toArray().map((n) => Math.round(n * 100) / 100), parts, calmed, calls: gl.info.render.calls }
    W.__png = canvas.toDataURL('image/png')
    W.__ready = true
  }
  tick()
}
// A ship whose model comes in a chunk of its own (lib/ships/looks.ts ShipParts model: the Brawler's) is fetched first,
// so it is parked in the bay whole and not as the empty pieces it is until its model has come.
async function start(): Promise<void> {
  const model = SHIP_PARTS[q.get('ship') ?? '']?.model
  if (model && !model.loaded()) await model.load()
  main()
}
start().catch((e) => { W.__error = String(e); W.__ready = true })
