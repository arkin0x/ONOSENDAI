/**
 * viewFly.ts - VIEW's free fly (arkinox, 2026-11-02, reworked 2026-11-09).
 *
 * 2026-11-02: "in view mode, a two-finger touch free-flies in the direction
 * the camera faces". Two buttons above the menu button do the same, forward
 * and back, for as long as they are held (hud/ViewFlyButtons.tsx).
 *
 * 2026-11-09: "when using the move forward and backward functions in VIEW
 * mode, I want the movement to be smooth and not tied to the nearest cursor
 * block. I want the cursor to instead stay where it is until you stop moving
 * for 2 seconds and then have the cursor box LERP to the nearest cell, but
 * only when you are stopped. The movement should be smooth and linear. [...]
 * Two-fingers to go forward can be turned off for now. Turn off three-finger
 * reverse for now too."
 *
 * So a fly moves the camera, not the cursor: the viewpoint glides along the
 * line it looks down, FLY_CELLS_PER_SECOND cells of the zoom a second, and
 * the cursor waits (lib/viewCamera.ts holds the offset and the timing). Held
 * from the fly buttons, the pad's FAR and NEAR, or R and F, all in VIEW.
 *
 * The pure parts live here: which way a touch says to fly (FlyGesture, off
 * for now behind TOUCH_FLY_FORWARD and TOUCH_FLY_REVERSE), how fast at a zoom
 * (flySpeed), who is asking to fly (useViewFly), and where a fly lands the
 * cursor once it comes to rest (landingOf).
 */

import { create } from 'zustand'
import { alignTo, clampAxis, CONTINUOUS_SCALE_MIN, type AxisName, type Position, type ViewAxes } from './space'

/**
 * Cells of the current zoom flown per second at cruise (arkinox, 2026-11-11:
 * "triple the flight speed"). The speed eases in and out around this peak
 * (lib/viewCamera.ts ViewOffset); it is not reached the instant a key goes down.
 */
export const FLY_CELLS_PER_SECOND = 24
/** The longest frame flown at once, in seconds: a tab coming back from the background is not a leap. */
export const FLY_MAX_DT = 0.1
/** How long two or three fingers must rest before they fly, in ms: a pinch shows itself sooner. */
export const FLY_HOLD_MS = 160
/** How far two fingers may spread or close and still be a fly, in CSS pixels, or this share of their spread if more. */
export const PINCH_SLOP_PX = 8
export const PINCH_SLOP_SHARE = 0.04

/**
 * The touch flies, kept so they can come back (arkinox, 2026-11-09: "Two-
 * fingers to go forward can be turned off for now. Turn off three-finger
 * reverse for now too."). Two fingers that drag are the camera's pan now
 * (lib/viewCamera.ts PanGesture); two at rest do nothing.
 */
export const TOUCH_FLY_FORWARD = false
export const TOUCH_FLY_REVERSE = false

/** Forward, back, or not flying. */
export type FlyDir = 1 | -1 | 0

/**
 * Whether the view can fly: a free view is up (VIEW, or a place looked at
 * with the cursor brought along: the VIEWING chip's views), not your history,
 * and not BUILD or WALK, which move by their own controls.
 */
export function canFly(s: { focus: { drive?: boolean } | null; exploreIndex: number | null; walking: boolean }, building: boolean): boolean {
  return s.focus?.drive === true && s.exploreIndex === null && !s.walking && !building
}

/** Gibsons a second at `scaleExp`. */
export function flySpeed(scaleExp: number): number {
  return FLY_CELLS_PER_SECOND * 2 ** scaleExp
}

/**
 * A direction in the render frame (the camera's) as cyberspace components.
 * Render x, y and z are the view's right, up and out axes (lib/space.ts
 * viewAxes), each a cyberspace axis with a sign, so this is that signed
 * permutation turned round.
 */
export function renderToCyber(dir: readonly [number, number, number], axes: ViewAxes): Record<AxisName, number> {
  const out: Record<AxisName, number> = { x: 0, y: 0, z: 0 }
  out[axes.right.axis] += dir[0] * axes.right.dir
  out[axes.up.axis] += dir[1] * axes.up.dir
  out[axes.out.axis] += dir[2] * axes.out.dir
  return out
}

/**
 * What a touch on the scene says about flying: two fingers at rest fly
 * forward, three fly back, after FLY_HOLD_MS, each only while it is on
 * (TOUCH_FLY_FORWARD, TOUCH_FLY_REVERSE; both off since 2026-11-09). Two fingers that spread or
 * close past the slop are a pinch, the camera's zoom, and do not fly for the
 * rest of that touch, even if they come to rest; a fly already under way
 * stops when they do. One finger is the camera's orbit and never flies, and
 * neither do four. A finger landing starts the count again; a finger
 * lifting stops any fly and starts none, so lifting three fingers one at a
 * time never flies forward on the way down, and neither does a touch whose
 * other lift was never heard (review of #592, F3).
 *
 * The page also says how many fingers are still on the screen after each
 * lift (touchesLeft). Fewer than are counted means a lift went unheard: the
 * count starts again from nothing.
 * Fed pointer events by the scene (only touches that began on it) and asked
 * for its direction every frame with the time; it keeps no timers.
 */
export class FlyGesture {
  /** Which touch flies are on: two fingers forward, three back (TOUCH_FLY_FORWARD, TOUCH_FLY_REVERSE). */
  constructor(private readonly on: { forward: boolean; reverse: boolean } = { forward: TOUCH_FLY_FORWARD, reverse: TOUCH_FLY_REVERSE }) {}

  private points = new Map<number, { x: number; y: number }>()
  private base: { count: number; spread: number; at: number } | null = null
  private mode: 'idle' | 'wait' | 'fly' | 'pinch' = 'idle'
  /** Where the touch's first finger landed, while it is the only one down. */
  private lone: { x: number; y: number } | null = null
  private dragged = false

  down(id: number, x: number, y: number, now: number): void {
    if (this.points.size === 0) { this.lone = { x, y }; this.dragged = false } else this.lone = null
    this.points.set(id, { x, y })
    this.restart(now, true)
  }

  move(id: number, x: number, y: number): void {
    const p = this.points.get(id)
    if (!p) return
    p.x = x
    p.y = y
    if (this.lone && this.points.size === 1 && Math.hypot(x - this.lone.x, y - this.lone.y) > PINCH_SLOP_PX) this.dragged = true
    if (this.base?.count !== 2 || this.mode === 'pinch' || this.mode === 'idle') return
    const change = Math.abs(this.spread() - this.base.spread)
    if (change > Math.max(PINCH_SLOP_PX, this.base.spread * PINCH_SLOP_SHARE)) this.mode = 'pinch'
  }

  up(id: number, now: number): void {
    if (!this.points.delete(id)) return
    // The touch is over: its orbit is not the next fly's (a HUD button's, or the next touch's).
    if (this.points.size === 0) { this.lone = null; this.dragged = false }
    this.restart(now, false)
  }

  /** The page's own count of fingers still down, after a lift: fewer than counted here means a lift was lost. */
  touchesLeft(onScreen: number): void {
    if (onScreen < this.points.size) this.clear()
  }

  /** Every finger gone at once (the page lost focus, the mode ended). */
  clear(): void {
    this.points.clear()
    this.base = null
    this.mode = 'idle'
    this.lone = null
    this.dragged = false
  }

  /**
   * Whether this touch orbited before any other finger landed: its one finger
   * dragged past the slop, which is OrbitControls turning the camera. Its
   * unlock is one the user asked for (FlyFollow).
   */
  get orbited(): boolean {
    return this.dragged
  }

  /** Which way to fly now. */
  dir(now: number): FlyDir {
    if (this.mode === 'wait' && this.base && now - this.base.at >= FLY_HOLD_MS) this.mode = 'fly'
    if (this.mode !== 'fly' || !this.base) return 0
    if (this.base.count === 2) return this.on.forward ? 1 : 0
    return this.on.reverse ? -1 : 0
  }

  /** The fingers on the scene now. */
  get count(): number {
    return this.points.size
  }

  private restart(now: number, landing: boolean): void {
    const count = this.points.size
    this.base = landing && (count === 2 || count === 3) ? { count, spread: this.spread(), at: now } : null
    this.mode = this.base ? 'wait' : 'idle'
  }

  /** The two fingers' distance apart (only asked with two down). */
  private spread(): number {
    const [a, b] = [...this.points.values()]
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0
  }
}

/**
 * Who is asking to fly, and which way: the fly buttons, the pad's FAR and
 * NEAR held in VIEW, R and F held in VIEW, and a touch on the scene. The
 * first that asks wins, in that order; a hand doing two at once is rare.
 */
interface ViewFlyState {
  button: FlyDir
  pad: FlyDir
  key: FlyDir
  touch: FlyDir
  /**
   * The view has flown off the cursor and not yet landed (scene/ViewFly.ts
   * keeps it): the cursor still says home while the camera is away, so the
   * pad's slot is RECALL, not WALK, until it lands (hud/TouchControls).
   */
  flown: boolean
  /**
   * VIEW's keys past the tour (owner, 2026-12-04: "WASD should move the camera forward left backward right
   * respectively, and SPACE should move UP and C should move DOWN. This is identical to the MAIN mode movement"):
   * W and S are `key` (forward, back), A and D are `strafe` (right +1, left -1, along the camera's right), Space and
   * C are `vert` (up +1, down -1, along the view's up, as MAIN's Space and C go). hooks/useKeyboard.ts sets all three
   * from the keys held; scene/ViewFly.ts flies the sum.
   */
  strafe: FlyDir
  vert: FlyDir
  /**
   * The fly button's press came from a finger (pointerType 'touch'), so it flies along the line of sight; a mouse's
   * or a pen's flies level, as W and S do (owner, 2026-12-04, revised on #1118: touch has no Space or C, so on a
   * phone you look down and fly to descend). Set per press from the input that started it, not from the device.
   */
  buttonTouch: boolean
  /**
   * Enter or HOP HERE held, bringing the cursor along (bringCursorDown; owner item 58): HOP HERE keeps its look while
   * pressed, wherever the cursor lands (hud/TouchControls.tsx). Null when neither holds it.
   */
  bring: 'key' | 'pointer' | null
  /**
   * Where a press of Enter or HOP HERE would put the cursor now: the gibson the view centres on, while the view is a
   * cell or more off the cursor and the cursor does not follow it (scene/ViewFly.ts); null otherwise. HOP HERE stands
   * ready, and says TOO FAR, for this; the recenter button shows while it is set.
   */
  bringTo: Position | null
  setBringTo: (to: Position | null) => void
  setFlown: (flown: boolean) => void
  /** The fly button's way, and whether a finger pressed it (buttonTouch). */
  setButton: (dir: FlyDir, touch?: boolean) => void
  setPad: (dir: FlyDir) => void
  setKey: (dir: FlyDir) => void
  setTouch: (dir: FlyDir) => void
  /** The keyboard's three at once (W S, A D, Space C held). */
  setKeys: (key: FlyDir, strafe: FlyDir, vert: FlyDir) => void
}

export const useViewFly = create<ViewFlyState>((set, get) => ({
  button: 0,
  pad: 0,
  key: 0,
  touch: 0,
  flown: false,
  strafe: 0,
  vert: 0,
  buttonTouch: false,
  bring: null,
  bringTo: null,
  setBringTo: (bringTo) => {
    const was = get().bringTo
    if (was === bringTo || (was && bringTo && was.x === bringTo.x && was.y === bringTo.y && was.z === bringTo.z)) return
    set({ bringTo })
  },
  setFlown: (flown) => { if (get().flown !== flown) set({ flown }) },
  setButton: (button, touch = false) => {
    const buttonTouch = button !== 0 && touch
    const g = get()
    if (g.button !== button || g.buttonTouch !== buttonTouch) set({ button, buttonTouch })
  },
  setPad: (pad) => { if (get().pad !== pad) set({ pad }) },
  setKey: (key) => { if (get().key !== key) set({ key }) },
  setTouch: (touch) => { if (get().touch !== touch) set({ touch }) },
  setKeys: (key, strafe, vert) => { const g = get(); if (g.key !== key || g.strafe !== strafe || g.vert !== vert) set({ key, strafe, vert }) },
}))

/** The way being flown now, from whichever asks. */
export function flyDir(s: Pick<ViewFlyState, 'button' | 'touch'> & Partial<Pick<ViewFlyState, 'pad' | 'key'>> = useViewFly.getState()): FlyDir {
  return s.button || s.pad || s.key || s.touch || 0
}

/**
 * Whether the way being flown (flyDir) goes along the line of sight, pitch and all, rather than level along the ground
 * the camera faces (owner, 2026-12-04, revised on #1118). Touch input flies the line of sight, as before #1118: a two-
 * or three-finger fly, the pad's FAR and NEAR held, and a fly button pressed by a finger. Keyboard and mouse fly level:
 * W and S, and a fly button pressed with a mouse. Decided by whichever source flyDir takes, so per press.
 */
export function flySight(s: Pick<ViewFlyState, 'button' | 'touch'> & Partial<Pick<ViewFlyState, 'pad' | 'key' | 'buttonTouch'>> = useViewFly.getState()): boolean {
  if (s.button) return s.buttonTouch ?? false
  if (s.pad) return true
  if (s.key) return false
  return s.touch !== 0
}

/**
 * Whether anything asks the view to fly now: forward or back (flyDir), or the keyboard's sideways or up and down
 * (VIEW's A D, Space C). What wakes the frame loop, holds a landing off and says the view is away (TouchControls).
 */
export function flyAsked(s: Pick<ViewFlyState, 'button' | 'touch'> & Partial<Pick<ViewFlyState, 'pad' | 'key' | 'strafe' | 'vert'>> = useViewFly.getState()): boolean {
  return flyDir(s) !== 0 || (s.strafe ?? 0) !== 0 || (s.vert ?? 0) !== 0
}

/**
 * Where a fly lands the cursor: the gibson nearest the point the view now
 * centres on. `flown` is how far the view has flown from the cursor, in
 * cyberspace components and cells of `scaleExp` (render cells mapped through
 * the view's axes, renderToCyber). The view centred on the cursor as it is
 * drawn: its cell's centre below CONTINUOUS_SCALE_MIN, its true place from
 * there up (space.ts placeCentre), so the flight is added to that, and the
 * cursor lands in the cell the view centres on, not one off from it by the
 * cursor's place inside its old cell. At 2^0 this is the cursor plus the
 * flight to the nearest gibson, exactly as the fly snapped before. An axis
 * that ends in the cursor's own cell keeps the cursor's coordinate, so a fly
 * too short to leave the cell changes nothing. An axis at the edge of space
 * stops there.
 */
export function landingOf(cursor: Position, flown: Readonly<Record<AxisName, number>>, scaleExp: number): Position {
  const out: Position = { ...cursor }
  const cell = 2 ** scaleExp
  for (const axis of ['x', 'y', 'z'] as const) {
    // The gibson the cursor is drawn at (its cell's centre gibson below the
    // continuous range), then the flight to the nearest whole gibson.
    const drawn = scaleExp === 0 || scaleExp >= CONTINUOUS_SCALE_MIN ? cursor[axis] : alignTo(cursor[axis], scaleExp) + (1n << BigInt(scaleExp - 1))
    const to = clampAxis(drawn + BigInt(Math.round(flown[axis] * cell)))
    // Still in the cursor's own cell: the cursor stays exactly where it was.
    out[axis] = alignTo(to, scaleExp) === alignTo(cursor[axis], scaleExp) && scaleExp < CONTINUOUS_SCALE_MIN ? cursor[axis] : to
  }
  return out
}

/**
 * Where an unlanded fly would put the cursor right now, asked by the store's
 * pad move (useCyberspace moveCursor): a press before a fly lands steps from
 * where the view has flown (in the coast, where it comes to rest just ahead
 * of the camera), not from where the cursor still waits, so the camera is not
 * pulled back the whole way. The scene's
 * fly registers the answer (scene/ViewFly.ts); null when nothing is flown.
 */
let landingSource: (() => Position | null) | null = null
export function setFlyLanding(source: (() => Position | null) | null): void {
  landingSource = source
}
export function flyLanding(): Position | null {
  return landingSource ? landingSource() : null
}

/**
 * Drag-to-steer (arkinox, 2026-11-11): a drag while the Forward or Back fly
 * button is held orbits the camera, so you steer the view as you fly it. The
 * fly button gathers the drag here in CSS pixels; the scene drains it each
 * frame and turns the orbit by it (scene/Scene.tsx), the same amount a drag on
 * open scene would. Not a store: nothing renders from it, and it is read and
 * cleared every frame.
 */
const steer = { dx: 0, dy: 0 }
export function steerBy(dx: number, dy: number): void { steer.dx += dx; steer.dy += dy }
export function takeSteer(): { dx: number; dy: number } {
  const out = { dx: steer.dx, dy: steer.dy }
  steer.dx = 0; steer.dy = 0
  return out
}

/**
 * Land an unlanded VIEW fly now, before something reads the cursor as it
 * stands: BUILD entering asks whether the cursor has left your avatar
 * (useBuilder enter). RECALL (`home`) lands it on its way home, and the
 * orbit a fly brought in goes back out. The scene's fly registers how
 * (scene/ViewFly.ts).
 */
let lander: ((home: boolean) => void) | null = null
export function setFlyLander(fn: ((home: boolean) => void) | null): void {
  lander = fn
}
export function landFly(home = false): void {
  lander?.(home)
}

/**
 * Whether VIEW's cursor follows the camera (owner item 58, 2026-12-10: "how about the cursor doesn't automatically
 * follow where the VIEW camera goes - it's kinda annoying how it pops in front of you. It should only go to where the
 * VIEW camera is when you hit enter or the HOP HERE button, for however long you touch it"). Off: a fly, a zoom and a
 * pad press never land the cursor where the view has flown (a placement under way still does: scene/ViewFly.ts
 * follows); Enter and HOP HERE bring it (bringCursorDown), and
 * keep it with the camera while held. On is the old way (a fly lands the cursor just ahead of the camera once it
 * rests, arkinox 2026-11-12), kept for the tests written against it and as the one switch back.
 */
export const viewFollow = { cursor: false }

/**
 * Bring the cursor to where the view is (scene/ViewFly.ts registers how): what a fly would have landed it on, the
 * camera staying exactly where it is. Asked on Enter's or HOP HERE's press, before the hop's hold works its route out.
 */
let bringer: (() => void) | null = null
export function setCursorBringer(fn: (() => void) | null): void {
  bringer = fn
}

/** Enter or HOP HERE went down: the cursor comes to the view now, and stays with it while held (scene/ViewFly.ts). */
export function bringCursorDown(via: 'key' | 'pointer'): void {
  if (useViewFly.getState().bring !== via) useViewFly.setState({ bring: via })
  bringer?.()
}

/** The cursor to the view once, nothing held: SCAN starting (store/useScan.ts), so it never scans a cube out of sight. */
export function bringCursorOnce(): void {
  bringer?.()
}

/** Let go (or, with no `via`, whoever held it): the cursor stays where it was left. */
export function bringCursorUp(via?: 'key' | 'pointer'): void {
  const held = useViewFly.getState().bring
  if (held !== null && (via === undefined || held === via)) useViewFly.setState({ bring: null })
}

/** Whether Enter or HOP HERE holds the cursor with the camera now. */
export function bringingCursor(): boolean {
  return useViewFly.getState().bring !== null
}

/**
 * Stop a VIEW fly where it is, with no landing (review of #1110, 3): the
 * camera stays exactly where it got to and the cursor does not move. Shift+
 * Enter's Shift began a back fly a moment before the hop; the hop cuts that
 * drift short rather than letting it settle and land the cursor after the
 * hop. What was flown is held as a landing's remainder (ViewOffset.keep), so
 * the next fly goes on from it and a move of the cursor eases it back. The
 * scene's fly registers how (scene/ViewFly.ts).
 */
let stopper: (() => void) | null = null
export function setFlyStopper(fn: (() => void) | null): void {
  stopper = fn
}
export function stopFlyHere(): void {
  stopper?.()
}
