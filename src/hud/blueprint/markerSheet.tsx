/**
 * markerSheet.tsx - the Region Marker's seven sizes on its EXAMINE blueprint (owner, 2027-01-01: "The blueprint should
 * show every size, every model for that size, and explain what each yields in detail so people understand it. use the
 * vertical space too").
 *
 * One blueprint, seven builds (lib/marker/markerRecipe.ts MARKER_TIER_RECIPES): the Voidpearl column over the Lens
 * holds 1 (Chunk) to 7 (Sector), and a build of N Voidpearl yields that size. Each size here is its build, every block
 * shown, its prize (its own name, its hotbar picture, its model drawn as the Grid's pictures are), and two boxes of
 * plain words under the isometric drawings (lib/marker/markerSizes.ts): what it yields (the region, what it names, who
 * reads the name, what placing takes) and how it looks placed. The Grid is shown first, the size the blueprint has
 * always shown.
 *
 * The other six sizes' model pictures are drawn here on first need, one at a time, and kept for the page: until one is
 * ready its frames stand empty, the same size, so nothing moves.
 */

import { useEffect, useMemo, useState } from 'react'
import { Globe, Lock, Monitor } from 'lucide-react'
import { fullView, type PrizeView } from '../../lib/blueprint/format'
import { MARKER_BUILD_TIERS, MARKER_TIER_RECIPES } from '../../lib/marker/markerRecipe'
import { markerIconOf } from '../../lib/marker/markerIcons'
import { markerSizeFacts, type MarkerSizeFacts } from '../../lib/marker/markerSizes'
import { MARKER_ID } from '../../lib/terrain/terrainDb'
import { Chamfer } from '../ui/Chamfer'
import type { ExamineBlueprint, SheetSize, SheetSizes } from './ExamineSheet'

/** The Grid, the size the blueprint's own record draws. */
const GRID = 12
/** The pictures each size's prize has, as the Grid's record does (lib/blueprint/gameBlueprint.ts drawModel). */
const VIEWS: readonly PrizeView[] = ['iso', 'z', 'y', 'x']
/** The size row's heading. */
export const MARKER_SIZES_LABEL = `${MARKER_BUILD_TIERS.length} SIZES · ONE BLUEPRINT`

type Pictures = Partial<Record<PrizeView, string>>
/** Each size's build, every block shown, made once for the page so the sheet's drawings keep their inputs. */
const builds = new Map<number, ReturnType<typeof fullView>>()
const buildOf = (tier: number): ReturnType<typeof fullView> => {
  let v = builds.get(tier)
  if (!v) { v = fullView(MARKER_TIER_RECIPES[tier]!); builds.set(tier, v) }
  return v
}
const drawn = new Map<number, Promise<Pictures>>()

/** A size's model pictures, drawn once for the page; a draw that failed is forgotten, so the next asks again. */
function picturesOf(tier: number): Promise<Pictures> {
  let p = drawn.get(tier)
  if (!p) {
    p = (async () => {
      const [{ markerModel }, { prizeImagesWhole }] = await Promise.all([import('../../lib/marker/markerModel'), import('../../lib/blueprint/prizeViews')])
      const m = await markerModel(tier)
      return m ? prizeImagesWhole(m, 'render', VIEWS) : {}
    })().catch(() => ({}))
    p.then((v) => { if (!Object.keys(v).length) drawn.delete(tier) }, () => drawn.delete(tier))
    drawn.set(tier, p)
  }
  return p
}

/** What a size yields, under the isometric drawing. */
function Yields({ f }: { f: MarkerSizeFacts }): JSX.Element {
  return (
    <>
      <div className="bp-ex__bh"><span>WHAT IT YIELDS</span><b className="bp-ex__kept">{f.public ? <Globe size={11} strokeWidth={2.25} aria-hidden /> : <Lock size={11} strokeWidth={2.25} aria-hidden />}{f.public ? 'PUBLIC' : 'SEALED'}</b></div>
      <div className="bp-ex__ytitle">{f.item}</div>
      <dl className="bp-ex__ylist">
        <div><dt>BUILD</dt><dd>{f.build}</dd></div>
        <div><dt>REGION</dt><dd>{f.region}</dd></div>
        <div><dt>NAMES</dt><dd>{f.names}</dd></div>
        <div><dt>READ BY</dt><dd>{f.readBy}</dd></div>
        <div><dt>PLACING</dt><dd>{f.placing}{f.desktopOnly && <span className="bp-ex__desk"><Monitor size={11} strokeWidth={2.25} aria-hidden />DESKTOP ONLY</span>}</dd></div>
      </dl>
    </>
  )
}

/** How a size looks placed, under the drawing from the opposite corner. */
function Placed({ f }: { f: MarkerSizeFacts }): JSX.Element {
  return (
    <>
      <div className="bp-ex__bh"><span>PLACED</span><b>{f.name.toUpperCase()}</b></div>
      <div className="bp-ex__placed">
        <Chamfer decorative={false}><img className="bp-ex__pic" src={markerIconOf(f.tier)} alt={`${f.item}, placed`} draggable={false} /></Chamfer>
        <p>{f.look}</p>
      </div>
      <div className="bp-ex__stands">{f.stands}</div>
    </>
  )
}

/**
 * The Region Marker's sizes for its blueprint, or null for any other (`on` false). `prize` is the blueprint's own, the
 * Grid's: the others take its setting and draw their own pictures.
 */
export function useMarkerSizes(on: boolean, prize: ExamineBlueprint['prize']): SheetSizes | null {
  const [pictures, setPictures] = useState<Readonly<Record<number, Pictures>>>({})
  useEffect(() => {
    if (!on) return
    let live = true
    void (async () => {
      for (const t of MARKER_BUILD_TIERS) {
        if (t === GRID) continue
        const v = await picturesOf(t)
        if (!live) return
        setPictures((was) => (was[t] === v ? was : { ...was, [t]: v }))
      }
    })()
    return () => { live = false }
  }, [on])
  const facts = useMemo(() => (on ? MARKER_BUILD_TIERS.map((t) => markerSizeFacts(t)) : []), [on])
  // Kept while what it says is the same: a new list each render would redraw the whole sheet.
  const { reveal, text, views: gridViews, name } = prize
  const unknown = prize.slot?.kind === 'unknown'
  return useMemo(() => {
    const prize: ExamineBlueprint['prize'] = { reveal, text, views: gridViews, name, slot: unknown ? { kind: 'unknown' } : null }
    if (!on) return null
    const list: SheetSize[] = facts.map((f) => {
      const own = f.tier === GRID ? prize.views : pictures[f.tier]
      // A picture not drawn yet is '' where the Grid's has one: its frame is kept, empty.
      const views: Pictures = Object.fromEntries(VIEWS.filter((v) => prize.views[v] !== undefined || own?.[v]).map((v) => [v, own?.[v] ?? '']))
      return {
        key: f.tier,
        name: f.name.toUpperCase(),
        sub: `${f.voidpearls} VOIDPEARL`,
        icon: markerIconOf(f.tier),
        public: f.public,
        view: buildOf(f.tier),
        gamePrize: f.item,
        prize: { ...prize, views, name: f.item, slot: unknown ? prize.slot : { kind: 'entry', id: MARKER_ID, tier: f.tier } },
        yields: <Yields f={f} />,
        placed: <Placed f={f} />,
      }
    })
    return { list, start: Math.max(0, MARKER_BUILD_TIERS.indexOf(GRID)), label: MARKER_SIZES_LABEL }
  }, [on, facts, reveal, text, gridViews, name, unknown, pictures])
}
