/**
 * palette.ts — the visual language.
 *
 * Two encodings carry the protocol meaning and must stay distinguishable:
 *   - terrain K (0..16) as a cool-to-hot field, drawn as filled cells
 *   - LCA boundary height as a full-spectrum hue, violet through red
 *
 * They use different marks (fill vs line) so they can be read simultaneously.
 */

import { Color } from 'three'

export const BG = '#05070d'
export const FG = '#c8f5ff'
export const ACCENT = '#00e5ff'
export const WARN = '#ffb020'
export const DANGER = '#ff3b6b'
/**
 * A coin left in cyberspace (scene/WorldMessages CoinMark): Bitcoin's own
 * orange, the gold of its diamond, its ₿ and the dot it is drawn as far off.
 */
export const COIN = '#f7931a'
/** Merkle sidestep: the ideaspace purple, distinct from hop amber. */
export const SIDESTEP = '#c07dff'
/**
 * The build cursor (store/useBuilder.ts): white, so it reads as neither the
 * amber cursor of a move nor the green region box of a deploy. It is not
 * where you are going; it is where the next thing you place lands.
 */
export const BUILD = '#f2f7ff'
/**
 * SCAN mode (store/useScan.ts; arkinox, 2026-11-14: "It's theme will be
 * purple"): the cube a scan looks in, and the mode's HUD (styles.css --scan).
 * A bluer, lighter violet than SIDESTEP's ideaspace purple, so the cube never
 * reads as a sidestep or as the other plane's trail.
 */
export const SCAN = '#a98bff'
/**
 * Play inside a game: the moves a chain makes inside a virtual bracket and
 * the region the game is played in (spec §8.11.7). Pink, because nothing
 * that means travel is pink: the trail is red, sidesteps purple, stations
 * orange. A viewer must never read a game's moves as movement through
 * cyberspace, so they never share a color with it.
 */
export const GAME = '#ff7ad9'
/**
 * The trail's moves in the plane you are not looking at (scene/PathTrail.tsx).
 * Both planes share x, y and z, so a move in the other plane would draw right
 * over the moves in this one; instead it fades to that plane's own color,
 * darkened (arkinox, 2026-10-15: "dark purple color for ideaspace actions
 * while in dataspace ... dark green color for dataspace actions" in
 * ideaspace).
 *
 * Ideaspace is SIDESTEP's purple (the HUD's ideaspace tag), and dataspace is
 * MERIDIAN's green (v1's dataspace green), each taken down to under half the
 * red trail's luminance: well under the trail of the plane on show, and still
 * plain against the black on the unpublished tail, whose one-pixel dashes
 * are drawn at 0.7 opacity (a quarter of the red's was lost there). The green
 * sits lower in lightness than the purple because the eye reads green
 * brighter at the same lightness; matched this way, neither plane's past
 * looks more important than the other's.
 */
export const TRAIL_IDEASPACE_DIM = '#752bb6'
export const TRAIL_DATASPACE_DIM = '#1c5f4d'
/**
 * A game's moves in the plane you are not looking at: GAME darkened the
 * same way, and the same in both planes. Not the plane colors above, which
 * are travel, and a game's moves never share a color with travel.
 */
export const GAME_DIM = '#8e2973'
/**
 * A region named by a /C/ link's coordinate prefix (lib/coordRoute.ts):
 * yellow, as arkinox asked (2026-10-13). A clear lemon rather than WARN's
 * amber or SECTOR's orange, so a shared region never reads as a warning or
 * as the sector cage.
 */
export const PREFIX = '#ffe14d'
/**
 * Sector lattice. Its own color rather than WARN, which is amber and means
 * cost: a sector boundary is a fact about where you are, not a warning.
 *
 * Saturated orange because bloom desaturates. WARN sits at 255/176/32, already
 * yellow-leaning, and a bloomed halo of it over a teal scene reads khaki. This
 * gives up brightness in the green channel to hold its hue through the glow.
 */
export const SECTOR = '#f7931a'
/**
 * The aligned-subtree lattice: background structure, and deliberately the most
 * recessive thing drawn.
 *
 * Fixed rather than taken from the LCA ramp. That ramp maps height to hue, and
 * the drawn lattice heights follow the zoom, so the grid slid up the spectrum as
 * you zoomed out: indigo at scaleExp 0, teal by 24, yellow by 55, and orange by
 * 70, where it collides with the sector cage, then red, where it collides with
 * the avatar. Hue has to say WHAT a thing is before it can say how much.
 */
export const LATTICE = '#4b3fa7'
/**
 * Earth, in dataspace.
 *
 * Blue, and free of every other assignment at the zooms it appears: the planet
 * is only drawable between roughly scaleExp 50 and 56, where the lattice ramp is
 * up in yellow and orange and the sector cage has long stopped being drawn.
 */
export const EARTH = '#2f81f7'
/**
 * The geographic reference lines: equator and prime meridian, and their
 * labels. This is v1's dataspace green (0x4bc9a7), revived on purpose: green
 * against EARTH's blue is how v1 marked these two lines, and at the zooms a
 * graticule appears nothing else is speaking green.
 */
export const MERIDIAN = '#4bc9a7'
/**
 * Hidden audio's two spheres (owner, 2026-12-10: "FADE START rings are blue,
 * FADE END rings are red"): the rings drawn round a sound being placed and
 * round the sounds in the world (scene/AudioSphereGhost.tsx FadeRings), and
 * the same two on the FADE START and FADE END cards (hud/DeployBar.tsx,
 * styles.css --fade-start and --fade-end), so a card says which rings it
 * sets. FADE START is EARTH's blue and FADE END the room's red (styles.css
 * .is-room): both house colours, and both strong enough to hold a one-pixel
 * line over white, orange and teal blocks and over black space alike. Blue
 * and red sit on opposite sides of the wheel, so the two spheres stay apart
 * even one gibson from each other.
 */
export const FADE_START = '#2f81f7'
export const FADE_END = '#ff3b4e'
/**
 * The shoreline.
 *
 * Green because a coastline is the edge of land, and green is what land is,
 * where the graticule stays EARTH's blue because it is a coordinate ruling
 * rather than a thing that exists. MERIDIAN's teal walked twenty degrees
 * toward lime (hue 164 to 144): near enough to read as the same family as the
 * equator and prime meridian, far enough that a continent's outline is never
 * mistaken for one of them.
 *
 * This was briefly a filled tint under the outline. The fill is gone and the
 * color survived it, which is the right way round: the line was always the
 * content and the fill was always the decoration.
 */
export const COAST = '#4bc97d'
/**
 * The black sun: the one absolute bearing in cyberspace (§11.2).
 *
 * Purple per the spec, and its own constant rather than SIDESTEP, which is also
 * purple but means "this crossing is a Merkle sidestep". The sun is not a cost
 * and not a plane, it is the direction +Z_cs, so sharing a swatch with a cost
 * would say something false about it.
 *
 * Pinker than SIDESTEP so the two are separable when both are on screen, which
 * they routinely are: sidesteps are exactly the expensive moves you make while
 * navigating by the sun. Kept deliberately dark for its size, since it is drawn
 * large enough to sit behind everything else and a bright fill at that scale
 * washes out the geometry you are actually navigating by.
 */
export const BLACK_SUN = '#9258d1'
/**
 * Color for one level of the lattice: the LCA ramp for hue, lightness for level.
 *
 * The lattice belongs on the ramp. Its walls ARE crossings and their height is
 * exactly what the ramp was built to encode, so as you zoom out the grid should
 * climb the spectrum with the cost: violet in the small, red out where a single
 * step is ruinous. That is what the HUD legend has always promised.
 *
 * It was taken off the ramp for a while because the grid slid into the sector
 * cage's orange as you zoomed out. That is no longer possible: the cage is only
 * drawn between scaleExp 23 and 30, where the lattice sits in blue through
 * green, and the ramp does not reach orange until 55.
 *
 * The three levels are consecutive heights, so on a smooth ramp they land on
 * nearly the same color, which is why hue alone cannot separate them. Lightness
 * does that instead, and it darkens INWARD from the ramp rather than lightening
 * outward from it. Two reasons.
 *
 * The outermost box is then exactly the color the legend swatch shows, so the
 * key and the scene agree on one reading rather than on a family of them. And
 * lightening a saturated hue is how you get pastel: an orange lifted toward
 * white came out peach, which read as a different kind of thing rather than as
 * the same ramp one step up. Darkening keeps the hue recognisable all the way
 * down, and the biggest, costliest box being the brightest is the right ordering
 * anyway.
 */
const LIGHTNESS: number[] = [0.45, 0.7, 1]

export function latticeShade(height: number, level: number): string {
  // boundaryColor hands back a cached instance, so it must not be mutated.
  const c = boundaryColor(height).clone()
  const hsl = { h: 0, s: 0, l: 0 }
  c.getHSL(hsl)
  // Hue and saturation held fixed: all three are the same color at three
  // weights, not three colors.
  c.setHSL(hsl.h, hsl.s, hsl.l * (LIGHTNESS[level] ?? 1))
  return `#${c.getHexString()}`
}
export const DIM = '#3a5566'

/**
 * Terrain K color ramp. K is Binomial(16, 0.5), so it clusters hard around 8;
 * the ramp is tuned to spread the common 5..11 band rather than the full range.
 */
const TERRAIN_STOPS: Array<[number, string]> = [
  [0, '#06111c'],
  [4, '#0b3550'],
  [6, '#0e5f7a'],
  [8, '#1c8f7a'],
  [10, '#8fbf3f'],
  [12, '#e8a33d'],
  [14, '#f2653c'],
  [16, '#ff2e6b'],
]

const cache = new Map<number, Color>()

/**
 * Color for a terrain K value in [0, 16].
 */
export function terrainColor(k: number): Color {
  const hit = cache.get(k)
  if (hit) return hit

  let lo = TERRAIN_STOPS[0]
  let hi = TERRAIN_STOPS[TERRAIN_STOPS.length - 1]
  for (let i = 0; i < TERRAIN_STOPS.length - 1; i++) {
    if (k >= TERRAIN_STOPS[i][0] && k <= TERRAIN_STOPS[i + 1][0]) {
      lo = TERRAIN_STOPS[i]
      hi = TERRAIN_STOPS[i + 1]
      break
    }
  }
  const span = hi[0] - lo[0]
  const t = span === 0 ? 0 : (k - lo[0]) / span
  const color = new Color(lo[1]).lerp(new Color(hi[1]), t)
  cache.set(k, color)
  return color
}

/**
 * Color for an LCA boundary line.
 *
 * Uses a three-stop ramp from extremely dark blue (cheap crossings) through
 * purple (moderate cost) to light purple (expensive crossings). This gives
 * much stronger visual distinction than brightness alone.
 *
 * `excess` is the height above the scale floor (what makes a boundary costly).
 */
const LCA_STOPS: Array<[number, string]> = [
  [0, '#4c1d95'],    // deep violet — cheapest crossings
  [8, '#4338ca'],    // indigo
  [16, '#0284c7'],   // blue
  [26, '#0d9488'],   // teal
  [36, '#16a34a'],   // green
  [48, '#eab308'],   // yellow
  [62, '#f97316'],   // orange
  [85, '#ef4444'],   // red — most expensive crossings
]

const lcaCache = new Map<number, Color>()

export function boundaryColor(excess: number): Color {
  const cached = lcaCache.get(excess)
  if (cached) return cached

  let lo = LCA_STOPS[0]
  let hi = LCA_STOPS[LCA_STOPS.length - 1]
  for (let i = 0; i < LCA_STOPS.length - 1; i++) {
    if (excess >= LCA_STOPS[i][0] && excess <= LCA_STOPS[i + 1][0]) {
      lo = LCA_STOPS[i]
      hi = LCA_STOPS[i + 1]
      break
    }
  }

  const span = hi[0] - lo[0]
  const t = span === 0 ? 0 : Math.min(1, (excess - lo[0]) / span)
  const color = new Color(lo[1]).lerp(new Color(hi[1]), t)
  lcaCache.set(excess, color)
  return color
}
