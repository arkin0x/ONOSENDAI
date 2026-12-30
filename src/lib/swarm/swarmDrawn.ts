/**
 * swarmDrawn.ts - where the swarm's paths were last drawn (scene/SwarmFx.tsx writes it every frame the field is up): the
 * field's matrix (a path's cells into the scene, the very one the missiles are drawn through), when (performance.now,
 * ms), and whether the field is drawn mirrored (hand -1: its cells turn left-handed in the scene, so the launch frame's
 * R, lib/swarm/swarmFlight.ts frameOf, points to the screen's left). A ship's launcher drawn somewhere (its cockpit
 * round the eye, its hull outside) is carried into the paths through it, so a missile starts where its tube is drawn
 * (lib/ships/brawler/launch.ts brawlerLaunch); the sounds pan by the screen's own right (store/useSwarm.ts).
 */
import { Matrix4 } from 'three'

export const swarmDrawn: { field: Matrix4; at: number; prevAt: number; live: boolean; hand: 1 | -1 } = { field: new Matrix4(), at: -Infinity, prevAt: -Infinity, live: false, hand: 1 }

/** The field drawn at `at`, the frame before at `prevAt`: kept (SwarmFx.tsx, each frame it is up). */
export function swarmFrame(at: number): void {
  swarmDrawn.live = true
  if (at === swarmDrawn.at) return
  swarmDrawn.prevAt = swarmDrawn.at
  swarmDrawn.at = at
}

/** The field no longer drawn (SwarmFx.tsx unmounted, or no TERRAIN under it): the callers use their own sums. */
export function swarmGone(): void {
  swarmDrawn.live = false
}

/**
 * Whether the field's last frame can be used: it is up and has been drawn. Counted in frames, never in ms, so a slow
 * frame (a busy phone, a software renderer: seconds a frame) never counts as none.
 */
export const fieldFresh = (): boolean => swarmDrawn.live && Number.isFinite(swarmDrawn.at)

/**
 * Whether something drawn at `at` (performance.now, ms: a cockpit) was drawn in the field's last frame or the one
 * before: drawn now, not left from a view since put away.
 */
export const drawnFresh = (at: number): boolean => Number.isFinite(at) && fieldFresh() && at >= Math.min(swarmDrawn.prevAt, swarmDrawn.at) - 1
