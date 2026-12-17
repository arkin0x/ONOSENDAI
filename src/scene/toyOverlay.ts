/**
 * toyOverlay.ts - the prize toys drawn in front of blocks (owner, 2026-12-17, two Missiles bubbles behind compiled
 * blocks: "item bubbles behind blocks - please fix. they need to be in front").
 *
 * A toy (its glow, its model and its name: scene/PrizeToys.tsx) is drawn after everything else in the frame, the depth
 * cleared just before it, so nothing in the world hides it, while the toys still hide one another by depth as solid
 * things do (one in front of another, its own faces in order). Only the depth is cleared: the stencil that tells the
 * glow over a face from the glow over open space (shardFaces.ts ADDITIVE_OFF_FACES) stays, and the blending is the
 * toys' own, so the bloom sees a toy over rock exactly as it sees one standing in front of rock.
 *
 * three sorts a frame's draws by their group's order first (WebGLRenderLists painterSortStable: `groupOrder`, the
 * renderOrder of the nearest Group above), and a Group inside resets it to its own. So every Group under the toys
 * carries TOY_GROUP_ORDER (keepToyOrder, each frame: a ShardMesh mounts its groups as its parts arrive), and the
 * clearing draw is first among them (DEPTH_CLEAR_ORDER).
 */

import { BufferAttribute, BufferGeometry, Mesh, MeshBasicMaterial, type Object3D, type WebGLRenderer } from 'three'

/** The toys' group order: after every other draw in the world (the cursor's lines, the highest elsewhere, are 10s). */
export const TOY_GROUP_ORDER = 1_000_000
/** The clearing draw's own order: first among the toys. */
export const DEPTH_CLEAR_ORDER = Number.MIN_SAFE_INTEGER

/** Give every Group under `root`, and `root`, the toys' order. Returns how many were changed (none on most frames). */
export function keepToyOrder(root: Object3D): number {
  let changed = 0
  root.traverse((o) => {
    if (((o as { isGroup?: boolean }).isGroup || o === root) && o.renderOrder !== TOY_GROUP_ORDER) { o.renderOrder = TOY_GROUP_ORDER; changed++ }
  })
  return changed
}

/**
 * The draw that clears the depth before the toys: one empty triangle that writes nothing, transparent (so it sorts with
 * the toys, all of which are drawn in the transparent pass), never culled. three calls onBeforeRender just before it.
 */
export function depthClearer(): Mesh {
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(9), 3))
  const m = new Mesh(g, new MeshBasicMaterial({ transparent: true, depthWrite: false, depthTest: false, colorWrite: false }))
  m.name = 'prize-toys-depth-clear'
  m.frustumCulled = false
  m.renderOrder = DEPTH_CLEAR_ORDER
  m.onBeforeRender = (gl: WebGLRenderer) => {
    // A clear obeys the depth write mask, and the draw before this one (a glow, a see-through face) often left it off:
    // three's clear does not turn it on, so the depth stayed and the blocks still hid the toys. On first, through three's
    // own state so its cache stays true; the next material sets its own.
    gl.state.buffers.depth.setMask(true)
    gl.clearDepth()
  }
  return m
}
