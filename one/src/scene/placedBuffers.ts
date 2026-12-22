/**
 * placedBuffers.ts: one set of geometry for every placement of one object.
 *
 * A placed object's geometry depends on the object alone. It is not cut to a
 * region and not posed, because its place is a transform on the group above it.
 * Yet each placement built all of it again, in its JS arrays and its GL buffers,
 * with normals computed each time. An object placed a thousand times held a
 * thousand copies, and landing among them built a thousand copies on the main
 * thread.
 *
 * What a scene draws is budgeted in placed objects (meshBudget.ts), and your own
 * shards and those of authors you follow have a share of 2,000 on top of the
 * strangers' 1,000. So your own scene is the one this hits hardest. A test key
 * viewing the same spot sees everything as a stranger's, under a limit of 250 per
 * shard, which is one reason it did not reproduce his memory here.
 *
 * Shared, a placement costs its own transform, materials and draw calls.
 * Nothing here is written after it is built: a placement that decodes or
 * dissolves keeps a copy of its own (ShardMesh).
 *
 * One set per object per canvas. A geometry's dispose frees its buffers in every
 * renderer at once, so shared across canvases, a canvas held its GL copy until
 * the last placement anywhere had left. A canvas now frees its own when its own
 * placements leave, which matters for the canvases that stay parked and empty:
 * the pictures' stage and a card's preview (review of #563).
 */

import type { BufferGeometry } from 'three'

/** What ShardMesh draws an object from. Read only, once built. */
export interface PlacedBuffers<S = unknown> {
  shard: S
  positions: Float32Array
  colors: Float32Array
  index: number[]
  faces: number[][]
  drawn: number[]
  plain: BufferGeometry
  indexed: BufferGeometry
  outline: BufferGeometry | null
  /** Only a lit draw has insides, so it is made the first time one asks. */
  inside: () => BufferGeometry
  /**
   * The vertex dots one per place (scene/stackedDots.ts), made the first time
   * a world placement asks, so an object placed many times sends them once;
   * null when no two corners share a place.
   */
  dots: () => BufferGeometry | null
  /** Every geometry made so far, to let go together. */
  geometries: () => BufferGeometry[]
}

interface Entry<S> {
  buffers: PlacedBuffers<S>
  holders: number
  released: boolean
}

/** By object, then by the renderer that draws it. Both weak: an object or a canvas that goes takes its entries with it. */
const entries = new WeakMap<object, WeakMap<object, Entry<unknown>>>()

function ofModel(model: object): WeakMap<object, Entry<unknown>> {
  let byRenderer = entries.get(model)
  if (!byRenderer) {
    byRenderer = new WeakMap()
    entries.set(model, byRenderer)
  }
  return byRenderer
}

/** The object's buffers for this renderer, made the first time it asks. Safe in a render: nothing is held until `holdPlaced`. */
export function placedBuffers<S>(model: object, renderer: object, make: () => PlacedBuffers<S>): PlacedBuffers<S> {
  const byRenderer = ofModel(model)
  let e = byRenderer.get(renderer) as Entry<S> | undefined
  if (!e) {
    e = { buffers: make(), holders: 0, released: false }
    byRenderer.set(renderer, e as Entry<unknown>)
  }
  return e.buffers
}

/**
 * One placement is drawing the object; the return says it has stopped. When the
 * last one stops and none has come by the next task, the GPU buffers and the
 * arrays go. Not at once: a commit that replaces one placement with another runs
 * every cleanup before every new effect.
 */
export function holdPlaced(model: object, renderer: object, buffers: PlacedBuffers<unknown>): () => void {
  const byRenderer = ofModel(model)
  let e = byRenderer.get(renderer)
  // Let go between its render and this effect: the same buffers come back, or they would be drawn unowned.
  if (!e || e.buffers !== buffers) {
    e = { buffers, holders: 0, released: false }
    byRenderer.set(renderer, e)
  }
  const entry = e
  entry.holders++
  return () => {
    entry.holders--
    setTimeout(() => {
      if (entry.holders > 0 || entry.released) return
      entry.released = true
      if (byRenderer.get(renderer) === entry) byRenderer.delete(renderer)
      for (const g of entry.buffers.geometries()) g.dispose()
    }, 0)
  }
}
