/**
 * ResourcesSection.tsx: MINING in ITEMS (once called RESOURCES), what you carry in TERRAIN (owner,
 * 2026-11-30: "Can we add a resources section to the items panel in the menu
 * that shows the blocks that you've mined in terrain mode? People are
 * confused that there's two different inventories, and I think they're
 * right").
 *
 * The same inventory the BAG and the hotbar draw (store/useTerrain.ts
 * `inventory`), read here and never changed: the Compiler, the Quarry
 * Charges, then every block kind you hold with its count, in the bag's order
 * (by DECK id) and with the bag's swatches (terrain/Swatch.tsx); the
 * materials in a well of their own under the rest, MATERIALS over it, as the
 * bag's MINING has them apart (owner, 2026-12-25: blocks and materials as two
 * clear groups). A preview:
 * a tap on a tile, or on the heading, opens the BAG on MINING, where they
 * are equipped (unified BAG plan, PR 5: the lists live only in the bag).
 *
 * It follows the store, so a mine, a place, a compile or a synced record
 * (store/inventorySync.ts, once it lands: it writes the same `inventory`)
 * shows at once. It shows an identity's own inventory only: while the field
 * on screen is another identity's, or this one's is still being read from the
 * device (data per npub), the well holds blank slots and no counts. It reads
 * this device's store and publishes nothing, so LOCAL is LOCAL.
 *
 * The look is the ITEMS grids' (ItemsGrid.tsx): a well with the house cut and
 * small brackets on its square corners, tiles in the house chamfer
 * (ui/Chamfer.tsx, which outlines the cut corners too), blank scanlined
 * slots filling out the last row so the well keeps its shape. Inspiration:
 * camaquer's Sci-Fi Inventory UI pack (slot grid, count in the slot's
 * corner, scanlined empty slots), augmented-ui's clip-path borders (by hand,
 * no dependency) and the stack count in a survival game's hotbar slot.
 */

import { useEffect, useMemo, useState } from 'react'
import { Pickaxe } from 'lucide-react'
import quarryIcon from '../assets/quarry-charge.png'
import quarryPlusIcon from '../assets/quarry-charge-plus.png'
import hammerIcon from '../assets/default-hammer-head.png'
import { compilerArt } from '../terrain/salvageArt'
import { blockName, isMade } from '../lib/terrain/blocks'
import { ownsHammer, type Inventory } from '../lib/terrain/terrainDb'
import { Swatch } from '../terrain/Swatch'
import { useCyberspace } from '../store/useCyberspace'
import { QUARRY_PLUS_NAME } from '../lib/blueprint/gameCard'
import { NO_CHARGES, NO_CHARGES_PLUS, fieldLoaded, terrainSession, useTerrain } from '../store/useTerrain'
import { openBagOn } from '../terrain/openBag'
import { Chamfer } from './ui/Chamfer'

/** The section's title: the bag's tab it opens (owner, 2026-12-05 evening: "RESOURCES should be renamed MINING"). */
export const RESOURCES_LABEL = 'MINING'
/** The materials' well's name, as the bag's MINING names them (terrain/TerrainView.tsx MINING_MATERIALS). */
export const MATERIALS_LABEL = 'MATERIALS'
/** Nothing carried yet. */
export const NO_RESOURCES = 'No blocks yet. Blocks you mine show up here.'
/** Tiles across the well; blank slots fill out the last row. */
export const RESOURCE_COLUMNS = 8
/** How often to look again while the field on screen is not yet this identity's own (it says nothing when it becomes so). */
const OWN_POLL_MS = 300

/** One tile: a block kind, the Compiler or the Quarry Charges. */
export interface Resource {
  key: string
  /** The block's DECK id, or null for a tool. */
  id: number | null
  name: string
  /** How many; null for the Compiler (one, kept for good). */
  count: number | null
  /** The line a tap shows. */
  note: string
  /** None left (the Quarry Charges at 0). */
  out?: boolean
}

/** What a tile says of a block, for its title: its name, its count and where it is used. */
export const blockNote = (name: string, n: number): string => `${name}: ${n}. Equip it in your BAG.`
/** What a tile says of the Compiler. */
export const COMPILER_NOTE = 'Compiler: hold SMASH in MAIN.'
/** What a tile says of the Hammer. */
export const HAMMER_NOTE = 'Hammer: hold SMASH in MAIN.'

/** The tiles for an inventory, in TERRAIN's order: the Compiler, the Quarry Charges, Quarry Charge+, then the blocks held by DECK id (the bag's). */
export function resourcesOf(inv: Inventory): Resource[] {
  const out: Resource[] = []
  if (inv.compiler) out.push({ key: 'compiler', id: null, name: 'Compiler', count: null, note: COMPILER_NOTE })
  if (ownsHammer(inv)) out.push({ key: 'hammer', id: null, name: 'Hammer', count: null, note: HAMMER_NOTE })
  if (inv.charges !== undefined) {
    const n = inv.charges
    out.push({ key: 'quarry', id: null, name: 'Quarry Charges', count: n, note: n > 0 ? `Quarry Charges: ${n}. Equip them in your BAG.` : NO_CHARGES, out: n === 0 })
  }
  if (inv.chargesPlus !== undefined) {
    const n = inv.chargesPlus
    out.push({ key: 'quarry-plus', id: null, name: QUARRY_PLUS_NAME, count: n, note: n > 0 ? `${QUARRY_PLUS_NAME}: ${n}. Equip them in your BAG.` : NO_CHARGES_PLUS, out: n === 0 })
  }
  const kinds = Object.entries(inv.counts).map(([id, n]) => [Number(id), n] as const).filter(([, n]) => n > 0).sort((a, b) => a[0] - b[0])
  for (const [id, n] of kinds) out.push({ key: `b${id}`, id, name: blockName(id), count: n, note: blockNote(blockName(id), n) })
  return out
}

/** The tiles in two groups (owner, 2026-12-25): the tools and the blocks the ground gives, then the materials (isMade), each in exactly one. */
export function resourceGroups(inv: Inventory): { held: Resource[]; materials: Resource[] } {
  const list = resourcesOf(inv)
  const made = (r: Resource): boolean => r.id !== null && isMade(r.id)
  return { held: list.filter((r) => !made(r)), materials: list.filter(made) }
}

/** Blank scanlined slots filling out a well's last row, at least one row of them. */
function Blanks({ n }: { n: number }): JSX.Element {
  const blanks = Math.max(RESOURCE_COLUMNS, Math.ceil(n / RESOURCE_COLUMNS) * RESOURCE_COLUMNS) - n
  return (
    <>
      {Array.from({ length: blanks }, (_, i) => (
        <span key={`blank-${i}`} className="items-tile items-tile--blank" aria-hidden="true">
          <Chamfer size={40}><span className="items-tile__scan" /></Chamfer>
        </span>
      ))}
    </>
  )
}

/**
 * TERRAIN's inventory when it is this identity's own, read from the device;
 * null while the field on screen is another identity's or still being read.
 */
export function useOwnTerrainInventory(): Inventory | null {
  const inv = useTerrain((s) => s.inventory)
  const me = useCyberspace((s) => s.identity.pubkey) || 'local'
  const [, recheck] = useState(0)
  const s = terrainSession
  const own = !!s && s.owner === me && fieldLoaded(s)
  // The field changes hands without a store change of its own (a failed read says nothing): look again until it is ours.
  useEffect(() => {
    if (own) return
    const t = setInterval(() => recheck((n) => n + 1), OWN_POLL_MS)
    return () => clearInterval(t)
  }, [own])
  return own ? inv : null
}

function ResourceTile({ r }: { r: Resource }): JSX.Element {
  const label = r.count === null ? r.name : `${r.name}, ${r.count}`
  return (
    <button
      type="button"
      className={`items-tile items-res__tile${r.out ? ' is-out' : ''}`}
      data-res={r.key}
      onClick={() => openBagOn('resources')}
      aria-label={`${label}: open MINING in your bag`}
      title={r.note}
    >
      <Chamfer size={40}>
        {r.id !== null
          ? <Swatch id={r.id} />
          : r.key === 'compiler'
            ? <img className="compiler-art" src={compilerArt(useTerrain.getState().inventory)} alt="" aria-hidden draggable={false} />
            : r.key === 'hammer'
            ? <img className="compiler-art" src={hammerIcon} alt="" aria-hidden draggable={false} />
            : <img className="items-res__charge" src={r.key === 'quarry-plus' ? quarryPlusIcon : quarryIcon} alt="" aria-hidden draggable={false} />}
      </Chamfer>
      {r.count !== null && <span className="items-res__count" aria-hidden="true">{r.count}</span>}
    </button>
  )
}

export function ResourcesSection(): JSX.Element {
  const inv = useOwnTerrainInventory()
  const { held, materials } = useMemo(() => (inv ? resourceGroups(inv) : { held: [], materials: [] }), [inv])
  // Nothing at all: the line over the blank slots, as the grids above say theirs. Tools but no blocks (a Compiler made or
  // granted): the same line in the slot under the well, so it never covers a tile. Materials alone: no line.
  const empty = inv !== null && held.length === 0 && materials.length === 0
  const noBlocks = inv !== null && materials.length === 0 && !held.some((r) => r.id !== null)
  const note = noBlocks && !empty ? NO_RESOURCES : ''
  return (
    <div className="items-res" data-section="resources">
      <h3 className="items-res__head">
        <button type="button" className="items-res__open" onClick={() => openBagOn('resources')} title="Open MINING in your bag"><Pickaxe size={12} strokeWidth={2.5} aria-hidden />{RESOURCES_LABEL}</button>
      </h3>
      <div className={`items-grid items-res__grid${empty ? ' is-empty' : ''}`} role="group" aria-label="What you carry">
        {held.map((r) => <ResourceTile key={r.key} r={r} />)}
        <Blanks n={held.length} />
        {empty && <p className="items-grid__empty">{NO_RESOURCES}</p>}
      </div>
      {/* The materials apart from the blocks the ground gives (owner, 2026-12-25), named as the bag's MINING names them. */}
      {materials.length > 0 && (
        <>
          <h4 className="items-res__sub">{MATERIALS_LABEL}</h4>
          <div className="items-grid items-res__grid items-res__grid--made" role="group" aria-label="Materials you carry">
            {materials.map((r) => <ResourceTile key={r.key} r={r} />)}
            <Blanks n={materials.length} />
          </div>
        </>
      )}
      <p className="items-res__note" aria-live="polite">{note}</p>
    </div>
  )
}
