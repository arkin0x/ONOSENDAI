/**
 * ViewFly.ts - the camera's offset from its orbit in the scene: VIEW's fly
 * and the two-finger pan (lib/viewFly.ts and lib/viewCamera.ts have the rules).
 *
 * The rig (Scene.tsx) calls two things every frame:
 *
 * - viewRig.before, at the top of the frame, before it reads the cursor,
 *   the way it calls WALK's tickFall: it flies the view along the line the
 *   camera looks down while a fly is held, takes the frame's pan, and the
 *   frame the fly's coast stops brings the view's centre in along the line
 *   of sight to ORBIT_MIN_DISTANCE ahead of the camera, the camera staying
 *   put (arkinox, 2026-11-12: "when I fly in View mode, I expect the cursor
 *   to appear directly in front of me or right around where the camera is").
 *   After LAND_IDLE_MS of rest it glides the cursor box there and lands the
 *   cursor (aimView) when the glide ends, the camera still not moving (keep).
 *   A pad press, a zoom or BUILD in the coast stops it there first (settle);
 *   a zoom, or the view ceasing to be one that flies (BUILD), lands an
 *   unlanded fly at once. RECALL, or VIEW ending, eases the orbit back out
 *   to its distance before the fly (takeRestore, Scene.tsx).
 * - viewRig.apply, once the rig knows the target it frames this frame and how
 *   far the render frame shifted since the last: it moves the camera and the
 *   follow point by however much the offset changed, whether or not the camera
 *   is locked to the cursor, so a pan or a fly carries the camera straight
 *   across and the orbit's distance and angle stay exactly as they were; it
 *   sees the cursor move (by anything: the pad, a tap, a jump, the landing)
 *   and eases what is flown back onto the orbit, a pan kept as it is (the
 *   camera follows the cursor with it); and it returns the target with the
 *   offset added.
 *
 * The landing is off now (owner item 58, 2026-12-10; lib/viewFly.ts
 * viewFollow): the cursor stays where it was left however the view flies,
 * pans or zooms, and the view stays flown, like a pan. Enter or HOP HERE
 * brings the cursor to where the landing would have put it (bringNow), and
 * keeps it there every frame while held (before), the camera never moving
 * for it. A zoom carries the view's centre to the new zoom (carryZoom)
 * rather than landing the cursor there.
 *
 * A long fly re-anchors the free view every field width, as moving the
 * cursor did (useCyberspace rideView), without moving the cursor
 * (reanchorView), so the field keeps being drawn ahead of the camera. The
 * rig's focus effect is told that re-anchor is the fly's (takeFlyReanchor),
 * so it neither glides nor re-locks the camera for it.
 *
 * useFlyTouches feeds the scene's touches to both gestures: the fly's (off
 * for now, lib/viewFly.ts TOUCH_FLY_FORWARD) and the pan's, plus the mouse's
 * right or Shift drag to the pan. Only presses that land on the scene's
 * canvas: a finger on a button or a panel is that control's. Moves and lifts
 * are heard on the document in the capture phase, as the walk look hears
 * them, so a finger that drifts over the HUD or a release a HUD handler stops
 * still counts.
 *
 * It also keeps a finger that landed off the scene away from the camera
 * (arkinox, 2026-11-12: "If I use my right thumb to drag the screen to
 * rotate while my left thumb holds the forward (or back) button, the camera
 * kind of jerks around"). OrbitControls hears moves and lifts on the whole
 * document and never asks whose they are: the resting thumb's every wobble on
 * the button was read as the dragging thumb, and the camera turned by the
 * gap between the two thumbs, back and forth, frame after frame; its lift
 * ended the drag. While a finger is on the scene, the moves and lifts of a
 * finger that landed anywhere else stop at the page's root on their way out,
 * after every control's own handlers and before the document hears them.
 */

import { useEffect } from 'react'
import { Vector3, type Quaternion } from 'three'
import { alignedOrigin, samePosition, useCyberspace } from '../store/useCyberspace'
import { useBuilder } from '../store/useBuilder'
import { useTv } from '../store/useTv'
import { aimCentres, GRID_RADIUS, placeCentre, type AxisName, type Position, type ViewAxes } from '../lib/space'
import { bringingCursor, canFly, flyAsked, flyDir, FlyGesture, flySight, landingOf, PINCH_SLOP_PX, setCursorBringer, setFlyLander, setFlyLanding, setFlyStopper, takeSteer, useViewFly, viewFollow } from '../lib/viewFly'
import { cursorGlide, ease, FlightPivot, nearShift, OFFSET_EPS, PanGesture, PIVOT_EASE_MS, sceneTouch, setViewCentre, setViewPanned, ViewOffset, type Vec3Out } from '../lib/viewCamera'
import { ORBIT_MIN_DISTANCE } from './camera'

/** The scene's fly gesture (two and three fingers at rest; off for now), fed by useFlyTouches. */
export const flyGesture = new FlyGesture()
/** The scene's pan gesture (two fingers that drag, a right or Shift drag of the mouse). */
export const panGesture = new PanGesture()
/** The camera's offset from its orbit about the cursor. */
export const viewOffset = new ViewOffset()

/** Scratch, so the frame allocates nothing. */
const look = new Vector3()
const right = new Vector3()
const up = new Vector3()
const move = new Vector3()
const px = { x: 0, y: 0 }
const want: Vec3Out = { x: 0, y: 0, z: 0 }
const turned: Vec3Out = { x: 0, y: 0, z: 0 }
const slid: Vec3Out = { x: 0, y: 0, z: 0 }
const near: Vec3Out = { x: 0, y: 0, z: 0 }
const flownCyber: Record<AxisName, number> = { x: 0, y: 0, z: 0 }

/** A render-space offset as cyberspace components (the view's axes are a signed permutation), into flownCyber. */
function toCyber(x: number, y: number, z: number, axes: ViewAxes): Record<AxisName, number> {
  flownCyber.x = 0; flownCyber.y = 0; flownCyber.z = 0
  flownCyber[axes.right.axis] += x * axes.right.dir
  flownCyber[axes.up.axis] += y * axes.up.dir
  flownCyber[axes.out.axis] += z * axes.out.dir
  return flownCyber
}

/** Where the view has flown to, as a coordinate the cursor could land on; null when it has not flown. */
function flownLanding(scaleExp: number = useCyberspace.getState().scaleExp): Position | null {
  if (!viewOffset.flown) return null
  const s = useCyberspace.getState()
  return landingOf(s.cursor, toCyber(viewOffset.fx, viewOffset.fy, viewOffset.fz, s.axes()), scaleExp)
}

/** Whether the free view the cursor rides is up, so a landing can be written (aimView). */
const driven = (): boolean => {
  const s = useCyberspace.getState()
  return s.focus?.drive === true && s.exploreIndex === null
}

/**
 * The most cells off the cursor a zoom carries the view by (carryZoom): far past any fly, and far inside what a double
 * holds to a fraction of a cell, so the camera never shakes. Past it a zoom lands the cursor, as it used to.
 */
export const ZOOM_CARRY_MAX_CELLS = 2 ** 30

/** Whether what is flown, in cells of `from`, stays within ZOOM_CARRY_MAX_CELLS at the zoom `to`. */
function carriable(o: ViewOffset, from: number, to: number): boolean {
  const k = 2 ** (from - to)
  return Math.max(Math.abs(o.fx), Math.abs(o.fy), Math.abs(o.fz)) * k <= ZOOM_CARRY_MAX_CELLS
}

/**
 * Whether the cursor follows the view, a fly at rest landing it: the old way, behind lib/viewFly.ts viewFollow (off
 * since owner item 58), and kept while a placement is under way (BUILD, PLACE HERE, the cards: useBuilder active),
 * which item 58 did not ask about.
 */
const follows = (): boolean => viewFollow.cursor || useBuilder.getState().active

// A pad press before the fly lands steps from where the view has flown
// (useCyberspace moveCursor); in the coast, from where it comes to rest just
// ahead of the camera, the tail cut short (review of #690, 3).
// Only where the cursor follows the view (follows): else a press steps from where the cursor is (owner item 58).
setFlyLanding(() => {
  if (!follows() || !driven() || useCyberspace.getState().walking) return null
  viewRig.settle()
  return flownLanding()
})

/**
 * The focus the fly's last re-anchor made (reanchorView writes a new focus
 * object), for the rig's focus effect to pass over. Identity, not a flag: a
 * flag set by a re-anchor the effect never saw (it did not run for it) stuck,
 * and the next real change of focus (RETURN, a stop) was passed over as the
 * fly's, the camera left on the avatar (review of #635, B1).
 */
let flyFocus: unknown = null
/**
 * Whether `focus` (the store's now) is the one the fly's re-anchor made, so
 * this change of focus is the fly's and not a new subject. Every call
 * forgets the record: it answers for the effect run that asks, never later.
 */
export function takeFlyReanchor(focus: unknown): boolean {
  const mine = focus !== null && focus === flyFocus
  flyFocus = null
  return mine
}

/** The mouse on the scene: a button down (sceneHeld, and the tutorial's "the player took the camera" in Scene.tsx). */
export const sceneMouse = { down: false }

/**
 * A hand zoom since the rig last looked: a wheel or a middle drag on the
 * scene (a pinch the rig reads off panGesture). Told by the input, not by the
 * orbit's length, which the controls' own minDistance clamp also changes
 * (second review of #690, A and B).
 */
let handZoomed = false

/**
 * A pen pressed on the scene, by its pointer id: OrbitControls drives it as
 * a mouse. Kept apart from sceneMouse, whose press the rig counts as a hand
 * on the scene (Scene.tsx pressed).
 */
let scenePen: number | null = null

/** Anything pressed on the scene now: a finger, the mouse or a pen. */
export function sceneHeld(): boolean {
  return panGesture.fingers > 0 || sceneMouse.down || scenePen !== null
}

/**
 * Drag-to-steer's drag for this frame (lib/viewFly.ts steerBy), or null.
 * Always drained; null while anything is pressed on the scene, which is
 * already turning the camera (arkinox, 2026-11-12: "ignore dragging on the
 * button if other dragging is happening"), so a resting thumb's wobble on
 * the button is never spent.
 */
export function steerToSpend(): { dx: number; dy: number } | null {
  const steer = takeSteer()
  return (steer.dx !== 0 || steer.dy !== 0) && !sceneHeld() ? steer : null
}

/** The camera, as the frame sees it: where it is, where it looks, its field of view and the canvas height. */
export interface RigCamera {
  position: Vector3
  target: Vector3
  quaternion: Quaternion
  fov: number
  heightPx: number
}

/**
 * The rig's half of the offset: what it has already put into the camera and
 * the follow point, and the target it framed last frame, to tell a moved
 * cursor from a moved render frame.
 */
export class ViewRigOffset {
  private applied = new Vector3()
  private last = new Vector3()
  private lastValid = false
  private lastScale: number | null = null
  private landing: Position | null = null
  /** The camera's offset from its target last frame: a change is the user orbiting or zooming. */
  private orbit = new Vector3()
  private orbitValid = false
  /** Where (aim, drawn frame) a re-anchor was last asked and declined, so it is not asked again every frame. */
  private declinedAt = new Vector3()
  private declined = false
  /** What a drag turns the camera about: the camera in flight, the view's centre at rest (lib/viewCamera.ts FlightPivot). */
  private pivotAt = new FlightPivot()
  /** The camera less its target when last marked: a turn since then is the hand's (pivot). */
  private turnFrom = new Vector3()
  private turnValid = false
  /** Whether a fly was under way last frame: the frame it stops brings the view's centre in (before). */
  private wasMoving = false
  /** The view's centre's move in to just ahead of the camera, owed to the follow point alone (apply). */
  private nearOwed = new Vector3()
  /** The fly has just landed: the cursor's move this frame is held under the camera, not eased (apply, ViewOffset.keep). */
  private keeping = false
  /** The headlamp's reach still owed for the view's centre coming in, render cells, and how far (0..1) it has faded (reachOwed). */
  private nearGap = 0
  private nearT = 1
  /** The camera of the last frame (settle, between frames). */
  private lastCam: RigCamera | null = null
  /**
   * The orbit's distance before a fly brought it in, render cells: RECALL or
   * VIEW ending eases the camera back out to it (restoreOrbit). Forgotten when
   * the hand dollies, whose distance it then is (pivot).
   */
  private preFlight: number | null = null
  /** The orbit distance being eased back out to (restoreOrbit, or WALK's exit: takeRestore); null when none. */
  private backTo: number | null = null

  /** True while a fly is under way (the rig's glide waits it out). */
  flying = false

  /** Where the view centred when the zoom changed, to frame again at the new zoom (apply), the cursor left alone. */
  private carry: Position | null = null

  /**
   * The top of the frame: fly, pan, and the landing's timing, `dt` seconds.
   * May write the cursor (a landing), so it runs before the rig reads it.
   */
  before(cam: RigCamera, dt: number): void {
    const s = useCyberspace.getState()
    // A placing session is VIEW's (store/placeSession.ts): its view flies as VIEW's does (review of #1118, 3).
    const building = useBuilder.getState().active && !useBuilder.getState().quiet
    const tv = useTv.getState().on
    useViewFly.getState().setTouch(flyGesture.dir(performance.now()))
    this.lastCam = cam
    const follow = follows()
    viewOffset.follow = follow
    // The hand zoomed (a wheel, a pinch, a middle drag): the orbit's distance
    // is its own now, nothing to restore, and a restore under way gives way.
    if (handZoomed || panGesture.pinching) { this.preFlight = null; this.backTo = null }
    handZoomed = false
    // An orbit, a pinch or a wheel in progress is not rest: no landing under it.
    look.copy(cam.position).sub(cam.target)
    if (this.orbitValid && look.distanceToSquared(this.orbit) > 1e-10) viewOffset.hold()
    this.orbit.copy(look)
    this.orbitValid = true
    // VIEW ended (HOP, history, RETURN) after a fly brought the orbit in: back out to where it was.
    if (this.preFlight !== null && !driven()) this.askRestore()
    this.nearT = Math.min(1, this.nearT + (Math.max(0, dt) * 1000) / PIVOT_EASE_MS)

    // A zoom: an unlanded fly lands now, where it was flown at the old zoom,
    // and the rig frames the new zoom afresh (apply sees the scale change).
    if (this.lastScale !== null && s.scaleExp !== this.lastScale) {
      if (viewOffset.flown && driven()) {
        // In the coast: it rests just ahead of the camera first (review of #690, 3).
        this.settle(cam)
        const to = flownLanding(this.lastScale)
        // The cursor stays (owner item 58): the view's centre is framed again at the new zoom instead (apply), unless
        // it is too far off the cursor for a double to hold at the new zoom, where it lands as it used to.
        if (follow || !carriable(viewOffset, this.lastScale, s.scaleExp)) this.land(to)
        else this.carry = to
      }
      // The pan stays through a zoom (2026-12-03).
      viewOffset.clearKeepPan()
    }
    this.lastScale = s.scaleExp

    const flies = canFly(s, building) && !tv
    // The view stopped being one that flies (BUILD, RETURN, history) with a
    // fly unlanded: still a free view (BUILD), it lands now; else it eases back.
    if (!flies && viewOffset.flown) {
      // With the cursor staying where it was left (owner item 58), nothing lands: the camera eases back to the cursor.
      if (follow && driven() && !s.walking && !tv) this.land(flownLanding())
      viewOffset.releaseFly()
    }

    const dir = flies ? flyDir() : 0
    // "Identical to the MAIN mode movement" (owner, 2026-12-04), and MAIN walks level: keyboard and mouse fly along the
    // ground the camera faces, its yaw and never its pitch (W and S, and a fly button pressed with a mouse; looking
    // straight down, the way the top of the screen points; review of #1118 round 2, B: the orb that says W goes where
    // W goes). Touch flies along the line of sight, pitch and all, as before #1118 (owner, 2026-12-04, revised: touch
    // has no Space or C, so on a phone you look down and fly to descend): a two- or three-finger fly, the pad's FAR and
    // NEAR held, and a fly button pressed by a finger (lib/viewFly.ts flySight, per press). A and D (strafe) go along
    // the camera's right laid level; Space and C (vert) straight up and down the view's up (render y, the compass up,
    // as MAIN's Space and C). All of them one line, so a diagonal is no faster than a straight fly.
    const f = useViewFly.getState()
    const strafe = flies ? f.strafe : 0
    const vert = flies ? f.vert : 0
    this.flying = dir !== 0 || strafe !== 0 || vert !== 0
    if (this.flying) {
      move.set(0, 0, 0)
      const sight = dir !== 0 && flySight(f)
      if (sight) {
        // The line of sight, pitch and all.
        look.copy(cam.target).sub(cam.position)
        if (look.lengthSq() > 0) move.addScaledVector(look.normalize(), dir)
      }
      if ((dir !== 0 && !sight) || strafe !== 0) {
        // The ground the camera faces: its line of sight laid level, or straight down, the top of its screen laid level.
        look.copy(cam.target).sub(cam.position).setY(0)
        if (look.lengthSq() < 1e-6 * Math.max(1, cam.position.distanceToSquared(cam.target))) look.set(0, 1, 0).applyQuaternion(cam.quaternion).setY(0)
        if (look.lengthSq() > 0) {
          look.normalize()
          // Right is the ground direction turned a quarter: forward x up.
          right.set(-look.z, 0, look.x)
          move.addScaledVector(look, sight ? 0 : dir).addScaledVector(right, strafe)
        }
      }
      move.y += vert
      const n = move.length()
      if (n > 0) viewOffset.fly(move.x / n, move.y / n, move.z / n, 1, dt)
      else viewOffset.rest()
    } else viewOffset.rest()

    // The pan: any third-person view, never WALK or TV.
    const pans = !s.walking && !tv
    if (panGesture.take(px) && pans) {
      // A drag of one pixel moves the world under the finger by one pixel at
      // the distance of what the camera orbits, as OrbitControls pans.
      const dist = cam.position.distanceTo(cam.target)
      const k = (2 * dist * Math.tan((cam.fov * Math.PI) / 360)) / Math.max(1, cam.heightPx)
      right.set(1, 0, 0).applyQuaternion(cam.quaternion)
      up.set(0, 1, 0).applyQuaternion(cam.quaternion)
      viewOffset.pan(
        (-px.x * right.x + px.y * up.x) * k,
        (-px.x * right.y + px.y * up.y) * k,
        (-px.x * right.z + px.y * up.z) * k,
      )
    }
    // WALK and TV are first person and watching: the camera goes back to its orbit, the pan too.
    if (!pans && viewOffset.held) viewOffset.release()

    const event = viewOffset.step(dt * 1000)
    // The frame the fly's coast stops: the view's centre comes in along the
    // line of sight to just ahead of the camera, so the turn's pivot hands
    // over to there and the cursor lands there (arkinox, 2026-11-12: "I often
    // fly into a room that I want to look around, but my orbit takes me out of
    // the room immediately because my cursor appeared way off from where the
    // camera stopped"). Before the landing below is worked out from it.
    const moving = flies && viewOffset.moving
    // A held Enter or HOP HERE has kept every frame of the fly (bring), so nothing is flown here: the view comes in all
    // the same, and the cursor with it, just ahead of the camera as a press brings it.
    if (this.wasMoving && !moving && flies && (viewOffset.flown || bringingCursor())) this.comeNear(cam)
    this.wasMoving = moving
    if (event === 'glide-start') {
      const to = flies ? flownLanding() : null
      if (to) {
        // Where the box goes: the landing cell less the cursor's cell, in render cells.
        const origin = alignedOrigin(s.anchor, s.scaleExp)
        const a = aimCentres(s.cursor, origin, s.scaleExp, s.axes()).cell
        const b = aimCentres(to, origin, s.scaleExp, s.axes()).cell
        cursorGlide.from = s.cursor
        cursorGlide.dx = b[0] - a[0]
        cursorGlide.dy = b[1] - a[1]
        cursorGlide.dz = b[2] - a[2]
        this.landing = to
      } else viewOffset.cancelGlide()
    } else if (event === 'land') {
      if (flies && this.landing && cursorGlide.from === s.cursor) {
        this.land(this.landing)
        // The camera stays where the flight stopped: what the landing left
        // over (the view's centre inside the cell the cursor landed in) is
        // held, and the cursor's move itself is taken off it in apply.
        viewOffset.keep()
        this.keeping = true
      } else viewOffset.releaseFly()
      this.landing = null
    }
    // Enter or HOP HERE held (lib/viewFly.ts bringCursorDown): the cursor stays with the view, so a fly drags it.
    if (bringingCursor() && flies) this.bring()
    cursorGlide.share = viewOffset.glide
    // A zoom's frame has the flown view waiting to be framed again (carry): still flown, so nothing reading it blinks.
    useViewFly.getState().setFlown(viewOffset.flown || this.carry !== null)
    // Where a press would bring the cursor, while that is a cell or more off it (owner item 58): HOP HERE stands ready
    // for it and says TOO FAR for it (hud/TouchControls.tsx). A zoom's frame keeps the last answer.
    if (this.carry === null) {
      const at = useCyberspace.getState()
      const to = !follow && flies && !at.walking && !tv && driven() && viewOffset.flown ? flownLanding() : null
      useViewFly.getState().setBringTo(to && !samePosition(to, at.cursor) ? to : null)
    }
    // The recenter button shows while a pan holds the view off the cursor, or the view is that far off it, so a phone
    // can send the camera back to the cursor as the 0 key does (hud/RecentreButton.tsx).
    setViewPanned(pans && (viewOffset.panned || useViewFly.getState().bringTo !== null))
    // In flight a drag turns the camera in place; once the coast has stopped
    // the pivot eases back out to the view's centre, now just ahead (pivot).
    this.pivotAt.step(moving, dt * 1000)
  }

  /**
   * Bring the view's centre in along the line of sight to ORBIT_MIN_DISTANCE
   * ahead of the camera (lib/viewCamera.ts nearShift), the camera staying put.
   * The orbit's own closest approach, so the controls never push the camera
   * back out to it. Recorded as flown, so the cursor lands there; owed to the
   * follow point alone (apply), not the camera.
   */
  private comeNear(cam: RigCamera): void {
    look.copy(cam.position).sub(cam.target)
    nearShift(look, ORBIT_MIN_DISTANCE, near)
    if (near.x === 0 && near.y === 0 && near.z === 0) return
    const from = look.length()
    if (this.preFlight === null) this.preFlight = from
    // What the lamp is still owed, plus this: it fades from where it stands, never stepping.
    this.nearGap = this.reachOwed + (from - ORBIT_MIN_DISTANCE)
    this.nearT = 0
    viewOffset.slide(near.x, near.y, near.z)
    this.applied.x += near.x; this.applied.y += near.y; this.applied.z += near.z
    this.nearOwed.x += near.x; this.nearOwed.y += near.y; this.nearOwed.z += near.z
  }

  /**
   * A fly that will not wait out its coast (a pad press, a zoom, BUILD): the
   * coast stops where it is and the view's centre comes in just ahead of the
   * camera now, so the landing is there (review of #690, 3). Only a coast
   * still running: once it has stopped the view has already come in, and the
   * camera here (between frames, the last frame's, whose target was the far
   * one) would bring it in a second time, past the camera. Not while a fly
   * key is held: that fly goes on.
   */
  settle(cam: RigCamera | null = this.lastCam): void {
    if (!viewOffset.flown || !viewOffset.moving || flyAsked() || !cam) return
    viewOffset.stopCoast()
    this.wasMoving = false
    this.comeNear(cam)
  }

  /** RECALL or VIEW ending: the orbit goes back out to its distance before the fly brought it in (restoreOrbit). */
  private askRestore(): void {
    if (this.preFlight === null) return
    this.backTo = this.preFlight
    this.preFlight = null
  }

  /** The orbit distance being eased back out to, or null. */
  get restoreTo(): number | null {
    return this.backTo
  }

  /** In WALK, which eases nothing: the distance leaving WALK returns to, once (Scene.tsx), or null. */
  takeRestore(): number | null {
    const r = this.backTo
    this.backTo = null
    return r
  }

  /**
   * One frame, `dt` seconds, of the orbit easing back out to its distance
   * before a fly (askRestore), along the line the camera looks down, as the
   * tutorial's zoom eases (Scene.tsx). Given up for good when anything else
   * takes the camera: `held` (WALK, a press on the scene, the tutorial's
   * zoom, a /demo step, WALK's eye), a fly (review of #690, round 2), or a
   * hand zoom (before).
   * Returns whether it moved the camera.
   */
  restoreOrbit(camera: Vector3, target: Vector3, dt: number, held: boolean): boolean {
    if (this.backTo === null) return false
    if (held || this.flying || viewOffset.flown) { this.backTo = null; return false }
    look.copy(camera).sub(target)
    const cur = look.length()
    if (cur < 1e-4) look.set(0, 0, 1)
    const to = Math.min(GRID_RADIUS * 4, Math.max(ORBIT_MIN_DISTANCE, this.backTo))
    const d = cur < 1e-4 ? to : cur + (to - cur) * (1 - Math.exp(-Math.max(0, dt) / 0.4))
    camera.copy(target).addScaledVector(look.normalize(), d)
    if (Math.abs(d - to) < 0.05) this.backTo = null
    return true
  }

  /** How much of a turn is made about the camera now: 1 in flight, 0 at rest (lib/viewCamera.ts FlightPivot). */
  get pivotWeight(): number {
    return this.pivotAt.weight
  }

  /**
   * The distance the view's centre came in by when the fly stopped, still
   * owed to whatever reads the camera's distance from its target as a reach
   * (the headlamp, Scene.tsx HeadlampRig): it fades over PIVOT_EASE_MS, with
   * the pivot's handover, so the lamp's reach comes in rather than stepping;
   * its own fade, so another fly started in it does not cut it short.
   */
  get reachOwed(): number {
    return this.nearGap * (1 - ease(this.nearT))
  }

  /**
   * Note the camera less its target, as it stands, so the next pivot can tell
   * the hand's turn (OrbitControls, drag-to-steer) from the rig's own moves.
   */
  mark(camera: Vector3, target: Vector3): void {
    this.turnFrom.copy(camera).sub(target)
    this.turnValid = true
  }

  /**
   * The camera turned about its target since the last mark: in flight, slide
   * the camera, the target and the follow point together so the turn is one
   * about the camera instead (lib/viewCamera.ts FlightPivot), and record the
   * slide as flown so the cursor lands where the view now centres. Marks
   * afresh. Never moves the camera but to answer a turn. `answer` false (the
   * tutorial's auto-rotate is on, whose turn is the camera's, not a hand's)
   * only marks.
   */
  pivot(camera: Vector3, target: Vector3, follow: Vector3, answer = true): void {
    if (answer && this.turnValid && viewOffset.flown && this.pivotAt.weight > 0) {
      turned.x = camera.x - target.x; turned.y = camera.y - target.y; turned.z = camera.z - target.z
      this.pivotAt.shift(this.turnFrom, turned, slid)
      if (slid.x !== 0 || slid.y !== 0 || slid.z !== 0) {
        camera.x += slid.x; camera.y += slid.y; camera.z += slid.z
        target.x += slid.x; target.y += slid.y; target.z += slid.z
        follow.x += slid.x; follow.y += slid.y; follow.z += slid.z
        // Already in the camera and the follow point: apply owes nothing for it.
        viewOffset.slide(slid.x, slid.y, slid.z)
        this.applied.x += slid.x; this.applied.y += slid.y; this.applied.z += slid.z
      }
    }
    this.mark(camera, target)
  }

  /**
   * The frame's target `aim` (render, drawn frame), and how far the render
   * frame shifted since the last frame, or null when there is no continuous
   * path (a zoom, a cut, the first frame): the camera and follow point take
   * the offset's change, and `aim` comes back with the offset added.
   * `zoomed`: the path broke for a zoom, which keeps the pan (in render
   * cells); a cut or the first frame does not.
   */
  apply(aim: Vector3, shift: readonly [number, number, number] | null, camera: Vector3, follow: Vector3, zoomed = false): void {
    if (shift === null) {
      // The rig framed the camera itself (a zoom, a cut): back on the orbit,
      // nothing owed, but for a zoom's pan, which the rig frames with the
      // cursor (Scene.tsx carryOrbit carries the camera to it).
      if (zoomed) viewOffset.clearKeepPan()
      else viewOffset.clear()
      // A zoom with the view flown off the cursor (before): the view's centre, framed again at the new zoom.
      if (zoomed && this.carry) this.carryZoom(this.carry)
      this.carry = null
      viewOffset.offset(want)
      this.applied.set(want.x, want.y, want.z)
      // A zoom that settled a coasting fly first (before): the follow point
      // has come in, so the zoom carries the near orbit (Scene.tsx carryOrbit).
      follow.add(this.nearOwed)
      this.nearOwed.set(0, 0, 0)
      this.nearGap = 0
      this.keeping = false
      this.last.copy(aim)
      this.lastValid = true
      cursorGlide.share = 0
      aim.x += want.x
      aim.y += want.y
      aim.z += want.z
      setViewCentre(want.x, want.y, want.z)
      return
    }
    if (this.lastValid && viewOffset.active) {
      // The target moved in the world (not by the frame's shift): the cursor
      // moved. The offset eases back from exactly where the camera is.
      const dx = aim.x - (this.last.x + shift[0])
      const dy = aim.y - (this.last.y + shift[1])
      const dz = aim.z - (this.last.z + shift[2])
      if (Math.abs(dx) > OFFSET_EPS || Math.abs(dy) > OFFSET_EPS || Math.abs(dz) > OFFSET_EPS) {
        // The fly's own landing is held where it is (ViewOffset.keep); any
        // other move of the cursor eases what is flown or kept back onto the
        // orbit. A pan alone takes no part: the camera follows the cursor
        // with the pan kept, as it follows with none (2026-12-03).
        if (this.keeping || viewOffset.rebase(dx, dy, dz)) {
          if (this.keeping) viewOffset.keptMove(dx, dy, dz)
          this.applied.x -= dx
          this.applied.y -= dy
          this.applied.z -= dz
        }
      }
    }
    this.keeping = false
    this.last.copy(aim)
    this.lastValid = true
    viewOffset.offset(want)
    const ddx = want.x - this.applied.x
    const ddy = want.y - this.applied.y
    const ddz = want.z - this.applied.z
    if (ddx !== 0 || ddy !== 0 || ddz !== 0) {
      camera.x += ddx; camera.y += ddy; camera.z += ddz
      follow.x += ddx; follow.y += ddy; follow.z += ddz
      this.applied.set(want.x, want.y, want.z)
    }
    // A stopped fly's view centre, come in to just ahead (comeNear): the
    // follow point goes straight there, along the line of sight, and the
    // camera does not, so it neither moves nor (locked) chases the follow.
    if (this.nearOwed.x !== 0 || this.nearOwed.y !== 0 || this.nearOwed.z !== 0) {
      follow.add(this.nearOwed)
      // The camera less its target changes by this, not by a hand: no hold, no dolly for it.
      this.orbit.sub(this.nearOwed)
      this.nearOwed.set(0, 0, 0)
    }
    aim.x += want.x
    aim.y += want.y
    aim.z += want.z
    setViewCentre(want.x, want.y, want.z)
    // Flown out of the field's reach: the view re-anchors on where it has
    // flown, the cursor staying where it waits (useCyberspace reanchorView).
    // Asked again only once the view has gone a cell on from where it was
    // last declined, so a decline costs nothing per frame (review N2).
    if (viewOffset.flown && (Math.abs(aim.x) > GRID_RADIUS || Math.abs(aim.y) > GRID_RADIUS || Math.abs(aim.z) > GRID_RADIUS) &&
      !(this.declined && aim.distanceToSquared(this.declinedAt) < 1)) {
      const at = driven() ? flownLanding() : null
      if (at) {
        const s = useCyberspace.getState()
        const before = s.anchor
        s.reanchorView(at)
        const after = useCyberspace.getState()
        if (after.anchor !== before) { flyFocus = after.focus; this.declined = false } else { this.declinedAt.copy(aim); this.declined = true }
      }
    }
  }

  /**
   * Land an unlanded fly now, at once (BUILD entering, RECALL: they ask
   * through landFly). BUILD's lands just ahead of the camera, a coast cut
   * short (settle). RECALL's (`home`) is about to go home: no settling, the
   * orbit goes back out to its distance before the fly (takeRestore), and a
   * pan eases out (recentre).
   */
  landNow(home = false): void {
    // RECALL brings the view home with the cursor: a pan goes too, eased (recentre).
    if (home) { this.askRestore(); this.recentre() }
    if (!viewOffset.flown || !driven()) return
    if (!home) this.settle()
    this.land(flownLanding())
    viewOffset.releaseFly()
    this.landing = null
  }

  /** Stop a fly where it is, no landing, the cursor left alone (stopFlyHere). */
  stopHere(): void {
    viewOffset.stopCoast()
    viewOffset.keep()
    this.landing = null
  }

  /**
   * The rig re-framed the camera itself (a cut or a re-frame in its effect):
   * nothing owed, nothing to compare with. `keepOrbit`: a cut that keeps the
   * orbit (Scene.tsx's two), after which a restore still stands; a re-frame
   * straight on sets its own distance, so none does (second review, C).
   */
  reset(keepOrbit = false): void {
    viewOffset.clear()
    this.applied.set(0, 0, 0)
    this.lastValid = false
    this.declined = false
    this.turnValid = false
    this.wasMoving = false
    this.nearGap = 0
    this.nearOwed.set(0, 0, 0)
    this.keeping = false
    // A cut that ends VIEW (RETURN's, review of #690 round 2) asks the restore
    // first, as RECALL asks it; a re-frame straight on drops any.
    if (keepOrbit && !driven()) this.askRestore()
    if (!keepOrbit) this.backTo = null
    this.preFlight = null
    this.pivotAt.clear()
    cursorGlide.share = 0
    setViewCentre(0, 0, 0)
    setViewPanned(false)
  }

  /**
   * Back to the default view (the recentre button, the 0 key): the pan eases
   * out and the camera glides back onto its orbit about the cursor, its
   * angle and distance kept. Returns whether the view was off it.
   */
  recentre(): boolean {
    const off = viewOffset.recentre()
    setViewPanned(false)
    return off
  }

  /**
   * Enter or HOP HERE pressed (lib/viewFly.ts bringCursorDown): the cursor comes to where the view is, as the old
   * landing put it, the camera not moving. A coast still running stops just ahead of the camera first, as a pad
   * press stopped it (settle).
   */
  bringNow(): void {
    this.settle()
    this.bring()
  }

  /**
   * The cursor onto the view's centre now, held as a landing is (keep): the camera stays exactly where it is and the
   * cursor's move is taken off what it holds (apply). Nothing when the view has not flown off the cursor.
   */
  private bring(): void {
    if (!driven() || useCyberspace.getState().walking) return
    // What the last bring kept (under a cell) counts too, or a fly dragging the cursor a fraction of a cell a frame
    // would never leave its cell. Not before apply has taken the last landing's move off it (keeping): until then it
    // still holds the whole way the cursor just came.
    if (!this.keeping) viewOffset.foldKept()
    if (!viewOffset.flown) return
    this.land(flownLanding())
    viewOffset.keep(false)
    this.keeping = true
    this.landing = null
  }

  /**
   * The view flown off the cursor, framed again at the new zoom (owner item 58): what is flown becomes the way from
   * the cursor to `at` in the new zoom's cells, so the camera stays on the spot it was looking at and the cursor
   * stays where it was left.
   */
  private carryZoom(at: Position): void {
    const s = useCyberspace.getState()
    const origin = alignedOrigin(s.anchor, s.scaleExp)
    const axes = s.axes()
    const a = placeCentre(s.cursor, origin, s.scaleExp, axes)
    const b = placeCentre(at, origin, s.scaleExp, axes)
    viewOffset.setFlown(b[0] - a[0], b[1] - a[1], b[2] - a[2])
  }

  private land(to: Position | null): void {
    const s = useCyberspace.getState()
    // A fly too short to leave the cursor's cell writes nothing.
    if (!to || samePosition(to, s.cursor)) return
    s.aimView(to, s.anchorPlane)
  }
}

/** The rig's one offset. */
export const viewRig = new ViewRigOffset()

// BUILD entering lands an unlanded fly before it reads the cursor (useBuilder enter, review N6); RECALL too, going home.
setFlyLander((home) => viewRig.landNow(home))
setFlyStopper(() => viewRig.stopHere())
// Enter's or HOP HERE's press brings the cursor to the view (owner item 58).
setCursorBringer(() => viewRig.bringNow())

type Listening = Pick<EventTarget, 'addEventListener' | 'removeEventListener'>

/** The events a finger from off the scene is kept from the camera by (installFlyTouches' gate). */
const GATED = ['pointermove', 'pointerup', 'pointercancel'] as const

/**
 * Feed the presses that land on `surface` to the fly and pan gestures:
 * downs on the surface, moves and lifts on `doc` in the capture phase, and
 * the page's own count of fingers left after each lift. A mouse's right
 * button, or its left with Shift held, drags a pan. Returns the uninstall.
 */
export function installFlyTouches(surface: Listening, doc: Listening, win: Listening, clock: () => number = () => performance.now()): () => void {
  const touch = (e: PointerEvent): boolean => e.pointerType === 'touch'
  let mouse: { id: number; x: number; y: number } | null = null
  // A middle press: OrbitControls' dolly, once it drags past the slop.
  let orbiting: { id: number; x: number; y: number; button: number } | null = null
  // Fingers that landed off the scene (a HUD button, a panel): never the camera's.
  const elsewhere = new Set<number>()
  // Every finger, on the document first (the capture phase runs from the top
  // down): the surface's own listener, which hears it next, takes it back.
  const landed = (ev: Event): void => {
    const e = ev as PointerEvent
    if (e.pointerType === 'mouse') return
    // The first finger of a touch, wherever it lands: any still listed lifted
    // unheard, and a touch begun on a pad key is a new touch, whose scene tap
    // is a tap again (sceneTouch; the scene's own first finger clears it too).
    if (e.isPrimary) { elsewhere.clear(); sceneTouch.multi = false }
    elsewhere.add(e.pointerId)
  }
  // On the way out of the page, after the controls' own handlers: a finger
  // (or pen) from elsewhere goes no further while anything is pressed on
  // the scene, a finger, the mouse or a pen (review of #685, 1).
  const gate = (ev: Event): void => {
    const e = ev as PointerEvent
    if (e.pointerType === 'mouse' || !elsewhere.has(e.pointerId)) return
    if (e.type !== 'pointermove') elsewhere.delete(e.pointerId)
    if (sceneHeld()) e.stopImmediatePropagation()
  }
  const down = (ev: Event): void => {
    const e = ev as PointerEvent
    if (e.pointerType === 'mouse') {
      sceneTouch.multi = false
      sceneMouse.down = true
      if (e.button === 2 || (e.button === 0 && e.shiftKey)) {
        mouse = { id: e.pointerId, x: e.clientX, y: e.clientY }
        panGesture.setMouse(true)
      // The middle button dollies: dragged, it is a hand zoom (move).
      } else if (e.button === 1) orbiting = { id: e.pointerId, x: e.clientX, y: e.clientY, button: e.button }
      return
    }
    if (e.pointerType === 'pen') { elsewhere.delete(e.pointerId); scenePen = e.pointerId; sceneTouch.multi = false; return }
    if (!touch(e)) return
    elsewhere.delete(e.pointerId)
    // The first finger of a touch: no other is down, so any finger still
    // counted is one whose lift was never heard (it ended off the page, or
    // a handler swallowed it) and must not turn two fingers into three.
    if (e.isPrimary) { flyGesture.clear(); panGesture.clear(); sceneTouch.multi = false }
    const at = clock()
    flyGesture.down(e.pointerId, e.clientX, e.clientY, at)
    panGesture.down(e.pointerId, e.clientX, e.clientY, at)
    // Two fingers on the scene: no finger of this touch is a tap any more (scene/sceneEvents.ts).
    if (panGesture.fingers >= 2) sceneTouch.multi = true
  }
  const move = (ev: Event): void => {
    const e = ev as PointerEvent
    // The middle button drags OrbitControls' dolly: a hand zoom.
    if (orbiting && e.pointerId === orbiting.id && Math.hypot(e.clientX - orbiting.x, e.clientY - orbiting.y) > PINCH_SLOP_PX) handZoomed = true
    if (mouse && e.pointerId === mouse.id) {
      // A release this listener never heard (let go off the page) ends the drag.
      if ((e.buttons & 3) === 0) { mouse = null; panGesture.setMouse(false); return }
      panGesture.drag(e.clientX - mouse.x, e.clientY - mouse.y)
      mouse.x = e.clientX
      mouse.y = e.clientY
      return
    }
    // A pen moving with its tip up let go where the page did not hear it.
    if (scenePen === e.pointerId && (e.buttons & 1) === 0) scenePen = null
    if (!touch(e)) return
    flyGesture.move(e.pointerId, e.clientX, e.clientY)
    panGesture.move(e.pointerId, e.clientX, e.clientY)
  }
  const up = (ev: Event): void => {
    const e = ev as PointerEvent
    if (e.pointerType === 'mouse') { sceneMouse.down = false; orbiting = null }
    if (mouse && e.pointerId === mouse.id) { mouse = null; panGesture.setMouse(false); return }
    if (scenePen === e.pointerId) { scenePen = null; return }
    if (!touch(e)) return
    flyGesture.up(e.pointerId, clock())
    panGesture.up(e.pointerId)
  }
  // The wheel on the scene is OrbitControls' zoom: a hand zoom.
  const wheel = (): void => { handZoomed = true }
  // After the lift's pointer event: how many fingers the page says are still down.
  const left = (ev: Event): void => {
    const n = (ev as TouchEvent).touches?.length ?? 0
    flyGesture.touchesLeft(n)
    panGesture.touchesLeft(n)
  }
  const clear = (): void => {
    flyGesture.clear()
    panGesture.clear()
    mouse = null
    orbiting = null
    scenePen = null
    elsewhere.clear()
    sceneMouse.down = false
    useViewFly.getState().setTouch(0)
  }
  // In the capture phase, so the gestures have counted a finger before
  // OrbitControls hears it land.
  surface.addEventListener('pointerdown', down, { capture: true })
  surface.addEventListener('wheel', wheel, { capture: true, passive: true } as AddEventListenerOptions)
  doc.addEventListener('pointerdown', landed, true)
  doc.addEventListener('pointermove', move, true)
  doc.addEventListener('pointerup', up, true)
  doc.addEventListener('pointercancel', up, true)
  doc.addEventListener('touchend', left, true)
  doc.addEventListener('touchcancel', left, true)
  // The page's root element, bubbling: below the document, so the gate runs
  // before any document listener whenever it was added (OrbitControls adds
  // its own as each drag starts). Without one (the tests), the document itself.
  const root: Listening = (doc as { documentElement?: Listening | null }).documentElement ?? doc
  for (const type of GATED) root.addEventListener(type, gate)
  win.addEventListener('blur', clear)
  return () => {
    surface.removeEventListener('pointerdown', down, { capture: true })
    surface.removeEventListener('wheel', wheel, { capture: true })
    doc.removeEventListener('pointerdown', landed, true)
    doc.removeEventListener('pointermove', move, true)
    doc.removeEventListener('pointerup', up, true)
    doc.removeEventListener('pointercancel', up, true)
    doc.removeEventListener('touchend', left, true)
    doc.removeEventListener('touchcancel', left, true)
    for (const type of GATED) root.removeEventListener(type, gate)
    win.removeEventListener('blur', clear)
    clear()
  }
}

/** Feed the presses that land on `surface` (the scene's canvas) to the fly and pan gestures. */
export function useFlyTouches(surface: HTMLElement): void {
  useEffect(() => installFlyTouches(surface, surface.ownerDocument, window), [surface])
}
