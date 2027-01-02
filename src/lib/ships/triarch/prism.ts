/**
 * prism.ts - TRIARCH's dual PRISM laser as plain numbers (owner's ruling, onosendai/ships/SHIP-CAPABILITIES.md ship 5;
 * the design's own table: cruiser-design-2027-01-02/round-3/gen/prism.mjs). The firing is store/seatPrism.ts; what it
 * shows is scene/PrismFx.tsx and the seat's reticle (hud.ts).
 *
 * Two emitters on the bow flanks, five rays each. A tap: two wide fans, each ray its own spectral colour, violet
 * inboard to red outboard, mirrored; each ray weak. Held: over PRISM_FOCUS_S the fans close on one point PRISM_FOCUS_G
 * ahead (or on what is aimed at), the colours blend to white and each ray's damage rises. Let go: back to the wide fan.
 *
 * | Held, s | Fan a side, degrees | Toe out, degrees | White | Damage a ray |
 * |---|---|---|---|---|
 * | 0 | 36 | 6 | 0 | 1.0 |
 * | 1 | 22 | 3.5 | 0.35 | 1.4 |
 * | 2 | 9 | 1.2 | 0.72 | 2.0 |
 * | 3 | 0 | 0 | 1 | 3.0 |
 *
 * Between the table's rows every number runs straight from one to the next. At full focus the ten rays are one: 30 into
 * one block a pulse. A ray's damage counts toward a block as a chain gun round does (lib/ships/gatling.ts roundsFor,
 * HitTally): the same blocks come loose, by the same rule, none destroyed.
 */

/** How long the hold takes to focus, s. */
export const PRISM_FOCUS_S = 3
/** Where the rays meet at full focus with nothing aimed at, gibsons ahead of the eye. */
export const PRISM_FOCUS_G = 38
/** How far a ray reaches, gibsons: the chain gun's range. */
export const PRISM_RANGE = 64
/** Rays an emitter, and in all. */
export const PRISM_FAN = 5
export const PRISM_RAYS = PRISM_FAN * 2
/** Pulses a second while held: each pulse every ray strikes once. A tap is one pulse. */
export const PRISM_RATE = 4
/** How long a pulse's light stays once let go, ms. */
export const PRISM_AFTER_MS = 420
/** The nearest the rays may be asked to meet, gibsons: nearer than the bow they would cross inside the hull. */
export const PRISM_NEAREST_G = 10

/** The spectrum, inboard to outboard: violet, blue, green, yellow, red (sRGB, 0 to 1). */
export const PRISM_SPECTRUM: ReadonlyArray<readonly [number, number, number]> = [
  [0x8a / 255, 0x4d / 255, 0xff / 255],
  [0x2f / 255, 0x7b / 255, 0xff / 255],
  [0x2d / 255, 0xff / 255, 0x7a / 255],
  [0xff / 255, 0xd2 / 255, 0x1f / 255],
  [0xff / 255, 0x2b / 255, 0x2b / 255],
]
export const PRISM_SPECTRUM_HEX: readonly string[] = ['#8a4dff', '#2f7bff', '#2dff7a', '#ffd21f', '#ff2b2b']

/** The design's table, a row a second held: the fan's whole angle a side and its toe out (degrees), how white, a ray's damage; and the reticle's ring radius and its ticks' spread (px in the design's 300 wide box). */
export const PRISM_STEPS: ReadonlyArray<{ t: number; fan: number; toe: number; white: number; dmg: number; ring: number; spread: number }> = [
  { t: 0, fan: 36, toe: 6, white: 0, dmg: 1.0, ring: 58, spread: 120 },
  { t: 1, fan: 22, toe: 3.5, white: 0.35, dmg: 1.4, ring: 42, spread: 74 },
  { t: 2, fan: 9, toe: 1.2, white: 0.72, dmg: 2.0, ring: 24, spread: 32 },
  { t: 3, fan: 0, toe: 0, white: 1, dmg: 3.0, ring: 9, spread: 0 },
]

export interface PrismAt { t: number; fan: number; toe: number; white: number; dmg: number; ring: number; spread: number; focused: boolean }

/** The laser `held` seconds into a hold (0 a tap, PRISM_FOCUS_S and past it full focus). Written into `out` if given. */
export function prismAt(held: number, out: PrismAt = { t: 0, fan: 0, toe: 0, white: 0, dmg: 0, ring: 0, spread: 0, focused: false }): PrismAt {
  const t = Number.isFinite(held) ? Math.min(PRISM_FOCUS_S, Math.max(0, held)) : 0
  const i = Math.min(PRISM_STEPS.length - 2, Math.floor(t)), a = PRISM_STEPS[i], b = PRISM_STEPS[i + 1], k = t - a.t
  out.t = t
  out.fan = a.fan + (b.fan - a.fan) * k
  out.toe = a.toe + (b.toe - a.toe) * k
  out.white = a.white + (b.white - a.white) * k
  out.dmg = a.dmg + (b.dmg - a.dmg) * k
  out.ring = a.ring + (b.ring - a.ring) * k
  out.spread = a.spread + (b.spread - a.spread) * k
  out.focused = t >= PRISM_FOCUS_S
  return out
}

/** Which colour of the spectrum ray `i` (-2 to 2 across the fan) of the emitter on side `side` (1 starboard, -1 port) is: violet inboard, red outboard. */
export const prismColourIndex = (side: 1 | -1, i: number): number => side * i + 2

/**
 * A ray's turn off the line to the meeting point, degrees, toward starboard: the emitter's toe out and the ray's place
 * in the fan. Ray `i` is -2 to 2, port to starboard.
 */
export const prismYaw = (side: 1 | -1, i: number, at: Pick<PrismAt, 'fan' | 'toe'>): number => side * at.toe + i * (at.fan / 4)

/** A ray's colour at `white` (0 its own, 1 white), written into `out` (sRGB, 0 to 1). */
export function prismColour(side: 1 | -1, i: number, white: number, out: number[] = [0, 0, 0]): number[] {
  const c = PRISM_SPECTRUM[prismColourIndex(side, i)], w = Math.min(1, Math.max(0, white))
  out[0] = c[0] + (1 - c[0]) * w; out[1] = c[1] + (1 - c[1]) * w; out[2] = c[2] + (1 - c[2]) * w
  return out
}

/** All ten rays' damage into one block a pulse at `held` seconds: 10 wide open (were they all on it), 30 at full focus. */
export const prismPulse = (held: number): number => prismAt(held).dmg * PRISM_RAYS

/**
 * One ray's direction: from the emitter at `from` toward the meeting point `meet`, turned by `yawDeg` toward starboard
 * about `up` (unit). Written into `out`, unit.
 */
export function prismDir(from: readonly number[], meet: readonly number[], yawDeg: number, up: readonly number[], out: number[]): number[] {
  let dx = meet[0] - from[0], dy = meet[1] - from[1], dz = meet[2] - from[2]
  const l = Math.hypot(dx, dy, dz) || 1
  dx /= l; dy /= l; dz /= l
  // Turned about the up: the part of it along the up kept, the rest swung toward starboard.
  const a = (yawDeg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a)
  const along = dx * up[0] + dy * up[1] + dz * up[2]
  const fx = dx - along * up[0], fy = dy - along * up[1], fz = dz - along * up[2]
  // The flat part's own starboard: up x flat is port (for a flat part ahead), so flat x up.
  const sx = fy * up[2] - fz * up[1], sy = fz * up[0] - fx * up[2], sz = fx * up[1] - fy * up[0]
  out[0] = fx * c + sx * s + along * up[0]
  out[1] = fy * c + sy * s + along * up[1]
  out[2] = fz * c + sz * s + along * up[2]
  const n = Math.hypot(out[0], out[1], out[2]) || 1
  out[0] /= n; out[1] /= n; out[2] /= n
  return out
}

/** One ray as it is seen: from its emitter to where it ended (the TERRAIN field's frame, cells), its colour, and whether it struck. */
export interface PrismRay { from: [number, number, number]; to: [number, number, number]; colour: [number, number, number]; hit: boolean }

/**
 * What the laser shows, written by store/seatPrism.ts and read by the scene (scene/PrismFx.tsx), the seat's reticle
 * (hud.ts) and the ship's own lights: whether it is held and since when (ms), how far into the focus it is (s), its
 * rays, when it last pulsed and last struck (ms), and a person a ray crossed (their place in the field, when).
 */
export const prismFx = {
  held: false,
  since: -Infinity,
  t: 0,
  rays: Array.from({ length: PRISM_RAYS }, (): PrismRay => ({ from: [0, 0, 0], to: [0, 0, 0], colour: [1, 1, 1], hit: false })),
  pulsedAt: -Infinity,
  letGoAt: -Infinity,
  hitAt: -Infinity,
  struck: { at: [0, 0, 0] as [number, number, number], when: -Infinity, who: '' },
}

/** How bright the laser is at `now` (ms), 0 to 1: whole while held, fading over PRISM_AFTER_MS once let go. */
export function prismGlow(now: number): number {
  if (prismFx.held) return 1
  const a = now - Math.max(prismFx.letGoAt, prismFx.pulsedAt)
  return Number.isFinite(a) && a >= 0 && a < PRISM_AFTER_MS ? 1 - a / PRISM_AFTER_MS : 0
}

/** For tests. */
export function resetPrismFxForTest(): void {
  Object.assign(prismFx, { held: false, since: -Infinity, t: 0, pulsedAt: -Infinity, letGoAt: -Infinity, hitAt: -Infinity })
  prismFx.struck.when = -Infinity; prismFx.struck.who = ''
  for (const r of prismFx.rays) r.hit = false
}
