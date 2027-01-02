/**
 * undertowOutside.ts - UNDERTOW seen from outside (lib/ships/outside.ts; scene/ships/ShipOutside.tsx places and leans
 * it): the approved craft in real shiny black, built about the pilot's eye, floating over the track.
 *
 * | Part | What it reads each frame (state.ts undertowLive) |
 * |---|---|
 * | the hull | `float`, `slide`: moved up and down under the eye by the float over the design's own (tune.ts float.height), so the pads rise and squat while the eye's pivot stays; a little sideways by the slide (body.ts does both) |
 * | the airbrakes | `brakeL`, `brakeR`: each flap stands up off its engine pod on its hinge, its strut after it |
 * | the antigrav field | `float`, `squeeze`, `air`: the violet from the pads' soles down to the track, its foot staying on the surface while the hull rises and squats, a pool where it lands, dipping under the surface when the hull is low |
 * | the turn's waves | `turn`: violet half rings streaming out over the track on the OUTSIDE of the turn |
 * | the engines | `accel` and the speed: their light, longer and brighter |
 * | the speed | one smooth fill along the thin lamp on each of the hood's edges, dark glass unlit, white-hot at the top |
 * | the tail light | a glowing decal on the rear panel, brighter with an airbrake out |
 * | a landing | `impact`, `landedAt`, `clock`: a spray of sparks from under the pads, thrown out and back, bouncing and skidding on the course; the field squashed flat and a hard flash where it meets the course, all by how hard it hit |
 * | a wall's scrape | `scrape`, `scrapeSide` (and `lip`, `lipSide`, a small one): a stream of sparks off that side's outer edge while it scrapes |
 *
 * The model must have come (data.ts loadUndertow): until then it is empty.
 */

import { Group, type Mesh, type Object3D } from 'three'
import { undertowModule } from './data'
import { UNDERTOW_EYE } from './look'
import { undertowLive } from './state'

/** Build the craft seen from outside. `lite`: the light craft, as other people's and a well's reflection are drawn: nothing moves. */
export function buildUndertowOutside(opts: { lite?: boolean } = {}): { object: Object3D; dispose: () => void } {
  const mod = undertowModule()
  const object = new Group()
  if (!mod) return { object, dispose: () => undefined }
  const body = mod.buildUndertowBody({ lite: opts.lite })
  body.group.position.set(-UNDERTOW_EYE[0], -UNDERTOW_EYE[1], -UNDERTOW_EYE[2])
  object.add(body.group)
  if (!opts.lite) {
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
          body.live({ brakeL: u.brakeL, brakeR: u.brakeR, squeeze: u.squeeze, accel: u.accel, speed: Math.abs(u.speed), top: u.top, lip: u.lip, lipSide: u.lipSide, clock: performance.now() / 1000, float: u.float, turn: u.turn, slide: u.slide, air: u.air, impact: u.impact, landedAt: u.landedAt, rideClock: u.clock, scrape: u.scrape, scrapeSide: u.scrapeSide })
        }
        was.apply(first, a)
      }
    }
  }
  return { object, dispose: () => body.dispose() }
}
