/**
 * undertowOutside.ts - UNDERTOW seen from outside (lib/ships/outside.ts; scene/ships/ShipOutside.tsx places and leans
 * it): the approved craft in real shiny black, built about the pilot's eye, floating over the track.
 *
 * | Part | What it reads each frame (state.ts undertowLive) |
 * |---|---|
 * | the hull | `float`: moved up and down under the eye by the float over the design's own (tune.ts float.height), so the pads rise and squat while the eye's pivot stays |
 * | the airbrakes | `brakeL`, `brakeR`: each flap stands up off its engine pod on its hinge, its strut after it |
 * | the antigrav light | `squeeze`: the violet in the hollow under the hull, the pads' soles and their falling rings, brighter squeezed, dimmer light |
 * | the engines | `accel` and the speed: their light, longer and brighter |
 * | the speed lamps | the speed: eight marks along the hood's edges, white-hot at the top |
 * | the tail light | a glowing decal on the rear panel, brighter with an airbrake out |
 * | sparks | `lip`, `lipSide`: at that side's rear pad while it scrapes a wall's lip |
 *
 * The model must have come (data.ts loadUndertow): until then it is empty.
 */

import { Group, type Mesh, type Object3D } from 'three'
import { undertowModule } from './data'
import { UNDERTOW_EYE } from './look'
import { undertowLive } from './state'
import { UNDERTOW_TUNE } from './tune'

/** How far the hull may be moved off its rest by the float, at scale 1: a wild number never throws it off the eye. */
const FLOAT_MOST = 3

/** Build the craft seen from outside. `lite`: the light craft, as other people's and a well's reflection are drawn: nothing moves. */
export function buildUndertowOutside(opts: { lite?: boolean } = {}): { object: Object3D; dispose: () => void } {
  const mod = undertowModule()
  const object = new Group()
  if (!mod) return { object, dispose: () => undefined }
  const body = mod.buildUndertowBody({ lite: opts.lite })
  body.group.position.set(-UNDERTOW_EYE[0], -UNDERTOW_EYE[1], -UNDERTOW_EYE[2])
  object.add(body.group)
  if (!opts.lite) {
    const rest = body.hull.position.y
    // Asked once a frame, from the craft's first part drawn.
    const first = body.hull.children.find((c) => (c as Mesh).isMesh) as Mesh | undefined
    if (first) {
      const was = first.onBeforeRender
      let frame = -1
      first.onBeforeRender = (...a) => {
        const now = a[0].info.render.frame
        if (now !== frame) {
          frame = now
          const u = undertowLive
          const lift = Number.isFinite(u.float) ? u.float - UNDERTOW_TUNE.float.height : 0
          body.hull.position.y = rest + Math.min(FLOAT_MOST, Math.max(-FLOAT_MOST, lift))
          body.live({ brakeL: u.brakeL, brakeR: u.brakeR, squeeze: u.squeeze, accel: u.accel, speed: Math.abs(u.speed), top: u.top, lip: u.lip, lipSide: u.lipSide, clock: performance.now() / 1000 })
        }
        was.apply(first, a)
      }
    }
  }
  return { object, dispose: () => body.dispose() }
}
