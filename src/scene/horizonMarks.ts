/**
 * horizonMarks.ts - markers on the ground that the horizon solid must not cut.
 *
 * EarthHorizon hides the far side of the planet with a depth-only solid sunk
 * HORIZON_SINK of the radius below the ground (lib/earthSurface.ts). A marker
 * held at a size on screen and centred on its landfall (the selected block's
 * yellow cube, the NEAREST cube, the destination's dot, the pin) is wider than
 * that sink once you zoom out: at 2^50 the sink is 0.146 cells and a 16 px
 * cube is several cells across, so half of it sat inside the solid and was cut
 * away (gate review of #1349, 2026-12-18).
 *
 * So each such marker asks, once a frame, whether its centre is on the near
 * side of the horizon (the CPU form of the same test the solid makes per
 * pixel, pastHorizon). On the near side its depth test always passes, so it is
 * drawn whole over the solid; past the horizon it keeps its depth test and the solid hides
 * it as before. Nothing is lifted off its landfall. Only while the solid is
 * drawn: inside the planet, below 2^40 or in ideaspace every marker is drawn as
 * it always was.
 */

import { useMemo } from 'react'
import { AlwaysDepth, type DepthModes, type Material, type Vector3 } from 'three'
import { GRID_RADIUS, type Position, type ViewAxes } from '../lib/space'
import { EARTH_HORIZON_MIN_SCALE, horizonClearanceXYZ, horizonOn, horizonRadii } from '../lib/earthSurface'
import { useCyberspace } from '../store/useCyberspace'
import { earthInRender } from './Earth'
import { useDrawReach } from './buildZoom'

/**
 * The dead band round the limb, in the solid's squared unit radius: about 0.05% of the radius either way, a few
 * kilometres on Earth, a few hundredths of a cell at 2^50. Inside it a marker keeps the side it had.
 */
export const HORIZON_DEAD_BAND = 1e-3

/** Where EarthHorizon draws its solid: centre and semi-axes along the render axes. */
export interface HorizonSolid {
  centre: [number, number, number]
  scale: [number, number, number]
}

/**
 * The horizon solid for this view, or null where none is drawn: below 2^40, in ideaspace, a planet smaller than a
 * cell (Earth.tsx stops drawing the globe there too), or a planet nowhere near anything drawn. Pure.
 */
export function horizonSolid(anchor: Position, scaleExp: number, plane: number, axes: ViewAxes, drawReach: number): HorizonSolid | null {
  if (scaleExp < EARTH_HORIZON_MIN_SCALE) return null
  // Ideaspace has no planet (§9.1).
  const at = earthInRender(anchor, scaleExp, plane, axes)
  if (!at) return null
  if (at.radius * 2 < 1) return null
  if (Math.hypot(...at.centre) > drawReach + at.radius) return null
  const r = horizonRadii(scaleExp)
  // The poles are on Y_cs (§9.4): whichever screen axis shows it takes the polar semi-axis.
  const scale = [axes.right, axes.up, axes.out].map((a) => (a.axis === 'y' ? r.polar : r.equatorial)) as [number, number, number]
  return { centre: at.centre, scale }
}

/**
 * The per-frame test. look() once a frame with the camera, then nearSide() for each marker centre. Allocation-free.
 */
export class HorizonTest {
  solid: HorizonSolid | null = null
  scaleExp = 0
  /** Whether the solid is drawn this frame: the camera outside the planet. */
  on = false
  private ex = 0
  private ey = 0
  private ez = 0

  look(eye: Vector3): void {
    const s = this.solid
    if (!s) { this.on = false; return }
    this.ex = (eye.x - s.centre[0]) / s.scale[0]
    this.ey = (eye.y - s.centre[1]) / s.scale[1]
    this.ez = (eye.z - s.centre[2]) / s.scale[2]
    this.on = horizonOn(this.scaleExp, this.ex * this.ex + this.ey * this.ey + this.ez * this.ez)
  }

  /**
   * Whether a point in the world is on the near side while the solid is drawn: in front of it, nothing to hide it.
   * `wasNear` is the answer the marker had last frame: within HORIZON_DEAD_BAND of the limb it keeps it, so a marker
   * on the limb does not flip every frame as the camera drifts.
   */
  nearSide(p: Vector3, wasNear = false): boolean {
    const s = this.solid
    if (!this.on || !s) return false
    const clearance = horizonClearanceXYZ(
      this.ex, this.ey, this.ez,
      (p.x - s.centre[0]) / s.scale[0], (p.y - s.centre[1]) / s.scale[1], (p.z - s.centre[2]) / s.scale[2],
    )
    return wasNear ? clearance >= 1 - HORIZON_DEAD_BAND : clearance >= 1 + HORIZON_DEAD_BAND
  }
}

/** The view's HorizonTest, its solid kept as EarthHorizon draws it. One instance for the component's life. */
export function useHorizonTest(axes: ViewAxes): HorizonTest {
  const anchor = useCyberspace((s) => s.anchor)
  const scaleExp = useCyberspace((s) => s.scaleExp)
  const plane = useCyberspace((s) => s.anchorPlane)
  const drawReach = useDrawReach((s) => Math.max(GRID_RADIUS * 8, s.reach))
  const test = useMemo(() => new HorizonTest(), [])
  const solid = useMemo(() => horizonSolid(anchor, scaleExp, plane, axes, drawReach), [anchor, scaleExp, plane, axes, drawReach])
  test.solid = solid
  test.scaleExp = scaleExp
  return test
}

/**
 * Where a marker drawn over the solid falls among the others, so they cover one another as they did when all of them
 * were depth tested. With a depth test that always passes the last drawn wins, and a mark that sat inside the selected cube (the
 * NEAREST cube, the destination's dot, the pin, all on the same landfall once zoomed out) would be drawn over it. So
 * those go first and the selected cube last; both before the labels (renderOrder 0), which are depth tested against
 * them as before.
 */
export const UNDER_SELECTED = -2
export const SELECTED = -1

/** Anything drawn: a mesh, points or lines. */
interface Drawn {
  material: Material | Material[]
  renderOrder: number
  userData: Record<string, unknown>
}

/**
 * A marker on the near side drawn whole, over the horizon solid, at `order` among the marks; one past it depth tested
 * at its own order, so the solid hides it. On the near side its depth test always passes rather than being turned off:
 * a mark that writes depth still writes it, so the dots behind the selected cube stay hidden behind it as before.
 * depthFunc and renderOrder are render state: changing them never recompiles. Allocation-free, for useFrame.
 */
export function drawOverHorizon(o: Drawn, near: boolean, order = UNDER_SELECTED): void {
  if (o.userData.horizonOrder === undefined) o.userData.horizonOrder = o.renderOrder
  o.renderOrder = near ? order : (o.userData.horizonOrder as number)
  o.userData.horizonNear = near
  if (Array.isArray(o.material)) for (const m of o.material) depthOverHorizon(m, near)
  else depthOverHorizon(o.material, near)
}

/** Whether the marker was drawn over the solid last frame (drawOverHorizon), for nearSide's dead band. */
export function wasNear(o: { userData: Record<string, unknown> }): boolean {
  return o.userData.horizonNear === true
}

function depthOverHorizon(m: Material, near: boolean): void {
  if (m.userData.horizonDepthFunc === undefined) m.userData.horizonDepthFunc = m.depthFunc
  m.depthFunc = near ? AlwaysDepth : (m.userData.horizonDepthFunc as DepthModes)
}

/**
 * The selected cube over the horizon: drawn last among the marks, so it is drawn with the transparent ones (opacity 1,
 * so it looks exactly as it did: three draws every opaque thing before any transparent one, whatever the renderOrder).
 * The shader changes only when it crosses the horizon, never per frame, and both are cached after the first time.
 */
export function selectedOverHorizon(o: Drawn & { material: Material }, near: boolean): void {
  drawOverHorizon(o, near, SELECTED)
  const m = o.material
  if (m.userData.horizonTransparent === undefined) m.userData.horizonTransparent = m.transparent
  const transparent = near || (m.userData.horizonTransparent as boolean)
  if (m.transparent !== transparent) {
    m.transparent = transparent
    m.needsUpdate = true
  }
}
