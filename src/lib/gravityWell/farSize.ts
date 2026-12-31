/**
 * farSize.ts - how a gravity well shows its size from far off (owner, 2026-12-27: "all gravity wells look identical
 * from a distance... the size should make it distinguishable somehow"; "the ring should be more impressive with
 * larger wells. maybe the larger ones get a violet gradient that reaches much farther out").
 *
 * A well's core is a thirty-second of its reach and it is seen from a set number of reaches, so every well comes into
 * sight at about the same size on screen, and the furthest are a point: nothing told a small one near from a giant
 * far. From far off each well now carries a sign of its true size, placed and wild alike, by one scale: the radius of
 * its core in gibsons (1 to 32 placed, 4 to 256 wild), counted in doublings (sizeStep, 0 to 8).
 *
 * | Part | Small | Giant |
 * |---|---|---|
 * | the ring | the one faint ring, a little plainer | brighter and wider, with one or two ripples beyond it, each further out, fainter and softer than the last, dying away |
 * | the halo | none to speak of | a soft violet gradient reaching many core radii out, fading to nothing with no edge |
 * | the least size | a few pixels | twice that: a larger well never shrinks to the same dot as a smaller one |
 *
 * The sign belongs to the far view alone (farShare): it fades away as you come near, and close to a well nothing is
 * changed. Pure numbers, worked out once a well; the scene (scene/GravityWells.tsx wellRingFragment) draws them in the
 * ring's own quad, so no well costs a draw more than before.
 */

/** The most doublings counted: a core of 256 gibsons, the largest wild giant. */
export const STEP_MAX = 8

/** The size of a core of radius `core` gibsons, in doublings from one gibson: 0 to STEP_MAX. */
export function sizeStep(core: number): number {
  if (!(core > 1)) return 0
  return Math.min(STEP_MAX, Math.log2(core))
}

/** The same as a share: 0 the smallest placed well, 1 the largest giant. */
export const grandeur = (core: number): number => sizeStep(core) / STEP_MAX

/**
 * How many rings it shows from far off: the one every well has, and a ripple more every three doublings, never more
 * than three in all (more, evenly set, read as a target; look review, 2026-12-27).
 */
export const RINGS_MOST = 3
export const ringCount = (core: number): number => Math.min(RINGS_MOST, 1 + Math.floor(sizeStep(core) / 3 + 1e-9))

/**
 * The ripples: how far beyond the first ring each is (core radii; the gaps grow outward), how strong beside the first
 * ring, and how many times softer its line: each fainter and softer than the one inside it, dying out.
 */
export const RING_OUT: readonly number[] = [0, 1.1, 2.9]
export const RING_FAINT: readonly number[] = [1, 0.34, 0.12]
export const RING_SOFT: readonly number[] = [1, 2, 3.6]

/** How strong the ring is from far off, at its brightest: from and to, by size (close, it is the scene's own faint RING_ALPHA). */
export const FAR_RING_ALPHA: readonly [number, number] = [0.16, 0.6]
export const farRingAlpha = (core: number): number => FAR_RING_ALPHA[0] + (FAR_RING_ALPHA[1] - FAR_RING_ALPHA[0]) * grandeur(core)

/** How wide the ring's line is from far off, core radii: from and to, by size. */
export const FAR_RING_WIDTH: readonly [number, number] = [0.12, 0.3]
export const farRingWidth = (core: number): number => FAR_RING_WIDTH[0] + (FAR_RING_WIDTH[1] - FAR_RING_WIDTH[0]) * grandeur(core)

/** The halo: how far it reaches at the most (core radii from the centre), and how strong it is at its heart at the most. */
export const HALO_REACH = 24
export const HALO_ALPHA = 0.36
/** Under this many doublings a well has no halo at all: the small stay modest. */
export const HALO_FROM_STEP = 2

/** How far a well's halo reaches, core radii from its centre (0: none). Never past its pull, 32 core radii. */
export function haloReach(core: number): number {
  const s = sizeStep(core)
  if (s <= HALO_FROM_STEP) return 0
  const t = (s - HALO_FROM_STEP) / (STEP_MAX - HALO_FROM_STEP)
  return 4 + (HALO_REACH - 4) * t
}

/** How strong the halo is at its heart (0: none). */
export function haloAlpha(core: number): number {
  const s = sizeStep(core)
  if (s <= HALO_FROM_STEP) return 0
  const t = (s - HALO_FROM_STEP) / (STEP_MAX - HALO_FROM_STEP)
  return HALO_ALPHA * (0.4 + 0.6 * t)
}

/** The least radius a core's sign keeps on screen, pixels: from and to, by size. */
export const FLOOR_PX: readonly [number, number] = [2, 6]
export const floorPx = (core: number): number => FLOOR_PX[0] + (FLOOR_PX[1] - FLOOR_PX[0]) * grandeur(core)

/**
 * How many times larger than life the sign is drawn so its core keeps its least size: 1 while the core is at least
 * `floorPx` pixels in radius on screen (`truePx`), and never more than FLOOR_MOST.
 */
export const FLOOR_MOST = 64
export function floorScale(truePx: number, core: number): number {
  const f = floorPx(core)
  if (!(truePx > 0)) return FLOOR_MOST
  return truePx >= f ? 1 : Math.min(FLOOR_MOST, f / truePx)
}

/** The far view: from FAR_FROM core radii away the sign begins, whole from FAR_TO out. Nearer, nothing is changed. */
export const FAR_FROM = 14
export const FAR_TO = 36

/** Off for a comparison picture (scripts/well-size-far-shots.mjs "before"): every well as it was drawn without its far sign. */
export const farSignSwitch = { on: true }

/** How much of the far sign shows from `away` core radii off: 0 near, 1 far, smooth between. */
export function farShare(away: number): number {
  if (!farSignSwitch.on || !(away > FAR_FROM)) return 0
  if (away >= FAR_TO) return 1
  const t = (away - FAR_FROM) / (FAR_TO - FAR_FROM)
  return t * t * (3 - 2 * t)
}

/** Everything the far sign of a core of `core` gibsons is, worked out once. */
export interface FarSign { rings: number; ringAlpha: number; ringWidth: number; haloReach: number; haloAlpha: number; half: number }

/**
 * The sign of a core, and how far its quad must reach to hold it whole (`half`, core radii): the outermost ring with
 * its soft edge, or the halo, whichever is further; never less than `least`, the quad the close ring alone needs.
 */
export function farSign(core: number, ringAt: number, least: number): FarSign {
  const rings = ringCount(core)
  const ringWidth = farRingWidth(core)
  const reach = haloReach(core)
  const outer = ringAt + RING_OUT[rings - 1] + ringWidth * RING_SOFT[rings - 1] * 4
  return { rings, ringAlpha: farRingAlpha(core), ringWidth, haloReach: reach, haloAlpha: haloAlpha(core), half: Math.max(least, outer, reach) }
}
