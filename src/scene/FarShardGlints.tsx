/**
 * FarShardGlints.tsx: one glint for each world shard too small to draw at
 * this zoom (owner, 2026-12-15: "one glint per shard since their geometry
 * won't be drawn (too small to see)").
 *
 * Zoomed far enough out, WorldShards stops drawing a shard at all
 * (culledForSize: its far cull, TapTarget farCullDoublings, about 22 doublings
 * past its unit), where until then the size cull drew it as a dot
 * (scene/farCull.ts, FarShardDots.tsx). Past that line it is drawn here, as
 * the same dot at its smallest: the far dots' disc (dotMaterial), its mean
 * vertex colour, DOT_STEPS_MIN steps wide (2 CSS px), the same glow, fog and
 * headlamp. So crossing the line changes nothing on screen, and the glint
 * keeps that width at any distance.
 *
 * Every glint is one point in one points draw. The list is written into the
 * buffers only when it changes (WorldShards works it out when the anchor, the
 * zoom, the view or the world changes); a frame does nothing here but size
 * the disc to the canvas. The buffers grow by doubling and are never made
 * smaller, so shards coming and going reuse them.
 */

import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { Vector2, type Points, type WebGLRenderer } from 'three'
import { sizeDisc } from './pointDisc'
import { DOTS_ORDER } from './shardFaces'
import { DOT_STEPS_MIN } from './farCull'
import { dotBuffers, dotMaterial, type DotBuffers } from './FarShardDots'

/** One shard drawn as a glint: where it stands in the render frame, and its colour (farCull shardColour), 0..1. */
export interface GlintShard {
  key: string
  centre: readonly [number, number, number]
  color: readonly [number, number, number]
}

/** The first number of glints the buffers hold. */
export const FIRST_GLINTS = 64

/**
 * `glints` written into `buf`: places, colours and widths, each attribute sent
 * again, and the draw range set to their count. Returns the buffers to draw:
 * `buf` itself while the glints fit, new ones of twice the room or more (the
 * old geometry disposed) when they outgrow it.
 */
export function writeGlints(glints: readonly GlintShard[], buf: DotBuffers): DotBuffers {
  const n = glints.length
  if (n > buf.capacity) {
    let capacity = buf.capacity
    while (capacity < n) capacity *= 2
    buf.geometry.dispose()
    buf = dotBuffers(capacity)
  }
  const pos = buf.positions
  const col = buf.colors
  const sizes = buf.sizes
  for (let i = 0; i < n; i++) {
    const g = glints[i]!
    const j = i * 3
    pos[j] = g.centre[0]; pos[j + 1] = g.centre[1]; pos[j + 2] = g.centre[2]
    col[j] = g.color[0]; col[j + 1] = g.color[1]; col[j + 2] = g.color[2]
    sizes[i] = DOT_STEPS_MIN
  }
  const geo = buf.geometry
  geo.getAttribute('position').needsUpdate = true
  geo.getAttribute('aColor').needsUpdate = true
  geo.getAttribute('aSteps').needsUpdate = true
  geo.setDrawRange(0, n)
  return buf
}

/** A glint takes no taps: the shard it stands for is too small to aim at (TapTarget MIN_VISIBLE_PX). */
function noRaycast(): void {}

/** The canvas's CSS size, read into one vector. */
const canvasSize = new Vector2()

export function FarShardGlints({ glints }: { glints: readonly GlintShard[] }): JSX.Element {
  const points = useRef<Points>(null)
  const buf = useRef<DotBuffers | null>(null)
  buf.current ??= dotBuffers(FIRST_GLINTS)
  const material = useMemo(dotMaterial, [])
  const fit = useMemo(() => (renderer: WebGLRenderer) => { sizeDisc(material, renderer.getPixelRatio(), renderer.getSize(canvasSize).y) }, [material])

  useLayoutEffect(() => {
    const now = writeGlints(glints, buf.current!)
    buf.current = now
    const p = points.current
    if (!p) return
    if (p.geometry !== now.geometry) p.geometry = now.geometry
    p.visible = glints.length > 0
  }, [glints])

  useEffect(() => () => { buf.current?.geometry.dispose() }, [])
  useEffect(() => () => material.dispose(), [material])

  return <points ref={points} name="far-shard-glints" geometry={buf.current.geometry} material={material} visible={false} frustumCulled={false} renderOrder={DOTS_ORDER} raycast={noRaycast} onBeforeRender={fit} />
}
