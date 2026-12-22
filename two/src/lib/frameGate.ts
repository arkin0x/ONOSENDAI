/**
 * frameGate.ts: whether a frame of the main view is worth drawing.
 *
 * A desktop's display asks for frames as fast as it runs: 144 a second at his
 * desk, whether or not anything on screen has changed. Standing still, each is the
 * same picture, at about 42 KB of garbage and all its GPU time. So when nothing is
 * moving the view draws at no more than 60 a second, and any input, any motion in
 * the scene and anything that animates brings back every frame the display offers,
 * on the very next one. The slow pulses of the terrain still run at 60.
 *
 * On a display of 60 Hz or less, every frame is drawn either way, except on a
 * touch screen, which idles at 30 (TOUCH_IDLE_FRAME_MS).
 *
 * No browser here, so a test can hold the rules. Scene/frameDriver.tsx applies them.
 */

/** The most an idle view draws: a frame per this many ms. */
export const IDLE_FRAME_MS = 1000 / 60
/**
 * A touch screen's idle rate: 30 a second. Its display runs at 60, so the 60 above
 * was every frame, and on the owner's phone every frame of a still view cost as
 * much as a moving one: 30 a second at best, often 9 to 20, the view standing
 * still in WALK (diag 2026-12-03). What still moves when nothing else does (a
 * wall's breath, the terrain's pulse) moves slowly, and reads the same at 30.
 */
export const TOUCH_IDLE_FRAME_MS = 1000 / 30

/** Whether this is a touch-first screen (a phone or a tablet): its idle rate is TOUCH_IDLE_FRAME_MS. */
export function touchFirst(): boolean {
  try { return typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches } catch { return false }
}
/** How long after anything happened the view stays at full rate. */
export const WAKE_HOLD_MS = 1000
/** How early an idle frame may land: a 60 Hz display's frame, a little early, must not be skipped. */
const IDLE_SLACK_MS = 2

export class FrameGate {
  private awakeUntil = Infinity
  private nextIdle = 0
  private readonly idleMs: number

  /** `idleMs`: a frame per this many ms at most while idle (IDLE_FRAME_MS, or TOUCH_IDLE_FRAME_MS on a touch screen). */
  constructor(idleMs: number = IDLE_FRAME_MS) {
    this.idleMs = idleMs
  }

  /** Something happened: every frame until WAKE_HOLD_MS after this. */
  wake(now: number): void {
    this.awakeUntil = now + WAKE_HOLD_MS
  }

  /** Whether the view is at full rate now (inside the wake hold), as opposed to idling. Busy is the caller's to add. */
  awake(now: number): boolean {
    return now < this.awakeUntil
  }

  /** Whether to draw this display frame. `busy`: something is animating that a stamp cannot see (viewBusy). */
  shouldDraw(now: number, busy: boolean): boolean {
    if (this.awakeUntil === Infinity) this.awakeUntil = now + WAKE_HOLD_MS
    if (busy || now < this.awakeUntil) {
      this.nextIdle = now + this.idleMs
      return true
    }
    if (now < this.nextIdle - IDLE_SLACK_MS) return false
    // Kept on its own grid, so a display that does not divide the idle rate evenly still averages no more than it.
    const next = this.nextIdle + this.idleMs
    this.nextIdle = next > now ? next : now + this.idleMs
    return true
  }
}

/** As much of a three object as a stamp reads. */
interface Stampable {
  visible?: boolean
  matrixWorld?: { elements: ArrayLike<number> }
  material?: StampMaterial | StampMaterial[]
  geometry?: { attributes?: Record<string, { version?: number }>; drawRange?: { count: number } }
  count?: number
  children?: Stampable[]
  /** `ambientMotion`: an object's perpetual `anim` (scene/animMotion.ts), which moves it and everything under it every frame. */
  /** `ambientGeometry`: its vertices are rewritten every frame by design (the sprites' lights, scene/Sprites.tsx). */
  userData?: { ambientMotion?: boolean; ambientGeometry?: boolean }
}
interface StampMaterial {
  opacity?: number
  version?: number
  userData?: { ambient?: boolean }
  uniforms?: Record<string, { value?: unknown }>
}

// A number is mixed in by its bits. Arithmetic on the running value would round away
// the small changes this exists to see: a camera easing to rest moves a few millionths.
const bits = new Float64Array(1)
const words = new Uint32Array(bits.buffer)
let h = 0
const mix = (v: number): void => {
  bits[0] = v
  h = Math.imul(h ^ words[0], 0x01000193)
  h = Math.imul(h ^ words[1], 0x01000193)
}

function stampMaterial(m: StampMaterial): void {
  mix(m.opacity ?? 0)
  mix(m.version ?? 0)
  if (!m.uniforms || m.userData?.ambient) return
  for (const name in m.uniforms) {
    const v = m.uniforms[name].value
    if (typeof v === 'number') mix(v)
  }
}

/**
 * `moving`: under an object in perpetual motion (userData.ambientMotion), whose
 * world matrices change every frame by design. Those are left out, so a spinner
 * somewhere in view moves at the idle rate rather than holding the view at the
 * display's full rate; anything else under it that changes still wakes it.
 */
function visit(o: Stampable, moving = false): void {
  // Nothing under an invisible object is drawn, so nothing under it can change
  // the picture: its subtree is not walked at all (a far shard hidden by
  // scene/farCull.ts holds its whole mesh, points and glow). Only the flag
  // itself is mixed in, so hiding or showing it still wakes the view.
  if (o.visible === false) { mix(1); return }
  mix(2)
  const under = moving || o.userData?.ambientMotion === true
  const e = under ? undefined : o.matrixWorld?.elements
  if (e) { mix(e[0]); mix(e[1]); mix(e[5]); mix(e[12]); mix(e[13]); mix(e[14]) }
  const mat = o.material
  if (mat) {
    if (Array.isArray(mat)) { for (let i = 0; i < mat.length; i++) stampMaterial(mat[i]) }
    else stampMaterial(mat)
  }
  // Vertices rewritten every frame by design (userData.ambientGeometry) are left out, as an ambient material's
  // uniforms are: lights that never rest move at the idle rate rather than holding the view at the display's full rate.
  const attrs = o.userData?.ambientGeometry === true ? undefined : o.geometry?.attributes
  if (attrs) for (const name in attrs) mix(attrs[name].version ?? 0)
  if (o.count !== undefined) mix(o.count)
  const kids = o.children
  if (kids) {
    mix(kids.length)
    for (let i = 0; i < kids.length; i++) visit(kids[i], under)
  }
}

/**
 * A number that changes when anything drawn changes: the camera, where each object
 * stands and how it is turned, its opacity, its material, its vertices, and any
 * number a shader is given. So whatever moves or animates wakes the view without
 * having to say so, and a new effect is awake by default. Only a material marked
 * `userData.ambient` keeps its uniforms out of this, and an object marked
 * `userData.ambientGeometry` its vertices.
 */
export function sceneStamp(scene: Stampable, camera: Stampable): number {
  h = 0x811c9dc5
  visit(camera)
  visit(scene)
  return h
}

/** The events that mean a person is doing something. On the window, in the capture phase, so nothing can stop them first. */
export const WAKE_EVENTS = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'wheel', 'keydown', 'keyup', 'touchstart', 'touchmove', 'touchend', 'resize', 'focus'] as const
