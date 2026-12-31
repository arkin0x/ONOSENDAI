/**
 * palette.ts - the Cyber Hornet's colours (owner, 2026-12-29): black and yellow by default, and a rare block built into
 * it takes the yellow's place, everywhere the yellow is (accents, decals, light seams, the Chevron, the light trail),
 * for good.
 *
 * Its OWN table, by DECK-0009 block id. The beacon flares' colours (lib/flare/flareLook.ts) are where it began, and
 * stay exactly as they are (owner, 2026-12-29: "dont change the beacon flares"); three rows here differ from them on
 * purpose (round 4, owner):
 *   - Genesis shard is bitcoin orange #F7931A;
 *   - Chronite is bright white #ffffff;
 *   - Singularity core is pitch black with chrome detailing only, and a faint black smoke in place of a glow.
 *
 * Pure: no three, no store.
 */

/** The effect a rare colour carries in the trail (the flares' names for them). */
export type HornetFx = 'heartbeat' | 'void' | 'auroric' | 'echo' | 'static' | 'singularity' | 'relic' | 'genesis'

export interface HornetColour {
  /** What it is called (the block's name). */
  name: string
  /** The colour that takes the yellow's place. */
  main: string
  /** A second ink for fine print, where the block has one. */
  accent?: string
  /** Pitch black and chrome, no light at all: the Singularity core's. */
  chrome?: boolean
  /** The rare block's own effect, for the trail; none for the default. */
  fx?: HornetFx
  /**
   * The kind of Hornet it makes (lib/ships/shipDef.ts HORNET_PAINTED), lower case letters, at most 13 of them: the synced
   * record's ship names are `taken_<kind>_<12 hex>` in at most 32 (lib/inventoryRecord.ts NAME_KEY, lib/ships/count.ts).
   */
  kind?: string
}

/** The default, with no rare block built in. */
export const HORNET_YELLOW: HornetColour = { name: 'Yellow', main: '#ffb400' }

/** The rare band, by block id (lib/terrain/blocks.ts). */
export const HORNET_COLOURS: Readonly<Record<number, HornetColour>> = {
  42: { name: 'Glowcore', main: '#00e5ff', fx: 'heartbeat', kind: 'hornetglow' },
  193: { name: 'Voidpearl', main: '#b48cff', accent: '#0a0614', fx: 'void', kind: 'hornetvoid' },
  194: { name: 'Auroric', main: '#6dffd8', fx: 'auroric', kind: 'hornetaurora' },
  195: { name: 'Chronite', main: '#ffffff', accent: '#f0d29c', fx: 'echo', kind: 'hornetchrono' },
  43: { name: 'Gibsonite', main: '#d33bff', accent: '#dfe6f2', fx: 'static', kind: 'hornetgibson' },
  196: { name: 'Singularity core', main: '#e4e8ee', chrome: true, fx: 'singularity', kind: 'hornetchrome' },
  192: { name: 'Relic shard', main: '#ff3474', accent: '#ffffff', fx: 'relic', kind: 'hornetrelic' },
  197: { name: 'Genesis shard', main: '#F7931A', accent: '#fff1c2', fx: 'genesis', kind: 'hornetgenesis' },
}

/** The colour of a Hornet built with `block` (a block id; 0 or null for none): its row, or yellow for any block without one. */
export function hornetColour(block: number | null | undefined): HornetColour {
  return (block ? HORNET_COLOURS[block] : undefined) ?? HORNET_YELLOW
}

const lum = (hex: string): number => {
  const n = parseInt(hex.replace('#', ''), 16)
  if (!Number.isFinite(n)) return 0
  return (0.3 * ((n >> 16) & 255) + 0.6 * ((n >> 8) & 255) + 0.1 * (n & 255)) / 255
}

/** The second ink for fine print: the block's accent where it is light enough to show on black, else near white. */
export function hornetTwo(c: HornetColour): string {
  return c.accent && lum(c.accent) > 0.2 ? c.accent : '#e9edf3'
}

/**
 * The preview's choice of colour (`?hornet=<name>` on a preview build, with `?ship=1`): a block's name, lower case with
 * no spaces ('genesisshard', 'singularitycore', 'genesis' and 'singularity' too), or its id. Null for none or unknown.
 */
export function hornetBlockNamed(name: string | null | undefined): number | null {
  if (!name) return null
  const n = Number(name)
  if (Number.isInteger(n) && HORNET_COLOURS[n]) return n
  const want = name.toLowerCase().replace(/[^a-z]/g, '')
  if (!want) return null
  for (const [id, c] of Object.entries(HORNET_COLOURS)) {
    const own = c.name.toLowerCase().replace(/[^a-z]/g, '')
    if (own === want || own.startsWith(want)) return Number(id)
  }
  return null
}

/** A colourway's short name: the block's, less " shard" and " core" (Relic, Genesis, Singularity). */
export const hornetPaintName = (block: number): string => hornetColour(block).name.replace(/ (shard|core)$/i, '')

/**
 * The kind of Hornet a block in the blueprint's slot makes (lib/ships/shipDef.ts HORNET_KINDS): 'hornet' for none (the
 * yellow one), else its colour's own ('hornetvoid', 'hornetgenesis').
 */
export function hornetKindId(block: number | null | undefined): string {
  return (block ? HORNET_COLOURS[block]?.kind : undefined) ?? 'hornet'
}
