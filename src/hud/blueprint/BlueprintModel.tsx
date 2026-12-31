/**
 * BlueprintModel.tsx - a blueprint's model as a finder sees it: the shape as
 * smoke, the revealed blocks in their real tiles, drawn isometric in world
 * axes (lib/blueprint/draw.ts drawIso). Sized for an 80px chamfered tile
 * (wrap it in ui/Chamfer) or a larger preview.
 *
 * The smoke drifts slowly, only while the model is on screen, only while
 * something is hidden, and never under reduced motion, nor when `still` (a
 * hotbar slot's picture: drawn once, and again only as tile pictures arrive,
 * never every frame). With `onCellTap`, a tap names the front-most block
 * under the finger (draw.ts isoHit), so the maker's preview can flip that
 * block between shown and hidden.
 */

import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { useReducedMotion } from '../../hooks/useReducedMotion'
import { ANY_CYCLE_MS, CYCLING_TILES, TILE_IMAGES, WELL_CORE_TILES, blockCount, drawIso, hiddenCount, isoHit } from '../../lib/blueprint/draw'
import { isFlareGuideView } from '../../lib/flare/flareRecipe'
import { isWellGuideView } from '../../lib/gravityWell/wellItem'
import type { FinderView } from '../../lib/blueprint/format'

interface Props {
  view: FinderView
  /** Its width and height, in CSS pixels. */
  size: number
  /** A tap on a block: its scan index (format.ts cellIndex). */
  onCellTap?: (index: number) => void
  className?: string
  /** Its accessible name; by default how many blocks it shows. */
  label?: string
  /** Drawn once, the smoke at rest: no drift and nothing watching whether it is on screen (a hotbar slot). */
  still?: boolean
}

/** The smoke's frame interval while it drifts: slow motion needs no more than 30 a second. */
const SMOKE_FRAME_MS = 33

export function BlueprintModel({ view, size, onCellTap, className, label, still = false }: Props): JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null)
  // A still picture paints as under reduced motion: once, the smoke at rest.
  const reduced = useReducedMotion() || still
  const [onScreen, setOnScreen] = useState(true)
  const hidden = useMemo(() => hiddenCount(view), [view])
  const total = useMemo(() => blockCount(view), [view])
  const dpr = typeof window === 'undefined' ? 1 : Math.min(2, window.devicePixelRatio || 1)
  // The beacon flare's guide: its centre cycles through the blocks (lib/blueprint/draw.ts CYCLING_TILES). The Gravity
  // Well's: its middle through the six Well Cores (WELL_CORE_TILES).
  const guide = useMemo(() => (isFlareGuideView(view) ? CYCLING_TILES : isWellGuideView(view) ? WELL_CORE_TILES : null), [view])

  const paint = (phase: number): void => {
    const cv = ref.current
    // Drawn by the processor (willReadFrequently): drawn by the graphics card, each frame waited for all the card had
    // still to do, and the NEW BLUEPRINT notice coming up held a slow page for seconds.
    const ctx = cv?.getContext('2d', { willReadFrequently: true })
    if (!cv || !ctx) return
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, size, size)
    drawIso(ctx, view, { x: 0, y: 0, size, smokePhase: phase, ...(guide ? { tiles: guide } : {}) })
  }
  const paintRef = useRef(paint)
  paintRef.current = paint

  // Drawn once now, and again as each tile picture arrives.
  useEffect(() => {
    paintRef.current(reduced ? 0 : performance.now() / 1000)
    return TILE_IMAGES.onLoad(() => paintRef.current(reduced ? 0 : performance.now() / 1000))
  }, [view, size, dpr, reduced])

  useEffect(() => {
    const cv = ref.current
    if (still || !cv || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver((es) => setOnScreen(es.some((e) => e.isIntersecting)))
    io.observe(cv)
    return () => io.disconnect()
  }, [still])

  useEffect(() => {
    if (reduced || !onScreen || hidden === 0 || typeof requestAnimationFrame === 'undefined') return
    let raf = 0
    let last = 0
    const tick = (now: number): void => {
      if (now - last >= SMOKE_FRAME_MS) { last = now; paintRef.current(now / 1000) }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [reduced, onScreen, hidden])

  // The beacon flare's guide only: its centre, the cell that takes any block (lib/flare/flareRecipe.ts), cycles through
  // the blocks while on screen (lib/blueprint/draw.ts CYCLING_TILES); still under reduced motion, hatched.
  useEffect(() => {
    if (reduced || !onScreen || !guide) return
    const t = setInterval(() => paintRef.current(performance.now() / 1000), ANY_CYCLE_MS)
    return () => clearInterval(t)
  }, [reduced, onScreen, guide])

  const tap = (e: MouseEvent<HTMLCanvasElement>): void => {
    if (!onCellTap) return
    const r = e.currentTarget.getBoundingClientRect()
    if (!r.width || !r.height) return
    const hit = isoHit(view, { x: 0, y: 0, size }, ((e.clientX - r.left) * size) / r.width, ((e.clientY - r.top) * size) / r.height)
    if (hit !== null) onCellTap(hit)
  }

  const shown = total - hidden
  return (
    <canvas
      ref={ref}
      className={`bp-model${onCellTap ? ' bp-model--tap' : ''}${className ? ` ${className}` : ''}`}
      width={Math.round(size * dpr)}
      height={Math.round(size * dpr)}
      style={{ width: size, height: size }}
      role="img"
      aria-label={label ?? `Blueprint model: ${shown} of ${total} blocks shown`}
      title={onCellTap ? 'Tap a block to flip it' : undefined}
      onClick={onCellTap ? tap : undefined}
    />
  )
}
