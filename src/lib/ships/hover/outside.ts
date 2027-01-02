/**
 * outside.ts - a hovercraft after UNDERTOW seen from outside (lib/ships/outside.ts; scene/ships/ShipOutside.tsx places
 * and leans it), the way UNDERTOW's is (undertow/undertowOutside.ts): its model built about the pilot's eye, floating
 * over the track, every moving part and light driven once a frame from the one hover state (undertow/state.ts).
 * The model must have come (its data.ts): until then it is empty.
 */

import { Group, type Mesh, type Object3D } from 'three'
import { undertowLive as hoverLive } from '../undertow/state'
import type { HoverCraft } from './craft'

/** Build the craft seen from outside. `lite`: the light craft, as other people's and a well's reflection are drawn: nothing moves. */
export function buildHoverOutside(craft: HoverCraft, opts: { lite?: boolean } = {}): { object: Object3D; dispose: () => void } {
  const mod = craft.module()
  const object = new Group()
  if (!mod) return { object, dispose: () => undefined }
  const body = mod.buildBody({ lite: opts.lite })
  const eye = craft.look.eye
  body.group.position.set(-eye[0], -eye[1], -eye[2])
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
          const u = hoverLive
          body.live({ brakeL: u.brakeL, brakeR: u.brakeR, squeeze: u.squeeze, accel: u.accel, speed: Math.abs(u.speed), top: u.top, lip: u.lip, lipSide: u.lipSide, clock: performance.now() / 1000, float: u.float, turn: u.turn, slide: u.slide, air: u.air, impact: u.impact, landedAt: u.landedAt, rideClock: u.clock, scrape: u.scrape, scrapeSide: u.scrapeSide })
        }
        was.apply(first, a)
      }
    }
  }
  return { object, dispose: () => body.dispose() }
}
