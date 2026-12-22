/**
 * drawKinds.ts - what one frame of the scene draws, by kind (?diag=1,
 * lib/diag.ts; scripts/draw-count-probe.mjs does the same in a local scene).
 *
 * The owner's diag of 2026-12-06 at block 101, with about 20 surveyed chunks
 * and no shards in sight, said about 430 draws a frame, 2,300 objects, 650
 * meshes, 340 visible, and nothing about whose they were; the same walk in a
 * local scene draws 37. So the capture now counts one scene render now and
 * then: each draw three.js makes (WebGLRenderer.renderBufferDirect, one per
 * object and material group) by a label made of the object's nearest named
 * ancestor, its own kind and its material's kind, and the scene's child it
 * hangs under. Read only: nothing in the scene is changed, and the renderer
 * is handed back as it was after one render.
 */

/** The labels kept per sample: the most drawn first. */
export const DRAW_KINDS_KEPT = 24

export const DRAW_KIND_COLUMNS = ['label', 'draws'] as const

interface Obj3 {
  name?: string
  type?: string
  parent?: Obj3 | null
  userData?: Record<string, unknown>
}

interface Renderable { type?: string; name?: string }

export interface RendererLike {
  render?: (scene: unknown, camera: unknown) => void
  renderBufferDirect?: (camera: unknown, scene: unknown, geometry: Renderable | null, material: Renderable | Renderable[] | null, object: Obj3, group: unknown) => void
}

/** The label a draw is counted under: nearest named ancestor (or the kind and index of the scene's child it hangs under), the object's kind, its geometry's, and its material's kind and name. */
export function drawLabel(object: Obj3, geometry: Renderable | null | undefined, material: Renderable | null | undefined, scene: unknown): string {
  let named = ''
  let top: Obj3 | null = object
  for (let p: Obj3 | null | undefined = object; p; p = p.parent) {
    if (!named && p.name) named = p.name
    if ((p.parent as unknown) === scene) top = p
  }
  // A chunk's name carries its key; one label for all of them.
  const children = (scene as { children?: unknown[] } | null)?.children
  const where = named ? named.replace(/^(terrain-chunk)-.*/, '$1') : `${top?.type ?? '?'}#${children ? children.indexOf(top) : -1}`
  return `${where}|${object.type ?? '?'}|${geometry?.type ?? '?'}|${material?.type ?? '?'}${material?.name ? ':' + material.name : ''}`
}

/**
 * Count the draws of the next render of `scene` on `renderer`, then call
 * `done` with them, most first. Returns a stop, which hands the renderer
 * back unchanged if no render came.
 */
export function countNextRender(renderer: RendererLike, scene: unknown, done: (kinds: Array<[string, number]>) => void): () => void {
  const realRender = renderer.render
  const realDirect = renderer.renderBufferDirect
  if (typeof realRender !== 'function' || typeof realDirect !== 'function') return () => {}
  const counts = new Map<string, number>()
  let inside = false
  let restored = false
  const restore = (): void => {
    if (restored) return
    restored = true
    // Handed back only if nothing else wrapped them since.
    if (renderer.render === wrappedRender) renderer.render = realRender
    if (renderer.renderBufferDirect === wrappedDirect) renderer.renderBufferDirect = realDirect
  }
  const wrappedDirect: NonNullable<RendererLike['renderBufferDirect']> = function (this: unknown, camera, sc, geometry, material, object, group) {
    if (inside) {
      const m = Array.isArray(material) ? material[0] : material
      const label = drawLabel(object, geometry, m, scene)
      counts.set(label, (counts.get(label) ?? 0) + 1)
    }
    return realDirect.call(renderer, camera, sc, geometry, material, object, group)
  }
  const wrappedRender: NonNullable<RendererLike['render']> = function (this: unknown, sc, camera) {
    if (sc !== scene) return realRender.call(renderer, sc, camera)
    inside = true
    try { return realRender.call(renderer, sc, camera) } finally {
      inside = false
      restore()
      done([...counts.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, DRAW_KINDS_KEPT))
    }
  }
  renderer.render = wrappedRender
  renderer.renderBufferDirect = wrappedDirect
  return restore
}
