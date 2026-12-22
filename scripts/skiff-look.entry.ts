/**
 * skiff-look.entry.ts: the Skiff alone, for pictures (scripts/skiff-look-shots.mjs): the ship from outside on a plain
 * dark sky with the world's bloom, the cockpit with its display, and the hotbar picture. Served by the dev server and
 * never part of the app.
 *   ?view=front|rear|side|close|icon|back|backlow|chase|pit  &yaw=  &simple=1  &lite=1  &off=1 &power=0..1 &burn=0..1 &flash=1
 *   pit: &speed= &step= &burn= &head=<camera yaw> &look=<camera pitch> &turn=<yaw rate> &target=<degrees> &frames=<n before ready>
 *        &hudw=200|300|400 &glass=0..1 &pip=ring|bracket &glow=0 : the display's look (src/lib/ships/skiff/hud.ts HudLook)
 *   &sky=dark|red|bright|black : the sky behind, the plain dark one, a red nebula, a bright one, or nothing at all
 *   pit: &ship=sailfin : the Sailfin's cockpit and its display (the Wake)  &fuel=0..1 &low=1
 *   outside: &ship=sailfin : the Sailfin from outside (view=core: its Glowcore close, from behind and above)  &speed=0..1
 *        &clip=<n> : n more frames kept after the first (window.__clip: each frame's time, picture, and its light in a box and at points; see `keep`)
 *        &hudglow=<share> : the display's glow, 1 as it was before the owner's cut, 0 none (src/lib/ships/look/hudGlow.ts)
 */
import { BackSide, Box3, BoxGeometry, type BufferGeometry, Color, Group, PlaneGeometry, MeshBasicMaterial, TorusGeometry, HalfFloatType, FloatType, Mesh, NoBlending, PerspectiveCamera, Scene, ShaderMaterial, SphereGeometry, UnsignedByteType, Vector3, WebGLRenderer, WebGLRenderTarget } from 'three'
import { BloomEffect, EffectComposer, EffectPass, RenderPass } from 'postprocessing'
import { buildSkiffOutside } from '../src/lib/ships/skiff/skiffOutside'
import { buildSailfinOutside } from '../src/lib/ships/sailfin/sailfinOutside'
import { shipBodyOf } from '../src/scene/live/shipBodies'
import { SAILFIN_CORE, SAILFIN_EYE } from '../src/lib/ships/sailfin/model'
import { LUMINANCE_READ, LUMINANCE_READ_SOUND } from '../src/scene/bloomSound'
import { buildSailfinCockpit } from '../src/lib/ships/sailfin/sailfinCockpit'
import { buildSkiffCockpit } from '../src/lib/ships/skiff/skiffCockpit'
import { HUD_GLOW, LUMINANCE_LINE, hudGlow, luminanceTagAware } from '../src/lib/ships/look/hudGlow'
import { makeShipFlightState } from '../src/lib/ships/look/shipFlightState'
import { targetScreens } from '../src/lib/targets'

type V3 = [number, number, number]
const q = new URLSearchParams(location.search)
const W = window as unknown as Record<string, unknown>
const num = (k: string, d: number): number => (q.has(k) ? Number(q.get(k)) : d)
const VIEWS: Record<string, { from: V3; to: V3; fov: number }> = {
  front: { from: [-7.3, 3.5, -8.5], to: [0.75, -0.25, -0.9], fov: 36 },
  rear: { from: [8.2, 4.6, 11.0], to: [-0.6, -0.2, -0.6], fov: 36 },
  side: { from: [-13.5, 0.9, -1.2], to: [0, 0.1, -1.2], fov: 32 },
  close: { from: [-3.1, 1.9, -0.9], to: [0.5, 0.25, 1.5], fov: 36 },
  // The hotbar's picture: from above and behind one shoulder, so the pointed rails lead up and away and the core's ring
  // faces you.
  icon: { from: [-9.45, 12.6, 12.2], to: [0, -0.4, -1.2], fov: 30 },
  back: { from: [0, 0.9, 13.5], to: [0, 0.3, 0], fov: 32 },
  backlow: { from: [3.4, 1.2, 10.5], to: [0, 0.25, 1.0], fov: 32 },
  chase: { from: [0, 2.6, 12.5], to: [0, 0.2, -2], fov: 55 },
  // The Sailfin's Glowcore, close, from behind and above one shoulder (the offsets are from the core).
  core: { from: [1.3, 1.1, 2.6], to: [0, 0, 0], fov: 30 },
}
const SKY_F = `uniform float uSky; varying vec3 vD; float hash3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
void main() { vec3 d = normalize(vD); vec3 c = mix(vec3(0.003, 0.004, 0.009), vec3(0.008, 0.013, 0.028), d.y * 0.5 + 0.5);
  c += vec3(0.5, 0.13, 0.78) * 0.25 * pow(max(dot(d, normalize(vec3(-0.62, 0.3, -0.72))) * 0.5 + 0.5, 0.0), 22.0);
  c += vec3(0.05, 0.42, 0.5) * 0.2 * pow(max(dot(d, normalize(vec3(0.82, 0.12, -0.4))) * 0.5 + 0.5, 0.0), 30.0);
  vec3 sc = floor(d * 260.0); float st = step(0.9982, hash3(sc)); c += vec3(0.8, 0.85, 1.0) * st * (0.3 + 0.7 * hash3(sc + 3.0)) * smoothstep(0.45, 0.0, length(fract(d * 260.0) - 0.5));
  // A red nebula, thick, with brighter veins; and a bright one, pale and luminous, the hardest thing to read over.
  vec3 p = d * 2.3; float n = 0.0, amp = 0.5;
  for (int i = 0; i < 4; i++) { vec3 f = fract(p), g = floor(p); f = f * f * (3.0 - 2.0 * f);
    float a = mix(mix(mix(hash3(g), hash3(g + vec3(1,0,0)), f.x), mix(hash3(g + vec3(0,1,0)), hash3(g + vec3(1,1,0)), f.x), f.y), mix(mix(hash3(g + vec3(0,0,1)), hash3(g + vec3(1,0,1)), f.x), mix(hash3(g + vec3(0,1,1)), hash3(g + vec3(1,1,1)), f.x), f.y), f.z);
    n += a * amp; amp *= 0.5; p = p * 2.03 + 7.1; }
  if (uSky > 0.5 && uSky < 1.5) { float cl = smoothstep(0.38, 0.8, n); c += vec3(0.62, 0.05, 0.09) * cl + vec3(0.9, 0.12, 0.1) * smoothstep(0.03, 0.0, abs(n - 0.62)) * 0.8; }
  if (uSky > 1.5) { c = mix(vec3(0.42, 0.62, 0.74), vec3(0.96, 0.95, 0.88), smoothstep(0.3, 0.75, n)); }
  if (uSky > 2.5) { c = vec3(0.0); }
  gl_FragColor = vec4(c, 0.0); }`
const SKY_V = `varying vec3 vD; void main() { vD = normalize(position); gl_Position = projectionMatrix * viewMatrix * vec4(position + cameraPosition, 1.0); }`

function main(): void {
  const view = q.get('view') ?? 'front'
  const icon = view === 'icon', pit = view === 'pit'
  const canvas = document.getElementById('view') as HTMLCanvasElement
  const gl = new WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true, alpha: icon })
  const w = window.innerWidth, h = window.innerHeight, aspect = w / h
  if (icon) { document.documentElement.style.background = 'transparent'; document.body.style.background = 'transparent' }
  gl.setPixelRatio(icon ? 4 : 1); gl.setClearColor(new Color('#000000'), 0); gl.setSize(w, h, false)
  const scene = new Scene()
  const camera = new PerspectiveCamera(pit || view === 'fleet' ? (aspect < 1 ? 120 : 55) : VIEWS[view].fov, aspect, 0.03, 3000)
  scene.add(camera)
  const origin = new Vector3(36.5, pit ? 0 : 34, -10)
  const quality = q.has('simple') ? 'simple' : 'full'
  let frame = 0
  const frames = num('frames', 24)
  const flash = q.has('flash')
  let update: (dt: number) => void = () => {}
  let stats: unknown = {}
  if (!icon) {
    const dome = new Mesh(new SphereGeometry(1500, 48, 32), new ShaderMaterial({ vertexShader: SKY_V, fragmentShader: SKY_F, uniforms: { uSky: { value: ({ red: 1, bright: 2, black: 3 } as Record<string, number>)[q.get('sky') ?? ''] ?? 0 } }, side: BackSide, depthWrite: false, depthTest: false, blending: NoBlending }))
    dome.renderOrder = -10; dome.frustumCulled = false; scene.add(dome)
  }
  const glowShare = num('hudglow', HUD_GLOW)
  hudGlow.share = glowShare
  if (pit) {
    camera.position.copy(origin)
    camera.rotation.set(num('look', 0), num('head', 0), 0, 'YXZ')
    const hud = q.has('hudw') || q.has('glass') || q.has('pip') || q.has('glow') ? { weight: num('hudw', 300), glass: num('glass', 0.8), pip: q.get('pip') === 'bracket' ? 'bracket' as const : 'ring' as const, glow: q.get('glow') !== '0' } : undefined
    const sailfin = q.get('ship') === 'sailfin'
    const cockpit = sailfin ? buildSailfinCockpit({ quality }) : buildSkiffCockpit({ quality, ...(hud ? { hud } : {}) } as Parameters<typeof buildSkiffCockpit>[0])
    scene.add(cockpit.group)
    const state = makeShipFlightState(64)
    state.seated = !q.has('empty'); state.steps = sailfin ? [0, 14, 18, 22] : [0, 16, 24, 32]; state.step = num('step', 2); state.speed = num('speed', sailfin ? 18 : 24); state.speedAsked = state.speed
    state.burn = num('burn', 0); state.yawRate = num('turn', 0)
    state.fuel = num('fuel', 1); state.fuelLow = q.has('low')
    if (sailfin) { state.topSpeed = 36; state.target = q.has('target') ? num('target', 0) : null }
    if (q.has('target')) targetScreens.t = { x: 0, y: 0, onScreen: true, behind: false, vx: Math.sin((num('target', 0) * Math.PI) / 180), vy: 0, vz: -Math.cos((num('target', 0) * Math.PI) / 180), distance: 100n, px: 0, chosen: 'chunk' }
    update = (dt) => {
      if (q.has('target')) targetScreens.t = { ...targetScreens.t }
      cockpit.layout(aspect, { tanHalfFov: Math.tan((camera.fov * Math.PI) / 360), clearBottom: 0.14, width: w }); cockpit.update(state, dt, q.has('still'))
    }
    stats = cockpit.stats()
  } else if (view === 'fleet') {
    // Other people's ships as live state draws them (src/scene/live/shipBodies.ts): the light Skiff (or &ship=sailfin) near and far, at rest,
    // cruising and on the afterburner, one coming into being, and beside them the plain hull of a kind not known here.
    const SHIPS: Array<{ at: V3; yaw: number; roll?: number; power: number; burn: number; fade?: number; plain?: boolean }> = [
      { at: [-1.6, -1.2, -5], yaw: 0.5, roll: 0.2, power: 0.75, burn: 0 },
      { at: [2.1, -2.4, -8], yaw: -0.7, power: 1, burn: 1 },
      { at: [-3.4, 1.6, -13], yaw: 2.4, roll: -0.25, power: 0.5, burn: 0 },
      { at: [3.2, 2.6, -20], yaw: 3.6, power: 1, burn: 1 },
      { at: [-7, 4.6, -34], yaw: 1.2, power: 0.75, burn: 0 },
      { at: [6, 6.5, -52], yaw: -2.2, power: 1, burn: 1 },
      { at: [0.4, 8.5, -80], yaw: 0.4, power: 0.5, burn: 0 },
      { at: [0.9, 0.6, -6.5], yaw: -2.6, power: 0.3, burn: 0, fade: 0.45 },
      { at: [-0.5, -3.2, -5], yaw: 0.9, roll: 0.3, power: 0, burn: 0, plain: true },
      { at: [4.5, 0.2, -16], yaw: -1.9, roll: -0.2, power: 0, burn: 0, plain: true },
      { at: [2.9, -0.9, -7], yaw: 2.2, roll: 0.25, power: 0, burn: 0, plain: true, fade: 0.45 },
    ]
    let draws = 0, triangles = 0
    for (const sh of SHIPS) {
      const holder = new Group(); holder.position.copy(origin).add(new Vector3(...sh.at)); holder.rotation.set(0, sh.yaw, sh.roll ?? 0, 'YXZ'); scene.add(holder)
      const look = shipBodyOf(sh.plain ? 'a kind not known here' : q.get('ship') ?? 'skiff')
      const body = look.build!(() => ({ on: true, power: sh.power, burn: sh.burn }))
      const box = new Box3().setFromObject(body.object), scale = look.width / (box.max.x - box.min.x)
      body.object.scale.setScalar(scale); holder.add(body.object)
      if (sh.fade !== undefined) body.fade(sh.fade)
      body.object.traverse((o) => { if ((o as Mesh).isMesh) { draws++; triangles += (o as Mesh).geometry.getAttribute('position').count / 3 } })
    }
    stats = { draws, triangles, ships: SHIPS.length }
    if (q.has('wall')) {
      // Something bright and patterned behind the ships that are coming into being, as a nebula or the ground would be:
      // a ship that is half there shows it through itself. Not tagged for the bloom.
      const wall = new Mesh(new PlaneGeometry(9, 7), new ShaderMaterial({
        vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: 'varying vec2 vUv; void main() { vec2 g = floor(vUv * vec2(18.0, 14.0)); float c = mod(g.x + g.y, 2.0); gl_FragColor = vec4(mix(vec3(0.5, 0.12, 0.42), vec3(0.1, 0.5, 0.55), c), 0.0); }',
        blending: NoBlending,
      }))
      wall.position.copy(origin).add(new Vector3(1.4, -1.6, -11)); scene.add(wall)
    }
    camera.position.copy(origin); camera.lookAt(new Vector3(0, 1.2, -20).add(origin))
  } else {
    const holder = new Group(); holder.position.copy(origin).add(new Vector3(0, 0.56, 0.02)); holder.rotation.y = num('yaw', 0); scene.add(holder)
    const on = !q.has('off') && !icon
    const fault = q.get('fault')
    const sail = q.get('ship') === 'sailfin'
    const ship = sail
      ? buildSailfinOutside({ quality, lite: q.has('lite'), flight: () => ({ on, power: num('power', 0), burn: num('burn', 0), throttle: num('power', 0), speed: ((W.__rampAt as (() => number | null) | undefined)?.() ?? null) ?? num('speed', 0) }) })
      : buildSkiffOutside({ quality, lite: q.has('lite'), direct: icon, probe: fault ? { broken: true, unguarded: fault === 'open' } : undefined, flight: () => ({ on, power: num('power', 0.75), burn: flash ? (frame > frames - 4 ? 1 : 0) : num('burn', 0) }) })
    holder.add(ship.object)
    if (icon) {
      // At a slot's size a thin light is nothing: the picture's own lights are drawn broad. The rails' amber, the ring's
      // and the core's violet, the tail lights.
      const lit = (g: BufferGeometry, c: number, at: V3, turn: V3 = [0, 0, 0]): void => { const m = new Mesh(g, new MeshBasicMaterial({ color: c })); m.position.set(...at); m.rotation.set(...turn); ship.object.add(m) }
      for (const sx of [-1, 1]) { lit(new BoxGeometry(0.13, 0.04, 3.5), 0xffa21a, [sx * 1.12, 0.14 - 0.56, -2.95 - 0.02]); lit(new BoxGeometry(1.3, 0.1, 0.1), 0xff8a1a, [sx * 1.71, 0.02 - 0.56, 3.6 - 0.02]) }
      lit(new TorusGeometry(0.72, 0.07, 8, 48), 0xb060ff, [0, 0.34 - 0.56, 3.14 - 0.02], [-0.075, 0, 0])
      lit(new TorusGeometry(0.34, 0.08, 8, 40), 0xd9a8ff, [0, 0.34 - 0.56, 3.12 - 0.02], [1.2, 0, 0.3])
    }
    stats = ship.stats
    const v = VIEWS[view]
    // The core's view is about the core itself: where it is in the holder, the ship's eye at the holder's own point.
    const about = view === 'core' ? holder.position.clone().add(new Vector3(SAILFIN_CORE[0] - SAILFIN_EYE[0], SAILFIN_CORE[1] - SAILFIN_EYE[1], SAILFIN_CORE[2] - SAILFIN_EYE[2])) : origin
    camera.position.copy(about).add(new Vector3(...v.from)); camera.lookAt(new Vector3(...v.to).add(about))
  }
  let render: () => void
  if (icon) render = () => gl.render(scene, camera)
  else {
    const ctx = gl.getContext()
    const composer = new EffectComposer(gl, { frameBufferType: ctx.getExtension('EXT_color_buffer_half_float') || ctx.getExtension('EXT_color_buffer_float') ? HalfFloatType : UnsignedByteType, multisampling: 4 })
    composer.setSize(w, h, false)
    composer.addPass(new RenderPass(scene, camera))
    const bloom = new BloomEffect({ mipmapBlur: true, levels: 3, intensity: 2.6, luminanceThreshold: 0.001, luminanceSmoothing: 0 })
    const lum = bloom.luminanceMaterial
    lum.fragmentShader = lum.fragmentShader.replace(LUMINANCE_LINE, luminanceTagAware(glowShare)); lum.needsUpdate = true
    // The world's own guard (scene/bloomSound.ts), which ?bloomguard=0 takes away to show what it is for.
    if (q.get('bloomguard') !== '0') lum.fragmentShader = lum.fragmentShader.replace(LUMINANCE_READ, LUMINANCE_READ_SOUND)
    composer.addPass(new EffectPass(camera, bloom))
    render = () => composer.render()
  }
  // The fault check: how many texels the ship leaves that are not numbers (the scene drawn to a float target and read
  // back, each channel by its exponent bits), and how many pixels of the finished picture are black.
  const count = (): { unsound: number; black: number } => {
    const target = new WebGLRenderTarget(w, h, { type: HalfFloatType })
    const px = new Uint16Array(w * h * 4)
    gl.setRenderTarget(target); gl.render(scene, camera); gl.readRenderTargetPixels(target, 0, 0, w, h, px); gl.setRenderTarget(null); target.dispose()
    let unsound = 0
    for (let i = 0; i < px.length; i += 4) if ((px[i] & 0x7c00) === 0x7c00 || (px[i + 1] & 0x7c00) === 0x7c00 || (px[i + 2] & 0x7c00) === 0x7c00 || (px[i + 3] & 0x7c00) === 0x7c00) unsound++
    render()
    const ctx = gl.getContext(), out = new Uint8Array(w * h * 4)
    ctx.bindFramebuffer(ctx.FRAMEBUFFER, null); ctx.readPixels(0, 0, w, h, ctx.RGBA, ctx.UNSIGNED_BYTE, out)
    let black = 0
    for (let i = 0; i < out.length; i += 4) if (out[i] + out[i + 1] + out[i + 2] === 0) black++
    return { unsound, black }
  }
  // Where the display's light is: the texels it marked for the bloom (alpha below nothing), a character each, top row first. For measuring the glow outside the strokes (scripts/hud-glow-shots.mjs).
  W.__hudMask = (): string => {
    const target = new WebGLRenderTarget(w, h, { type: FloatType })
    const px = new Float32Array(w * h * 4)
    gl.setRenderTarget(target); gl.render(scene, camera); gl.readRenderTargetPixels(target, 0, 0, w, h, px); gl.setRenderTarget(null); target.dispose()
    let out = ''
    for (let y = h - 1; y >= 0; y--) { let row = ''; for (let x = 0; x < w; x++) row += px[(y * w + x) * 4 + 3] < -0.0005 ? '1' : '0'; out += row }
    return out
  }
  // What a frame costs, for comparing the bloom with and without its guard: rounds of frames, each round finished (a
  // pixel read back) before the clock is read, and the best round kept.
  const timed = (): { frameMs: number } => {
    const ctx = gl.getContext(), one = new Uint8Array(4)
    let best = Infinity
    for (let round = 0; round < 6; round++) {
      const start = performance.now()
      for (let i = 0; i < 20; i++) render()
      ctx.bindFramebuffer(ctx.FRAMEBUFFER, null); ctx.readPixels(0, 0, 1, 1, ctx.RGBA, ctx.UNSIGNED_BYTE, one)
      best = Math.min(best, (performance.now() - start) / 20)
    }
    return { frameMs: Math.round(best * 100) / 100 }
  }
  // The hull drawn depth first (look/hullOnce.ts) against the hull drawn as it was, the same frame twice: how many pixels
  // of the finished picture differ and by how much at most. The depth pass still clears; it only leaves nothing.
  const once = (): Record<string, number> => {
    let depth: Mesh | null = null
    scene.traverse((o) => { if (o.name === 'hull-depth') depth = o as Mesh })
    if (!depth) return { once: -1 }
    const m = (depth as Mesh).material as ShaderMaterial, ctx = gl.getContext()
    const take = (): Uint8Array => { render(); const out = new Uint8Array(w * h * 4); ctx.bindFramebuffer(ctx.FRAMEBUFFER, null); ctx.readPixels(0, 0, w, h, ctx.RGBA, ctx.UNSIGNED_BYTE, out); return out }
    const a = take()
    m.depthWrite = false
    const b = take()
    m.depthWrite = true
    let differ = 0, most = 0, lit = 0
    for (let i = 0; i < a.length; i += 4) { const d = Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2]), Math.abs(a[i + 3] - b[i + 3])); if (d) differ++; if (d > most) most = d; if (a[i] + a[i + 1] + a[i + 2] > 12) lit++ }
    return { once: 1, pixels: w * h, lit, differ, most }
  }
  // A clip: after the first frames, each frame is measured in the finished picture (what a person sees): the light in
  // a box (&box=x0,y0,x1,y1 from the top left; left out, the whole frame) and at points (&at=x,y;x,y;...), each the
  // sum of red, green and blue. &dt=<seconds a frame>, &pics=0 for no pictures, &ramp=<from>,<to>,<seconds> for the
  // speed's share going from one to the other, starting one second in.
  const clipN = num('clip', 0), clipDt = num('dt', 1 / 30)
  const points = (q.get('at') ?? '').split(';').filter(Boolean).map((t) => t.split(',').map(Number))
  const box = (q.get('box') ?? `0,0,${w},${h}`).split(',').map(Number)
  const ramp = q.has('ramp') ? (q.get('ramp') as string).split(',').map(Number) : null
  const clip: { at: number[]; light: number[]; points: number[][]; pictures: string[] } = { at: [], light: [], points: [], pictures: [] }
  const keep = (): void => {
    const ctx = gl.getContext(), out = new Uint8Array(w * h * 4)
    ctx.bindFramebuffer(ctx.FRAMEBUFFER, null); ctx.readPixels(0, 0, w, h, ctx.RGBA, ctx.UNSIGNED_BYTE, out)
    const sum = (x: number, y: number): number => { const m = ((h - 1 - y) * w + x) * 4; return out[m] + out[m + 1] + out[m + 2] }
    let light = 0
    for (let y = box[1]; y < box[3]; y++) for (let x = box[0]; x < box[2]; x++) light += sum(x, y)
    // A point is a small square about it, so a facet's edge moving by a texel does not show as a change.
    clip.points.push(points.map(([x, y]) => { let t = 0; for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) t += sum(x + i, y + j); return Math.round(t / 25) }))
    clip.at.push(Math.round(performance.now() - t0)); clip.light.push(light)
    if (q.get('pics') !== '0') clip.pictures.push(canvas.toDataURL('image/jpeg', 0.92))
  }
  // A clip runs on a clock of its own, so a ship from outside (which reads the time itself) moves evenly however long
  // a frame takes to draw here.
  let clock = 1000, rampAt: number | null = null
  W.__rampAt = (): number | null => rampAt
  if (clipN > 0) performance.now = () => clock
  const t0 = performance.now()
  const tick = (): void => {
    clock += 1000 * (clipN > 0 ? clipDt : 1 / 30)
    if (ramp && clipN > 0) rampAt = ramp[0] + (ramp[1] - ramp[0]) * Math.min(1, Math.max(0, (clock - t0 - frames * 1000 * clipDt - 1000) / (ramp[2] * 1000)))
    update(1 / 30)
    render()
    frame++
    if (clipN > 0 && frame > frames && clip.at.length < clipN) { keep(); if (clip.at.length === clipN) { W.__clip = clip; return } setTimeout(tick, 33); return }
    if (frame >= frames) {
      W.__stats = { ...(stats as object), ...(W.__font === undefined ? {} : { font: W.__font }), krypton: W.__krypton === true, ms: Math.round(performance.now() - t0), calls: gl.info.render.calls, ...(q.has('count') ? count() : {}), ...(q.has('time') ? timed() : {}), ...(q.has('once') ? once() : {}) }
      W.__ready = true; if (!q.has('live') && clipN <= 0) return
    }
    setTimeout(tick, 33)
  }
  W.__bake = Math.round(performance.now() - (W.__t0 as number))
  tick()
}
W.__t0 = performance.now()
// The display's fonts first, as in the app by the time anybody is seated: the app's own Krypton (the page that serves
// this declares it) and the display's light cut.
void (async () => {
  try {
    const krypton = new FontFace('Monaspace Krypton', "url(/fonts/MonaspaceKrypton-Regular.woff) format('woff')")
    document.fonts.add(await krypton.load())
    W.__krypton = document.fonts.check("600 20px 'Monaspace Krypton'")
    const hud = (await import('../src/lib/ships/skiff/hud')) as unknown as { hudFont?: (w: number) => Promise<boolean> }
    if (hud.hudFont) W.__font = await hud.hudFont(num('hudw', 300))
  } catch { /* drawn in what there is */ }
  main()
})()
