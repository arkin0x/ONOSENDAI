/**
 * gatherBeam.ts - GATHER, a ship's tractor beam (owner, 2026-12-28; the coordinator's recommendation, RULED with the
 * UTILITY button: "a forward cone from the bay, about 30 degrees wide and about 24 gibsons long; you aim it by pointing
 * the ship; hold to pull, with a visible tractor light"). The numbers are the kind's (shipDef.ts ShipKind gather).
 *
 * It pulls only LOOSE floating blocks: the drops a gatling, a missile or a Quarry Charge left (store/useQuarry.ts). A
 * drop in the cone sets off toward the ship through the drops' own flight (store/quarryHoming.ts tickHoming) and is
 * carried through the one pickup path every drop takes (useQuarry collectDrops), so the bag, the chain and the sync are
 * exactly as for a drop you walk into. A block still in place is never a drop, so nothing attached is ever pulled.
 *
 * `gatherBeam` is what the store (store/useSeatUtility.ts) writes and the drops' flight and the scene read: whether it
 * pulls now (held, and the walk not too far ahead of the chain), and from where along which way. Nothing is kept.
 */

/** The beam now: pulling, from the eye (field cells, centre at whole numbers) along `look` (unit), its cone's numbers. */
export const gatherBeam = {
  /** Held from a seat with GATHER. */
  held: false,
  /** Held and allowed to pull now (the walk is not too far ahead of the chain). */
  pulling: false,
  /** When it was taken hold of (performance.now), or 0. */
  since: 0,
  eye: [0, 0, 0] as [number, number, number],
  look: [0, 0, 1] as [number, number, number],
  /** Cosine of half the cone's width. */
  cosHalf: Math.cos((15 * Math.PI) / 180),
  /** How far it reaches, gibsons. */
  reach: 24,
  /** Drops carried while the beam is held (store/quarryHoming.ts): the docking sound (store/useSeatUtility.ts sets it). */
  onCatch: null as ((n: number) => void) | null,
}

/** The cosine of half a cone `deg` wide. */
export const cosHalfOf = (deg: number): number => Math.cos((Math.max(0, Math.min(179, deg)) * Math.PI) / 360)

/**
 * Whether a point (dx, dy, dz) from the beam's mouth lies in its cone: within `reach` and within the half angle of
 * `look` (a unit vector). The mouth itself counts.
 */
export function inGatherCone(dx: number, dy: number, dz: number, look: readonly number[], cosHalf: number, reach: number): boolean {
  const d2 = dx * dx + dy * dy + dz * dz
  if (d2 > reach * reach) return false
  if (d2 < 1e-9) return true
  const along = dx * look[0] + dy * look[1] + dz * look[2]
  if (along <= 0) return false
  return along * along >= cosHalf * cosHalf * d2
}

/** Whether the beam pulls a drop whose middle is at (x, y, z) in the field's cells (lib/terrain/quarry.ts dropPlace). */
export function beamPulls(x: number, y: number, z: number): boolean {
  const b = gatherBeam
  if (!b.pulling) return false
  // The eye's centre is at whole numbers, a drop's at halves.
  return inGatherCone(x - (b.eye[0] + 0.5), y - (b.eye[1] + 0.5), z - (b.eye[2] + 0.5), b.look, b.cosHalf, b.reach)
}
