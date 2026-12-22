/**
 * featArt.ts - the feats' pictograms (the coordinator's approval of 2026-12-22, for the owner to see), one SVG a feat
 * in src/assets/feats/, named by the feat's id: the ladder's flat style on the same 64-unit grid, with a violet frame
 * where the ladder's badges have gold. Made by agents/claude/onosendai/badges/claimable/build.py; SALVO and HOARD are
 * drawn for the 36 px a row shows them at. The tier points along the foot are not in the files: hud/FeatsPanel.tsx
 * draws them over the picture, lit as tiers are earned.
 */

// Files of their own, never inlined into the main bundle as data URIs (`no-inline`): they load only when drawn.
const URLS = import.meta.glob<string>('../../assets/feats/*.svg', { eager: true, query: '?url&no-inline', import: 'default' })

/** A feat's pictogram by its id, or null when there is none. */
export function featArtUrl(id: string): string | null {
  return URLS[`../../assets/feats/${id}.svg`] ?? null
}

/** The frame's violet (the app's own, --sidestep), its light (a lit tier point) and an unlit point. */
export const FEAT_VIOLET = '#c07dff'
export const FEAT_LIT = '#ead9ff'
export const FEAT_UNLIT = '#4a2a78'

/** A tier point's outline on the 64-unit grid: the `i`th of a feat's, from the left along the foot. */
export function tierPoint(i: number): string {
  const x = 9.5 + i * 6.2
  return `${x},51.2 ${x + 2.3},53.5 ${x},55.8 ${x - 2.3},53.5`
}
