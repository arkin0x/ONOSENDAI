/**
 * ahead.ts - a ship made ready before it is first sat in.
 *
 * The first sit-down stood still for 3.8 s on a slow machine: 3.0 s of it the browser building the ship's five shader
 * programs, all at once, in the frame that first needs them, and 0.3 s working out the cockpit's shape and the sky its
 * metal mirrors. Here it is all done earlier, a piece at a time, while nobody is doing anything: a program is asked for,
 * and the next piece waits until the browser says it is finished. With KHR_parallel_shader_compile (Chrome on Android, as
 * three's compileAsync reads it: `isReady`) the browser builds it in the background and no frame waits. Without it
 * `isReady` says yes at once and the next look at the program waits until it is built: that frame is held up, one
 * shader's worth, here and not at the sit-down.
 *
 * WHEN (scene/ships/ShipsAhead.tsx): a ship you own is in the hotbar, and you are truly still (scene/ships/still.ts):
 * nothing touched and nothing moving for two seconds. A player with no ship never gets here.
 *
 * A NEW SHIP adds its line to AHEAD below, and nothing else: the slow pieces its look is made from, then its cockpit and
 * its outside. A builder that makes its pieces once and keeps them costs nothing the second time.
 */

import type { Camera, Material, Mesh, Object3D, Scene, WebGLRenderer } from 'three'
import { SAILFIN, SKIFF } from '../shipDef'
import { sailfinParts } from '../sailfin/model'
import { buildSailfinCockpit } from '../sailfin/sailfinCockpit'
import { buildSailfinOutside } from '../sailfin/sailfinOutside'
import { skiffParts } from '../skiff/model'
import { acquireSky, SKY_AHEAD } from '../skiff/sky'
import { buildSkiffCockpit } from '../skiff/skiffCockpit'
import { buildSkiffOutside } from '../skiff/skiffOutside'

/** One piece: work done and kept by its own module, or something built, whose shaders are then built one by one. */
export type AheadPiece = () => Object3D | void

/** What each kind of ship is made ready from, in order: first what the seat needs, then what is seen from behind. */
export const AHEAD: Record<string, readonly AheadPiece[]> = {
  [SKIFF.id]: [
    ...SKY_AHEAD,
    () => { acquireSky() },
    () => { skiffParts('seat') },
    () => buildSkiffCockpit().group,
    () => { skiffParts('outside') },
    () => buildSkiffOutside().object,
  ],
  [SAILFIN.id]: [
    ...SKY_AHEAD,
    () => { acquireSky() },
    () => { sailfinParts('seat') },
    () => buildSailfinCockpit().group,
    () => { sailfinParts('outside') },
    () => buildSailfinOutside().object,
  ],
}

/** The programs a renderer holds, as far as this reads them. */
interface Program { isReady(): boolean; program: WebGLProgram; diagnostics?: { runnable: boolean; programLog: string } }

const programOf = (gl: WebGLRenderer, m: Material): Program | undefined => (gl.properties.get(m) as { currentProgram?: Program }).currentProgram

/** Everything under `o` that is drawn, one for each material. */
function drawnIn(o: Object3D): Object3D[] {
  const seen = new Set<Material>(), out: Object3D[] = []
  o.traverse((c) => {
    const m = (c as Mesh).material as Material | Material[] | undefined
    if (!m) return
    const fresh = (Array.isArray(m) ? m : [m]).filter((x) => !seen.has(x))
    if (fresh.length === 0) return
    for (const x of fresh) seen.add(x)
    // On its own, so that compiling it compiles nothing under it.
    const alone = c.clone(false)
    ;(alone as Mesh).material = m
    out.push(alone)
  })
  return out
}

export interface Ahead {
  /** Make `kind` ready too, after what is already asked for. Once a kind. */
  want(kind: string): void
  /** Something is left to do. */
  busy(): boolean
  /**
   * One piece of work, between frames. `render` hands work to the end of the scene's next render, where its shaders are
   * built for the target the scene is truly drawn to; `still` is asked again there, and a no leaves the shader for later.
   * True when a piece was started, false when it is waiting or done.
   */
  step(gl: WebGLRenderer, atRenderEnd: (work: (scene: Scene, camera: Camera) => void) => void, still?: () => boolean): boolean
}

export function makeAhead(pieces: Record<string, readonly AheadPiece[]> = AHEAD): Ahead {
  const asked = new Set<string>()
  const todo: AheadPiece[] = []
  const compile: Object3D[] = []
  // Never disposed: a material let go would take its program with it.
  const kept: Object3D[] = []
  let waiting: Material[] = [], queued = false
  return {
    want(kind) {
      if (asked.has(kind)) return
      asked.add(kind)
      todo.push(...(pieces[kind] ?? []))
    },
    busy: () => todo.length > 0 || compile.length > 0 || waiting.length > 0 || queued,
    step(gl, atRenderEnd, still = () => true) {
      if (queued) return false
      waiting = waiting.filter((m) => {
        const p = programOf(gl, m)
        if (!p) return false
        if (!p.isReady()) return true
        // Three leaves out its own check in built code (lib/keepPrograms.ts), since it makes the frame wait. Finished, it
        // is answered at once: one that did not link says so where a ship's safety net looks for it (skiff/check.ts).
        const ctx = gl.getContext()
        if (!p.diagnostics && !ctx.isContextLost() && ctx.getProgramParameter(p.program, ctx.LINK_STATUS) === false) p.diagnostics = { runnable: false, programLog: ctx.getProgramInfoLog(p.program) ?? '' }
        return false
      })
      if (waiting.length > 0) return false
      const next = compile.shift()
      if (next) {
        queued = true
        atRenderEnd((scene, camera) => {
          queued = false
          if (!still()) { compile.unshift(next); return }
          try {
            gl.compile(next, camera, scene)
            const m = (next as Mesh).material as Material | Material[]
            waiting = Array.isArray(m) ? [...m] : [m]
          } catch (e) { console.warn('[onosendai] a shader could not be built ahead', e) }
        })
        return true
      }
      const piece = todo.shift()
      if (!piece) return false
      // Never a reason to lose the app: at worst it is made at the first sit-down, as before.
      try { const o = piece(); if (o) { kept.push(o); compile.push(...drawnIn(o)) } } catch (e) { console.warn('[onosendai] a ship could not be made ahead', e) }
      return true
    },
  }
}
