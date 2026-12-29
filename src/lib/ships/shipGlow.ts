/**
 * shipGlow.ts - a ship's lights glowing onto the blocks round it (owner, 2026-12-29, round 10: "the lights on the
 * brawler should cast a light onto the surrounding blocks so that it illuminates the darkness around it").
 *
 * A kind's glow lights are its look's (lib/ships/outside.ts ShipOutsideLook glowLights): each a place on the hull, a
 * colour, a strength and a reach. The blocks' shader (terrain/terrainMaterial.ts) reads at most SHIP_GLOWS of them from
 * one small fixed array of uniforms, shared by every chunk: no three.js lights, no shadows, no light per block, and
 * nothing made per frame. Off (none written), the shader skips them in one test.
 *
 * Two places write them, each frame they draw the ship: the seat (scene/ships/ShipGlow.tsx, the ship you sit in, seen
 * from inside or out) and a ship left standing on its WORK PAD (scene/ships/ParkedShip.tsx). Each clears its own when it
 * stops drawing one (stowed, out of the seat, not shown).
 */

import { Vector3, Vector4, type Matrix4 } from 'three'

/** The most glow lights the blocks read at once. */
export const SHIP_GLOWS = 6

/**
 * The most the glows together add to a block (or a drop), as a share of its own colour, on its brightest channel; the
 * hue is kept. Up close, in a tunnel, every light reaches the wall at once: without this they sum to a white wash.
 */
export const SHIP_GLOW_MOST = 0.7

/**
 * One light glowing onto the blocks: `at` its place from the pilot's eye in the ship's own axes at scale 1 (the nose
 * toward -Z, up +Y, right +X, as outside.ts builds it); `color` linear 0 to 1; `strength` how bright at its heart;
 * `radius` how far it reaches, gibsons (nothing past it).
 */
export interface GlowLight {
  at: readonly [number, number, number]
  color: readonly [number, number, number]
  strength: number
  radius: number
}

/**
 * The blocks' uniforms: each light's place in the scene and its reach (xyz, w, render units), its colour times its
 * strength (rgb), and how many are on. One object for every chunk's material (terrainMaterial.ts).
 */
export const shipGlowUniforms = {
  shipGlowPos: { value: Array.from({ length: SHIP_GLOWS }, () => new Vector4()) },
  shipGlowCol: { value: Array.from({ length: SHIP_GLOWS }, () => new Vector4()) },
  shipGlowN: { value: 0 },
}

/** Who writes them. */
export type GlowSource = 'seat' | 'parked'

interface Written { n: number; pos: Vector4[]; col: Vector4[] }
const made = (): Written => ({ n: 0, pos: Array.from({ length: SHIP_GLOWS }, () => new Vector4()), col: Array.from({ length: SHIP_GLOWS }, () => new Vector4()) })
const written: Record<GlowSource, Written> = { seat: made(), parked: made() }
const ORDER: readonly GlowSource[] = ['seat', 'parked']
/** Whether the glow is on at all (on unless switched off: a probe's comparison, scripts/brawler-r10-shots.mjs). */
let glowOn = true

/** Both writers' lights into the uniforms, the seat's first, at most SHIP_GLOWS. */
function pack(): void {
  const u = shipGlowUniforms
  let n = 0
  for (const s of ORDER) {
    const w = written[s]
    for (let i = 0; i < w.n && n < SHIP_GLOWS; i++, n++) { u.shipGlowPos.value[n].copy(w.pos[i]); u.shipGlowCol.value[n].copy(w.col[i]) }
  }
  u.shipGlowN.value = glowOn ? n : 0
}

/** Switch the glow off or on again (every ship's): for a comparison, before and after. */
export function setShipGlowOn(on: boolean): void { glowOn = on; pack() }

const p = new Vector3()

/**
 * The lights `lights` of a ship drawn through `m` (the matrix that takes its own axes at scale 1, about the pilot's eye,
 * to the scene: its drawn group's world matrix), drawn at `scale` (its look's: ship units to gibsons), from `source`.
 */
export function writeShipGlow(source: GlowSource, lights: readonly GlowLight[], m: Matrix4, scale: number): void {
  const w = written[source]
  // Render units a gibson: the matrix's own size over the ship's.
  const unit = scale > 0 ? m.getMaxScaleOnAxis() / scale : 0
  let n = 0
  for (const l of lights) {
    if (n >= SHIP_GLOWS) break
    p.set(l.at[0], l.at[1], l.at[2]).applyMatrix4(m)
    w.pos[n].set(p.x, p.y, p.z, l.radius * unit)
    w.col[n].set(l.color[0] * l.strength, l.color[1] * l.strength, l.color[2] * l.strength, 0)
    n++
  }
  w.n = unit > 0 && Number.isFinite(unit) ? n : 0
  pack()
}

/** `source` draws no ship now: its lights go out. */
export function clearShipGlow(source: GlowSource): void {
  if (written[source].n === 0) return
  written[source].n = 0
  pack()
}

/** For tests. */
export function resetShipGlowForTest(): void { written.seat.n = 0; written.parked.n = 0; glowOn = true; pack() }
