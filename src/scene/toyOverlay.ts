/**
 * toyOverlay.ts - the prize toys drawn in front of blocks (owner, 2026-12-17, two Missiles bubbles behind compiled
 * blocks: "item bubbles behind blocks - please fix. they need to be in front").
 *
 * Every material a toy draws with (its glow, its model, its name: scene/PrizeToys.tsx) puts its depth into a
 * sliver at the very front of the depth range (TOY_DEPTH_SLIVER), in order: a toy passes the depth test against every
 * block and shard, wherever it stands, and the toys still hide one another, and a toy's faces one another, by depth.
 * Nothing else changes:
 *
 * - The depth buffer is never cleared, and the toys keep their render orders. What draws after them with a depth test
 *   (a flare, a smash's dust, a room's walls) still hides behind blocks, and behind a toy where it overlaps one; what is
 *   always on top (your avatar at 9.5, the cursor's outline and ghost at 10: Avatar.tsx, Cursor.tsx) draws over them.
 * - The blending and the stencil are the toys' own, so the bloom sees a toy over rock as one standing in front of rock.
 *
 * A material is changed once (keepToyDepth): when a toy mounts or changes, then looked for about once a second for
 * the toy's life (a model's parts, or a material made later), a changed one skipped.
 */

import type { Material, Object3D, WebGLProgramParametersWithUniforms, WebGLRenderer } from 'three'

/**
 * The share of the depth range (NDC -1 to 1) the toys are drawn into, at its very front. Wide enough to keep a toy's
 * faces apart at 20 to 40 gibsons (review of #1327: a 1% sliver left a far spinning pod a handful of depth steps deep,
 * and its faces fought); narrow enough that only a surface nearer than CAMERA_NEAR / (1 - TOY_DEPTH_SLIVER), about
 * 0.07 render cells, could stand in front of a toy, and the eye is never that near a block.
 */
export const TOY_DEPTH_SLIVER = 0.3

/** The line that moves a vertex's depth into the sliver: NDC z from [-1, 1] to [-1, -1 + 2 * TOY_DEPTH_SLIVER], in order. */
export const TOY_DEPTH_GLSL = `gl_Position.z = (gl_Position.z + gl_Position.w) * ${TOY_DEPTH_SLIVER.toFixed(4)} - gl_Position.w; // prize toy: in front`

const LOG_DEPTH = '#include <logdepthbuf_vertex>'

/** A vertex shader with its depth moved into the sliver: just after gl_Position is set (before the log depth step), else at the end of main. */
export function toyDepthShader(vertex: string): string {
  if (vertex.includes(TOY_DEPTH_GLSL)) return vertex
  if (vertex.includes(LOG_DEPTH)) return vertex.replace(LOG_DEPTH, `${TOY_DEPTH_GLSL}\n\t${LOG_DEPTH}`)
  const end = vertex.lastIndexOf('}')
  return end < 0 ? vertex : `${vertex.slice(0, end)}\t${TOY_DEPTH_GLSL}\n${vertex.slice(end)}`
}

/** Materials already in front. Not a flag in userData: troika's derived materials share theirs with what they derive from. */
const patched = new WeakSet<Material>()

/** Move one material's depth into the sliver, keeping whatever it did before compiling (troika's text, for one). */
export function toyDepthMaterial(m: Material): boolean {
  // Already in front; or one that draws no colour (ShardMesh's shared, hidden hit target), never changed for everyone.
  if (patched.has(m) || m.colorWrite === false) return false
  patched.add(m)
  const key = m.customProgramCacheKey
  if ((m as { isDerivedMaterial?: boolean }).isDerivedMaterial) {
    // troika's (the toy's name, WorldLabel's text): its onBeforeCompile always reads as its own, and one set is kept
    // and called after it, on the shaders it made. Wrapping what it reads would call it again from inside itself,
    // without end (the page ran out of memory and died).
    m.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms) => { shader.vertexShader = toyDepthShader(shader.vertexShader) }
  } else {
    const before = m.onBeforeCompile
    m.onBeforeCompile = function (this: Material, shader: WebGLProgramParametersWithUniforms, renderer: WebGLRenderer) {
      before.call(this, shader, renderer)
      shader.vertexShader = toyDepthShader(shader.vertexShader)
    }
  }
  m.customProgramCacheKey = function (this: Material) { return `${key.call(this)}|toy-depth` }
  m.needsUpdate = true
  return true
}

/** Every material under `root` drawn in front (toyDepthMaterial). Returns how many were changed: none once all are. */
export function keepToyDepth(root: Object3D): number {
  let changed = 0
  root.traverse((o) => {
    const m = (o as { material?: Material | Material[] }).material
    if (!m) return
    for (const one of Array.isArray(m) ? m : [m]) if (toyDepthMaterial(one)) changed++
  })
  return changed
}
