/**
 * dartShape.ts - the swarm's missile, one shape for everywhere it is drawn: the darts in flight (scene/SwarmFx.tsx,
 * which lights it in its own shader) and the Missile blueprint card's pictures (lib/swarm/missileModel.ts; owner,
 * 2026-12-17: "i'd like the missile's model to be shown as the prize (but x50)"). Its colours are the darts' own.
 */

/** The bright white body (owner, 2026-12-17: the grey body blended in). */
export const DART_BODY = '#f4f6fa'
/** The four red fins. */
export const DART_FIN = '#d4202c'
/** The Prismite nose. */
export const DART_TIP = '#a24bff'
/** How far the dart's Prismite nose reaches ahead of its middle, cells (dartTriangles NOSE). */
export const DART_NOSE = 0.48
/** The Prismite nose's base: how far ahead of the middle it starts, and its radius (to a corner, six corners), cells. */
export const DART_NOSE_BASE = 0.22
export const DART_NOSE_R = 0.075
/**
 * The Prismite nose's light, one for every missile drawn (the darts in flight, scene/SwarmFx.tsx, and the missiles in
 * the Brawler's tubes, lib/ships/brawler/tubeMissiles.ts; owner, 2026-12-28: "the pointy missiles in the tubes need to
 * be the same purple prismite color that the tips of the actual missiles are"): DART_TIP in linear light, lit by
 * itself, brighter at the rim (`rim` 0 face on to 1 edge on), so the bloom takes it.
 */
export const PRISMITE_TIP_GLSL = /* glsl */ `
vec3 prismiteTip(vec3 tip, float rim) { return tip * (1.6 + 0.8 * clamp(rim, 0.0, 1.0)); }
`

/**
 * The dart, +z forward, about 0.9 cells long: a four-sided Prismite nose, a six-sided Basaltine body, four fins and a
 * nozzle. Flat-shaded, non-indexed triangles: `pos` and `nor` three numbers a corner, `part` one, 1 on the tip, 0.5 on
 * the fins, 0 on the body. About 60 triangles.
 */
export function dartTriangles(): { pos: number[]; nor: number[]; part: number[] } {
  const pos: number[] = [], nor: number[] = [], part: number[] = []
  const tri = (a: number[], b: number[], c: number[], tip: number): void => {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
    const l = Math.hypot(n[0], n[1], n[2]) || 1
    for (const p of [a, b, c]) { pos.push(p[0], p[1], p[2]); nor.push(n[0] / l, n[1] / l, n[2] / l); part.push(tip) }
  }
  const R = DART_NOSE_R, SIDES = 6, FRONT = DART_NOSE_BASE, BACK = -0.42, NOSE = DART_NOSE
  const ring = (z: number, r: number, k: number): number[][] => Array.from({ length: k }, (_, i) => [Math.cos((i / k) * Math.PI * 2) * r, Math.sin((i / k) * Math.PI * 2) * r, z])
  const f = ring(FRONT, R, SIDES), b = ring(BACK, R * 0.85, SIDES)
  for (let i = 0; i < SIDES; i++) {
    const j = (i + 1) % SIDES
    tri(b[i], b[j], f[j], 0); tri(b[i], f[j], f[i], 0)
    // The nose, Prismite.
    tri(f[i], f[j], [0, 0, NOSE], 1)
    // The nozzle's back face, and a dark ring of it.
    tri(b[j], b[i], [0, 0, BACK - 0.03], 0)
  }
  // Four fins at the tail, both faces.
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + Math.PI / 4
    const out = [Math.cos(a), Math.sin(a)]
    const root0 = [out[0] * R * 0.8, out[1] * R * 0.8, BACK + 0.02], root1 = [out[0] * R * 0.8, out[1] * R * 0.8, BACK + 0.22]
    const tipP = [out[0] * R * 2.4, out[1] * R * 2.4, BACK - 0.02]
    tri(root0, tipP, root1, 0.5); tri(root0, root1, tipP, 0.5)
  }
  return { pos, nor, part }
}
