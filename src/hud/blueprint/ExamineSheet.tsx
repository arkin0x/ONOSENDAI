/**
 * ExamineSheet.tsx - EXAMINE: every clue a blueprint gives, drawn onto one
 * drafting sheet (design page craft-design/block-uses, 4.6). Deep blue paper,
 * a fine grid, cyan and white ink. The sheet is a strip of panels that scrolls
 * sideways, as long as the build needs:
 *
 * Every blueprint, small or large, flat or solid, on a phone and on a wide
 * screen, has the same sections in the same order (owner, 2026-12-22: "keep
 * them consistent. All of them need as much information as possible"); only a
 * block's size differs between the two (BLOCK_PX):
 *
 * 1. title and summary: the ONOSENDAI logo over the name, then MATERIALS
 *    (known and unknown blocks), CONSTRUCTION (anywhere, or a specific
 *    region) and PRIZE (a mystery, hints only or public information); while
 *    any block is unknown, how many are known with a bar, how many are
 *    unknown and how many any incorrect block burns on compile (all of
 *    them); KNOWN MATERIALS, the blocks shown by kind; and the maker's note;
 *    a blueprint with several sizes (the Region Marker's seven) has a row of them over the sheet, and after this panel
 *    one more: what the size chosen yields and how it looks placed; the rest of the sheet is that size's;
 * 2. isometric: seen from the (+X, +Y, -Z) corner, behind and to the right
 *    of a player facing the sun: +X runs down to the right, +Z up to the
 *    right, the black sun beyond the build. The build opens as an exploded
 *    view whose layers settle together (on first sight and on REPLAY;
 *    assembled under reduced motion), with a compass in the corner. Then the
 *    same from the opposite corner, so the back shows;
 * 3. six views, one from each side, each with its compass and its label on
 *    its left (AXIS_ROWS);
 * 4. every layer from the bottom up, each with its name, its compass and
 *    under it the blocks it takes, in KNOWN MATERIALS' order and style;
 * 5. cutaways: the front quarter cut away, and one cut lengthwise and one
 *    crosswise through the middle, drawn flat as the layers are;
 * 6. the prize as far as it is revealed: its name only when its maker chose
 *    to show it, never the blueprint's;
 * 7. the title block: a scale bar in gibsons, the name, maker, date, sheet,
 *    construction and revision.
 *
 * Nothing on it is a stored picture of the answer: every canvas draws fresh
 * from the finder's view (lib/blueprint/draw.ts). One animation loop serves
 * every canvas and draws only those on screen; it stops once nothing moves
 * (no smoke and the layers settled), and never runs under reduced motion. A
 * long sheet stays light: a canvas has pixels only while it is near the part
 * in sight (NEAR_MARGIN).
 *
 * A maker examining their own blueprint gets a two-way switch over the
 * sheet: FINDER (what others see, the default) and MAKER (every block, as
 * they made it). The sheet is redrawn in place: both prize boxes are laid
 * out and the one not shown is hidden, and the parts list keeps as many
 * slots as the longer of the two, so nothing on the sheet moves.
 *
 * A block with a blueprint of its own, held here, opens it, and an arrow in the header goes back (ExamineSteps.tsx).
 *
 * Closed by the shared ✕, a tap outside or Escape (modalStack).
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { ChevronRight, DraftingCompass, Eye, PencilRuler, RotateCcw, Undo2 } from 'lucide-react'
import { useReducedMotion } from '../../hooks/useReducedMotion'
import {
  CYCLING_TILES,
  WELL_CORE_TILES,
  TILE_IMAGES,
  blockCount,
  drawAxisView,
  drawCompass,
  drawIso,
  drawSection,
  drawUpright,
  enclosedEmpty,
  hiddenCount,
  isSmoke,
  isoCanvas,
  isoPad,
  middleCuts,
  turnView,
  type AxisView,
  type CompassOrientation,
  type UprightCut,
} from '../../lib/blueprint/draw'
import { SlotIcon, type PrizeFace } from '../../terrain/PrizeIcon'
import { PRIZE_VIEWS_SHOWN, cellIndex, type FinderView, type LockKind, type PrizeReveal, type PrizeView } from '../../lib/blueprint/format'
import { BLUEPRINT_MARKS, type BlueprintMark } from '../../lib/blueprint/itemMark'
import { blockKind } from '../../lib/terrain/blocks'
import { GAME_CONSTRUCTION, GAME_CONSTRUCTION_SHEET } from '../../lib/blueprint/gameCard'
import { tileUrl } from '../../lib/terrain/tiles'
import { materialTint } from '../../lib/materials/materialTints'
import { isFlareGuideView } from '../../lib/flare/flareRecipe'
import { isWellGuideView } from '../../lib/gravityWell/wellItem'
import { Chamfer } from '../ui/Chamfer'
import { GameMark } from './GameMark'
import { ModalClose } from '../ui/ModalClose'
import { Stacked, useModalStack } from '../modalStack'

/** What the sheet draws. */
export interface ExamineBlueprint {
  name: string
  /** The maker's display name. */
  maker: string
  /** The maker's note, written in the margin. */
  description: string
  view: FinderView
  /**
   * The prize as far as it is revealed: `views` holds the pictures of the
   * views the maker chose, `name` the prize's own name only when the maker
   * chose to show it (absent or null otherwise; never the blueprint's title).
   */
  prize: { reveal: PrizeReveal; text?: string; views: Partial<Record<PrizeView, string>>; name?: string | null; /** The prize in its hotbar slot, or the question mark of one not known (terrain/PrizeIcon.tsx). */ slot?: PrizeFace | null }
  lock: LockKind
  /** A location lock's region height. */
  height?: number
  /** When it was drawn, unix seconds; absent for a draft. */
  drawnAt?: number
  /** Its revision, 1 for the first. */
  revision?: number
  /** What it makes, when that is a tool or a material (lib/blueprint/itemMark): a chip of that colour beside its name. */
  mark?: BlueprintMark | null
  /** The game's own (the Compiler's or the Quarry Charge's): CONSTRUCTION says how to build it isolated. */
  game?: boolean
  /** The game's own: what PRIZE names (gamePrizeName). */
  gamePrize?: string
  /** The game's own: what its prize does, in its row's words (gameNoDeploy). */
  what?: string
  /** The game's own: what its prize needs to work, a REQUIRES row (gameRequires: the missile's, the Swarm Pod). */
  requires?: string
  /** One blueprint with several sizes, each its own build (the Region Marker's seven): a size row over the sheet that switches all of it. */
  sizes?: SheetSizes
}

/** One size of a blueprint that has several: its build, its prize, and what it yields in words. */
export interface SheetSize {
  key: number
  /** On its button: "STRATA". */
  name: string
  /** Under its name: "4 VOIDPEARL". */
  sub: string
  /** Its picture on the button. */
  icon: string
  /** Its button and words in the public amber (the Region Marker's Lattice and up). */
  public?: boolean
  /** Its build, every block shown. */
  view: FinderView
  /** PRIZE's value for this size. */
  gamePrize: string
  /** The prize of this size. A picture still being drawn is '' (its frame is kept, empty). */
  prize: ExamineBlueprint['prize']
  /** What this size yields, in a panel of its own after the title's. */
  yields: ReactNode
  /** The placed prize of this size, under what it yields. */
  placed: ReactNode
}

/** The sizes of a blueprint, smallest first, and the one shown first. */
export interface SheetSizes {
  list: readonly SheetSize[]
  start: number
  /** The row's heading: "7 SIZES · ONE BLUEPRINT". */
  label: string
}

/** For a maker examining their own blueprint: the whole arrangement and the prize's real name, if it has one to give. */
export interface ExamineMaker {
  view: FinderView
  prizeName: string | null
  /** The prize as your hotbar shows it. */
  slot?: PrizeFace | null
}

/** The layers settle over this long, after a short pause, from when the isometric panel is first seen. */
const EXPLODE_DELAY_S = 0.45
const EXPLODE_S = 1.7
/**
 * A block's side in the three views and the layers, CSS pixels, the same for every recipe (owner, 2026-12-22: "the block
 * layout is too small. use more horizontal space if needed"): a big build makes the sheet wider, never its blocks smaller.
 */
export const BLOCK_PX = { phone: 28, wide: 32 } as const
/** The room the build itself fills in the two isometric drawings, CSS pixels; the black sun stands beyond it. */
const ISO_ROOM = { phone: { w: 320, h: 400, maxU: 40 }, wide: { w: 460, h: 400, maxU: 44 } } as const
const CUT_ROOM = { phone: { w: 320, h: 300, maxU: 40 }, wide: { w: 400, h: 300, maxU: 44 } } as const
/** How far past the strip's edges a canvas keeps its pixels, up and down, then sideways: over a phone's width each way. */
const NEAR_MARGIN = '300px 600px'
/** Under the prize's two pictures: how it looks once it is yours, and the slot it sits in. */
export const IN_THE_WORLD = 'IN THE WORLD'
export const IN_THE_HOTBAR = 'IN THE HOTBAR'
/** Each of the two, a side (styles.css .bp-ex__look). */
const LOOK_PX = 120
/** The isometric drawing's compass, its radius. */
const ISO_COMPASS_R = 24
const COMPASS_PX = 54
/** A view's or a layer's compass, beside its drawing. */
const VIEW_COMPASS_PX = 40

/** The six views, each side after its opposite: its name, the axes across and up, and which way they run. */
const AXIS_ROWS: ReadonlyArray<{ axis: AxisView; name: string; across: 'X' | 'Z'; up: 'Y' | 'Z'; caption: string }> = [
  { axis: 'z', name: 'FACING THE SUN', across: 'X', up: 'Y', caption: 'X right · Y up · the sun behind the build' },
  { axis: '-z', name: 'FROM THE SUN', across: 'X', up: 'Y', caption: 'X left · Y up · the sun behind you' },
  { axis: 'y', name: 'FROM ABOVE', across: 'X', up: 'Z', caption: '+Z up · the sun at the top edge' },
  { axis: '-y', name: 'FROM BELOW', across: 'X', up: 'Z', caption: 'X left · +Z up · the sun at the top edge' },
  { axis: 'x', name: 'FROM +X', across: 'Z', up: 'Y', caption: '+Z on the right · Y up' },
  { axis: '-x', name: 'FROM \u2212X', across: 'Z', up: 'Y', caption: '+Z on the left · Y up' },
]

const VIEW_LABEL: Record<PrizeView, string> = { x: 'from +X', y: 'from above', z: 'facing the sun', iso: 'isometric' }

/** How much of what can be in sight at once of the isometric drawing (it may be larger than the strip) starts the layers settling. */
const SEEN_SHARE = 0.25
/** The observer answers only where it is told to: every twentieth of a drawing. */
const SEEN_STEPS = Array.from({ length: 21 }, (_, i) => i / 20)

type Sides = Pick<DOMRectReadOnly, 'width' | 'height'>
/** The part in sight of a drawing, as a share of the most the strip can show of it at once: 1 on any screen when it is as far in as it goes. */
export function shareInSight(seen: Sides, drawing: Sides, strip: Sides): number {
  const most = Math.min(drawing.width, strip.width) * Math.min(drawing.height, strip.height)
  return most > 0 ? (seen.width * seen.height) / most : 0
}

/** A frame of the sheet's one clock. */
interface Frame {
  /** The smoke's drift, seconds. */
  phase: number
  /** 1 apart to 0 assembled. */
  exploded: number
}
type Paint = (ctx: CanvasRenderingContext2D, f: Frame) => void
interface Entry { paint: Paint; w: number; h: number; visible: boolean; explodes: boolean }
type Register = (cv: HTMLCanvasElement, e: Omit<Entry, 'visible'> | null) => void

const easeInOutCubic = (p: number): number => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2)
const pxRatio = (): number => (typeof window === 'undefined' ? 1 : Math.min(2, window.devicePixelRatio || 1))

/** A canvas's own pixels, for the screen's density; left alone when it has them (setting them clears it). */
function givePixels(cv: HTMLCanvasElement, e: Pick<Entry, 'w' | 'h'>): void {
  const w = Math.round(e.w * pxRatio()), h = Math.round(e.h * pxRatio())
  if (cv.width !== w) cv.width = w
  if (cv.height !== h) cv.height = h
}

/** The chip beside the name of a blueprint that makes a tool or a material, on the sheet and on its card: ITEM in orange, or the material's own. */
export function ItemChip({ mark }: { mark: BlueprintMark }): JSX.Element {
  const { color, chip, title } = BLUEPRINT_MARKS[mark]
  return <span className="bp-item-chip" style={{ '--bp-mark': color } as CSSProperties} title={title}>{chip}</span>
}

/** One canvas on the sheet, drawn by the sheet's clock, which gives it its pixels while it is near (it has none here). */
function SheetCanvas({ w, h, paint, reg, label, explodes = false, className }: { w: number; h: number; paint: Paint; reg: Register; label: string; explodes?: boolean; className?: string }): JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const cv = ref.current
    if (!cv) return
    reg(cv, { paint, w, h, explodes })
    return () => reg(cv, null)
  }, [reg, paint, w, h, explodes])
  return <canvas ref={ref} className={className} width={0} height={0} style={{ width: w, height: h }} role="img" aria-label={label} />
}

/** A compass turned to a view, on its own small canvas. */
function Compass({ reg, orientation, px = COMPASS_PX, className }: { reg: Register; orientation: CompassOrientation; px?: number; className?: string }): JSX.Element {
  const paint = useCallback<Paint>((ctx) => drawCompass(ctx, px / 2, px / 2, px / 2 - 1, orientation), [px, orientation])
  return <SheetCanvas w={px} h={px} paint={paint} reg={reg} className={className ?? 'bp-ex__compass'} label="Compass: X red, Y green, Z blue, the black sun past +Z" />
}

function revisionMark(n: number | undefined): string {
  const r = Math.max(1, Math.floor(n ?? 1))
  return r <= 26 ? String.fromCharCode(64 + r) : String(r)
}

function dateOf(s: number | undefined): string {
  if (!s) return 'Draft'
  try { return new Date(s * 1000).toISOString().slice(0, 10) } catch { return 'Draft' }
}

/** The prize setting in plain words; the number of views only when there are pictures to count. */
export function prizeWords(reveal: PrizeReveal, n: number): string {
  const views = n > 0 ? ` in ${n} view${n === 1 ? '' : 's'}` : ''
  switch (reveal) {
    case 'hidden': return 'kept secret until it is built'
    case 'description': return 'described by the maker'
    case 'silhouette': return `shown as an outline${views}`
    case 'render': return `shown as pictures${views}`
  }
}

/** MATERIALS, in the summary, the BLUEPRINTS list and the card: "5 known / 0 unknown". */
export function materialsWords(known: number, unknown: number): string {
  return `${known} known / ${unknown} unknown`
}

/** CONSTRUCTION, in the summary, the title block, the BLUEPRINTS list and the card; a game blueprint's says to build it isolated. */
export function constructionWords(lock: LockKind, height?: number, game = false): string {
  if (game) return GAME_CONSTRUCTION
  if (lock !== 'location') return 'May be built anywhere'
  return height !== undefined && Number.isFinite(height) ? `Must be built in a specific h${height} region` : 'Must be built in a specific region'
}

/** CONSTRUCTION in the title block, short: "Anywhere" or "h5 region" ("region" with no height); "Air gapped." for the game's own (owner's wording, as its card row). */
export function constructionShort(lock: LockKind, height?: number, game = false): string {
  if (game) return GAME_CONSTRUCTION
  if (lock !== 'location') return 'Anywhere'
  return height !== undefined && Number.isFinite(height) ? `h${height} region` : 'region'
}

/**
 * PRIZE in one of three short values, in the summary, the BLUEPRINTS list
 * and the card: public information when it is shown in pictures or its
 * name is shown, a mystery when it is kept secret, hints only otherwise.
 */
export function prizeShort(reveal: PrizeReveal, nameShown: boolean, gamePrize?: string): string {
  if (gamePrize) return gamePrize
  if (nameShown || reveal === 'render') return 'Public information'
  return reveal === 'hidden' ? 'A mystery' : 'Hints only'
}

/** The heading of PRIZE when its maker did not choose to show its name. */
export const MYSTERY_PRIZE = 'A mystery prize'
/** The prize heading when the prize shows but its maker kept the name back. */
export const NAME_HIDDEN = 'Name hidden'
/** What PRIZE says when it should show pictures and none came. */
export const NO_PICTURES = 'The pictures did not come with this copy.'

/**
 * What one layer takes: its known blocks by kind, in KNOWN MATERIALS' order (`order`, partsOf's), and how many of its
 * blocks are not known: the smoke squares of its own drawing, counted by the same rule that draws them (draw.ts isSmoke). Over every layer they add up to KNOWN MATERIALS.
 */
export function layerParts(view: FinderView, layer: number, order: ReadonlyArray<[number, number]>): { parts: Array<[number, number]>; hidden: number } {
  const [sx, , sz] = view.size
  const byId = new Map<number, number>()
  let hidden = 0
  for (let z = 0; z < sz; z++) {
    for (let x = 0; x < sx; x++) {
      const i = cellIndex(view.size, x, layer, z), id = view.revealed.get(i)
      if (id !== undefined) byId.set(id, (byId.get(id) ?? 0) + 1)
      else if (isSmoke(view, i)) hidden++
    }
  }
  return { parts: order.filter(([id]) => byId.has(id)).map(([id]) => [id, byId.get(id)!]), hidden }
}

/** The blocks shown, by kind, most first. */
function partsOf(view: FinderView): Array<[number, number]> {
  const byId = new Map<number, number>()
  for (const id of view.revealed.values()) byId.set(id, (byId.get(id) ?? 0) + 1)
  return [...byId.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])
}


/** Where the strip was scrolled, CSS pixels. */
export interface StripScroll { left: number; top: number }

/** Whose view the sheet shows: what a finder gets, or (your own blueprint) every block as you made it. */
export type SheetView = 'finder' | 'maker'

/**
 * A sheet whose place is kept by its holder (the pinned blueprint, store/pinnedBlueprint.ts): where it opens, scrolled
 * and in which view, and told of every scroll and every switch from then on.
 */
export interface KeptScroll { at: StripScroll | null; save: (at: StripScroll) => void; view?: SheetView; saveView?: (view: SheetView) => void; /** When its layers began to settle, kept so they settle once. */ clock?: { current: number | null }; /** Which of its tiles it was left by, for the focus on the way back; -1 for none. */ tile?: { current: number }; /** Which size it shows, of a blueprint with several. */ size?: { current: number | null } }

/** The way from sheet to sheet (ExamineSteps.tsx). */
export interface SheetSteps {
  /** What a tap on this block's tile opens: its own blueprint, or null where there is none held. */
  open: (block: number) => (() => void) | null
  /** Back to the sheet before; absent on the first. */
  back?: () => void
  /** Whether any step was taken: the sheet then takes the focus, on the tile it was left by where it has one. */
  taken: boolean
}

export function ExamineSheet({ bp: given, maker, onClose, keep, steps }: { bp: ExamineBlueprint; maker?: ExamineMaker; onClose: () => void; keep?: KeptScroll; steps?: SheetSteps }): JSX.Element {
  // Stepped between, it is one window for them all (ExamineSteps.tsx).
  useModalStack(!steps, onClose)
  const reduced = useReducedMotion()
  // A blueprint with several sizes (the Region Marker's seven, smallest first): the one chosen is the whole sheet, its
  // build, its materials, every view, layer and cutaway, and its prize. Every drawing keeps the room of the biggest
  // size, so switching moves nothing.
  const sizes = given.sizes && given.sizes.list.length > 1 ? given.sizes : null
  const [sizeAt, setSizeHere] = useState(() => {
    const kept = keep?.size?.current
    return sizes ? Math.min(sizes.list.length - 1, Math.max(0, kept ?? sizes.start)) : 0
  })
  const size = sizes ? sizes.list[sizeAt] : null
  const bp: ExamineBlueprint = size ? { ...given, view: size.view, prize: size.prize, gamePrize: size.gamePrize } : given
  const pickSize = useCallback((i: number): void => {
    if (!sizes) return
    const at = Math.min(sizes.list.length - 1, Math.max(0, i))
    setSizeHere(at)
    if (keep?.size) keep.size.current = at
  }, [sizes, keep])
  const [as, setAsHere] = useState<SheetView>(() => keep?.view ?? 'finder')
  const setAs = (v: SheetView): void => { setAsHere(v); keep?.saveView?.(v) }
  const asMaker = !!maker && as === 'maker'
  // What a finder gets, whichever view is drawn: the settings and the meter always speak of it.
  const finder = bp.view
  const view = maker && asMaker ? maker.view : finder
  // The beacon flare's guide: its centre reads "Any block" and cycles through the blocks (lib/blueprint/draw.ts
  // CYCLING_TILES). The Gravity Well's: its middle reads "Any Well Core" and cycles through the six (WELL_CORE_TILES).
  const guide = useMemo((): 'flare' | 'well' | null => (isFlareGuideView(view) ? 'flare' : isWellGuideView(view) ? 'well' : null), [view])
  const tiles = useMemo(() => (guide === 'flare' ? { tiles: CYCLING_TILES } : guide === 'well' ? { tiles: WELL_CORE_TILES } : {}), [guide])
  const [sx, sy, sz] = view.size
  // The room every drawing keeps: the biggest size's box, or this build's own.
  const sizeViews = useMemo(() => (sizes ? sizes.list.map((x) => x.view) : []), [sizes])
  const [rx, ry, rz] = useMemo(() => sizeViews.reduce<[number, number, number]>((m, v) => [Math.max(m[0], v.size[0]), Math.max(m[1], v.size[1]), Math.max(m[2], v.size[2])], [sx, sy, sz]), [sizeViews, sx, sy, sz])
  const total = useMemo(() => blockCount(view), [view])
  const hidden = useMemo(() => hiddenCount(view), [view])
  const shown = total - hidden
  const finderHidden = useMemo(() => hiddenCount(finder), [finder])
  const finderShown = total - finderHidden
  // The inside is the shape's, the same in both views.
  const hollow = useMemo(() => enclosedEmpty(view), [view])
  // Of a blueprint with several sizes, the blocks keep the first size's order in every size, so no tile trades places.
  const kinds = useMemo(() => (sizes ? partsOf(sizes.list[sizes.start]?.view ?? view).map(([id]) => id) : null), [sizes]) // eslint-disable-line react-hooks/exhaustive-deps
  const ordered = useCallback((v: FinderView): Array<[number, number]> => {
    const p = partsOf(v)
    if (!kinds) return p
    const at = (id: number): number => { const i = kinds.indexOf(id); return i < 0 ? kinds.length : i }
    return p.sort((a, b) => at(a[0]) - at(b[0]))
  }, [kinds])
  const parts = useMemo(() => ordered(view), [view, ordered])
  // As many part slots as the longer list of the two views, so switching never moves the sheet.
  const slots = useMemo(() => {
    const f = partsOf(finder).length + (finderHidden > 0 ? 1 : 0)
    const most = Math.max(f, ...sizeViews.map((v) => partsOf(v).length + (hiddenCount(v) > 0 ? 1 : 0)))
    return maker ? Math.max(most, partsOf(maker.view).length + (hiddenCount(maker.view) > 0 ? 1 : 0)) : most
  }, [finder, finderHidden, maker, sizeViews])
  // Each layer's own list, with slots kept for the longer of the two views the same way.
  // Of a blueprint with several sizes, every size's too, and the layers a smaller size lacks are kept as empty room
  // (`spare`), so the panels after them never move.
  const { layers, spare } = useMemo(() => {
    const read = (v: FinderView) => { const order = ordered(v); return Array.from({ length: v.size[1] }, (_, y) => layerParts(v, y, order)) }
    const length = (l: { parts: unknown[]; hidden: number }): number => l.parts.length + (l.hidden > 0 ? 1 : 0)
    const all = [finder, ...(maker ? [maker.view] : []), ...sizeViews].map(read)
    const most = (y: number): number => Math.max(0, ...all.map((b) => (b[y] ? length(b[y]) : 0)))
    const here = read(view)
    return {
      layers: here.map((l, y) => ({ ...l, pad: most(y) - length(l) })),
      spare: Array.from({ length: Math.max(0, ry - here.length) }, (_, k) => ({ y: here.length + k, pad: most(here.length + k) })),
    }
  }, [view, finder, maker, sizeViews, ry, ordered])
  const pad = Math.max(0, slots - parts.length - (hidden > 0 ? 1 : 0))
  // A size's picture still being drawn is '': its frame is kept, empty.
  const prizeViews = PRIZE_VIEWS_SHOWN.filter((v) => bp.prize.views[v] !== undefined && (bp.prize.views[v] !== '' || !!sizes))
  const pictures = bp.prize.reveal === 'silhouette' || bp.prize.reveal === 'render'
  const prizeName = bp.prize.name?.trim() || null

  /* ---------- the one clock ---------- */
  const entries = useRef(new Map<HTMLCanvasElement, Entry>())
  const ownStart = useRef<number | null>(null)
  const start = keep?.clock ?? ownStart
  const raf = useRef(0)
  const io = useRef<IntersectionObserver | null>(null)
  const nearIo = useRef<IntersectionObserver | null>(null)
  const reducedRef = useRef(reduced)
  reducedRef.current = reduced
  const smoky = hidden > 0

  const frameAt = (now: number): Frame => {
    if (reducedRef.current) return { phase: 0, exploded: 0 }
    if (start.current === null) return { phase: now / 1000, exploded: 1 }
    const p = Math.min(1, Math.max(0, ((now - start.current) / 1000 - EXPLODE_DELAY_S) / EXPLODE_S))
    return { phase: now / 1000, exploded: 1 - easeInOutCubic(p) }
  }
  const paintOne = (cv: HTMLCanvasElement, e: Entry, f: Frame): void => {
    const ctx = typeof cv.getContext === 'function' ? cv.getContext('2d') : null
    if (!ctx || !cv.width) return
    const dpr = cv.width / e.w
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, e.w, e.h)
    e.paint(ctx, f)
  }
  const paintAll = (now: number, onlyVisible: boolean): void => {
    const f = frameAt(now)
    for (const [cv, e] of entries.current) if (!onlyVisible || e.visible) paintOne(cv, e, f)
  }
  const moving = (now: number): boolean => {
    if (reducedRef.current) return false
    const settling = start.current === null || (now - start.current) / 1000 < EXPLODE_DELAY_S + EXPLODE_S + 0.1
    return smoky || settling
  }
  const run = (): void => {
    if (raf.current || reducedRef.current || typeof requestAnimationFrame === 'undefined') return
    const tick = (now: number): void => {
      raf.current = 0
      let any = false
      for (const e of entries.current.values()) if (e.visible) { any = true; break }
      if (!any) return
      paintAll(now, true)
      if (moving(now)) raf.current = requestAnimationFrame(tick)
    }
    raf.current = requestAnimationFrame(tick)
  }
  const runRef = useRef(run)
  runRef.current = run
  const frameRef = useRef(frameAt)
  frameRef.current = frameAt
  const paintAllRef = useRef(paintAll)
  paintAllRef.current = paintAll

  const reg = useCallback<Register>((cv, e) => {
    if (!e) { entries.current.delete(cv); io.current?.unobserve(cv); nearIo.current?.unobserve(cv); return }
    // Without an observer every canvas counts as near and in sight.
    const all = typeof IntersectionObserver === 'undefined'
    const entry: Entry = { ...e, visible: all }
    entries.current.set(cv, entry)
    if (all || cv.width) givePixels(cv, entry)
    io.current?.observe(cv)
    nearIo.current?.observe(cv)
    paintOne(cv, entry, frameAt(performance.now()))
  }, [])

  const wrap = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return
    const obs = new IntersectionObserver((es) => {
      const now = performance.now()
      for (const en of es) {
        const e = entries.current.get(en.target as HTMLCanvasElement)
        if (!e) continue
        e.visible = en.isIntersecting
        // The layers start to settle once the isometric drawing is well in sight.
        if (e.explodes && start.current === null && shareInSight(en.intersectionRect, en.boundingClientRect, en.rootBounds ?? en.boundingClientRect) >= SEEN_SHARE) start.current = now
      }
      runRef.current()
    }, { root: wrap.current, threshold: SEEN_STEPS })
    // A canvas takes its pixels as it comes near and gives them back as it leaves: a sheet of many layers would hold
    // over a hundred megabytes of them on a phone.
    const near = new IntersectionObserver((es) => {
      const f = frameRef.current(performance.now())
      for (const en of es) {
        const cv = en.target as HTMLCanvasElement, e = entries.current.get(cv)
        if (!e) continue
        if (!en.isIntersecting) { cv.width = 0; cv.height = 0; continue }
        givePixels(cv, e)
        paintOne(cv, e, f)
      }
    }, { root: wrap.current, rootMargin: NEAR_MARGIN })
    io.current = obs
    nearIo.current = near
    for (const cv of entries.current.keys()) { obs.observe(cv); near.observe(cv) }
    return () => { obs.disconnect(); near.disconnect(); io.current = null; nearIo.current = null }
  }, [])

  // Without an observer, every canvas counts as seen and the layers settle from the start.
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined' && start.current === null) start.current = performance.now()
    paintAllRef.current(performance.now(), false)
    runRef.current()
    return TILE_IMAGES.onLoad(() => { paintAllRef.current(performance.now(), false); runRef.current() })
  }, [reduced, view])

  // The frame is forgotten as well as cancelled: mounted again, the clock asks for a new one.
  useEffect(() => () => { if (raf.current) cancelAnimationFrame(raf.current); raf.current = 0 }, [])

  const replay = (): void => {
    start.current = performance.now()
    if (reducedRef.current) paintAll(start.current, false)
    else runRef.current()
  }
  // Another size: its layers come together again, as REPLAY does.
  const chooseSize = (i: number): void => {
    if (!sizes || i === sizeAt || i < 0 || i >= sizes.list.length) return
    pickSize(i)
    start.current = performance.now()
  }
  const chooseRef = useRef(chooseSize)
  chooseRef.current = chooseSize
  const sizeAtRef = useRef(sizeAt)
  sizeAtRef.current = sizeAt
  // [ and ] step down and up through the sizes, wherever the focus is but a field.
  useEffect(() => {
    if (!sizes) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.code !== 'BracketLeft' && e.code !== 'BracketRight') return
      if (e.ctrlKey || e.metaKey || e.altKey) return
      const t = e.target as HTMLElement | null
      if (t?.closest?.('input, textarea, select, [contenteditable="true"]')) return
      e.preventDefault()
      e.stopPropagation()
      chooseRef.current(sizeAtRef.current + (e.code === 'BracketLeft' ? -1 : 1))
    }
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [sizes])

  /* ---------- the › on touch screens: a button that moves the strip on, shown while there is more to the right ---------- */
  const [coarse, setCoarse] = useState(() => coarseNow())
  useEffect(() => {
    // A phone turned, DevTools' device mode switched on or off: the › follows the pointer the screen has now.
    let mq: MediaQueryList | null = null
    try { mq = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(COARSE_QUERY) : null } catch { mq = null }
    if (!mq?.addEventListener) return
    const on = (): void => setCoarse(coarseNow())
    mq.addEventListener('change', on)
    return () => mq?.removeEventListener('change', on)
  }, [])
  // A phone's width: a block is BLOCK_PX.phone there. Without matchMedia (a test, an old browser) the sheet is the wide one.
  const [phone, setPhone] = useState(() => phoneNow())
  useEffect(() => {
    let mq: MediaQueryList | null = null
    try { mq = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(PHONE_QUERY) : null } catch { mq = null }
    if (!mq?.addEventListener) return
    const on = (): void => setPhone(phoneNow())
    mq.addEventListener('change', on)
    return () => mq?.removeEventListener('change', on)
  }, [])
  const [more, setMore] = useState(true)
  // Once the strip has moved, the › stops nudging: the swipe has been found (the button stays while there is more). It
  // stops where a nudge begins and ends (the keyframes' rest), at the end of the nudge under way, so it never snaps.
  const [moved, setMoved] = useState(false)
  const [still, setStill] = useState(false)
  /* ---------- a kept scroll: put back on opening, and every move after it told ---------- */
  const keepRef = useRef(keep)
  keepRef.current = keep
  // Where to land, until the strip is there or the player moves it: the strip may still be growing as it opens (a
  // picture loading), so it is put back again as it grows, for a few seconds at most. Moves meanwhile are not kept, so
  // a strip not yet long enough never overwrites where it was.
  const landing = useRef<StripScroll | null>(keep?.at ?? null)
  const settleLanding = (): void => { landing.current = null }
  useLayoutEffect(() => {
    const w = wrap.current
    if (!w || !landing.current) return
    let ro: ResizeObserver | null = null
    const land = (): void => {
      const at = landing.current
      if (!at) { ro?.disconnect(); return }
      w.scrollLeft = at.left
      w.scrollTop = at.top
      if (Math.abs(w.scrollLeft - at.left) < 1 && Math.abs(w.scrollTop - at.top) < 1) { landing.current = null; ro?.disconnect() }
    }
    land()
    if (!landing.current) return
    const sheet = (w as Partial<HTMLElement>).firstElementChild
    if (typeof ResizeObserver !== 'undefined' && sheet instanceof Element) { ro = new ResizeObserver(land); ro.observe(sheet) }
    const late = setTimeout(() => { landing.current = null; ro?.disconnect() }, LANDING_MS)
    return () => { ro?.disconnect(); clearTimeout(late) }
  }, [])
  const onScroll = (): void => {
    const w = wrap.current
    if (!w) return
    setMore(moreToRight(w))
    if (w.scrollLeft > 0) setMoved(true)
    if (!landing.current) keepRef.current?.save({ left: w.scrollLeft, top: w.scrollTop })
  }
  useEffect(() => {
    const w = wrap.current
    if (!w) return
    setMore(moreToRight(w))
    // A turned phone or a resized window changes how much of the strip is past its edge.
    if (typeof ResizeObserver === 'undefined' || !(w instanceof Element)) return
    const ro = new ResizeObserver(() => setMore(moreToRight(w)))
    ro.observe(w)
    return () => ro.disconnect()
  }, [])
  useEffect(() => {
    if (!steps?.taken) return
    const w = wrap.current, tile = w?.querySelectorAll?.<HTMLElement>('.bp-ex__part')[keep?.tile?.current ?? -1]
    ;(tile?.tagName === 'BUTTON' ? tile : w)?.focus?.({ preventScroll: true })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  /** Off to another sheet, this one's place noted as it stands. */
  const leave = (go: () => void) => (e?: { currentTarget: Element }): void => {
    const w = wrap.current
    if (w) keepRef.current?.save({ left: w.scrollLeft, top: w.scrollTop })
    if (w?.querySelectorAll && e && keep?.tile) keep.tile.current = [...w.querySelectorAll('.bp-ex__part')].indexOf(e.currentTarget)
    go()
  }
  const hint = coarse && more
  const pan = useMousePan(wrap)
  const onNext = (): void => { settleLanding(); wrap.current?.scrollBy?.({ left: toNextSection(wrap.current) ?? nextStep(wrap.current), behavior: reducedRef.current ? 'auto' : 'smooth' }) }

  /* ---------- the drawings ---------- */
  const isoOpts = useMemo(() => ({ exploded: 0, floor: true, compass: ISO_COMPASS_R }), [])
  const room = phone ? ISO_ROOM.phone : ISO_ROOM.wide
  const iso = useMemo(() => isoCanvas([sx, sy, sz], room, isoOpts), [sx, sy, sz, room, isoOpts])
  const cut = useMemo(() => isoCanvas([sx, sy, sz], phone ? CUT_ROOM.phone : CUT_ROOM.wide, { floor: true }), [sx, sy, sz, phone])
  const paintIso = useCallback<Paint>((ctx, f) => {
    // The compass in the top-left corner, opposite the black sun (up and to the right); the drawing keeps clear of it.
    drawIso(ctx, view, { ...isoOpts, x: 0, y: 0, size: iso.w, height: iso.h, smokePhase: f.phase, exploded: f.exploded, ...tiles })
    const at = isoPad(iso.w, iso.h) + ISO_COMPASS_R
    drawCompass(ctx, at, at, ISO_COMPASS_R, 'iso')
  }, [view, tiles, iso, isoOpts])
  const paintCut = useCallback<Paint>((ctx, f) => drawIso(ctx, view, { x: 0, y: 0, size: cut.w, height: cut.h, smokePhase: f.phase, cutaway: true, floor: true, ...tiles }), [view, tiles, cut])

  const back = useMemo(() => turnView(view), [view])
  const isoBack = useMemo(() => isoCanvas([sx, sy, sz], room, { floor: true, compass: ISO_COMPASS_R, turned: true }), [sx, sy, sz, room])
  const paintBack = useCallback<Paint>((ctx, f) => {
    drawIso(ctx, back, { x: 0, y: 0, size: isoBack.w, height: isoBack.h, smokePhase: f.phase, floor: true, compass: ISO_COMPASS_R, turned: true, ...tiles })
    const at = isoPad(isoBack.w, isoBack.h) + ISO_COMPASS_R
    drawCompass(ctx, at, at, ISO_COMPASS_R, '-iso')
  }, [back, tiles, isoBack])
  // The room the drawings of a blueprint with several sizes keep: the largest of each over every size.
  const most = (list: ReadonlyArray<{ w: number; h: number }>, own: { w: number; h: number }): { w: number; h: number } => list.reduce((m, c) => ({ w: Math.max(m.w, c.w), h: Math.max(m.h, c.h) }), own)
  const isoRoom = useMemo(() => most(sizeViews.map((v) => isoCanvas(v.size, room, isoOpts)), iso), [sizeViews, room, isoOpts, iso])
  const isoBackRoom = useMemo(() => most(sizeViews.map((v) => isoCanvas(v.size, room, { floor: true, compass: ISO_COMPASS_R, turned: true })), isoBack), [sizeViews, room, isoBack])
  const cutRoom = useMemo(() => most(sizeViews.map((v) => isoCanvas(v.size, phone ? CUT_ROOM.phone : CUT_ROOM.wide, { floor: true })), cut), [sizeViews, phone, cut])
  const uprights = useMemo(() => {
    const { lengthwise, crosswise } = middleCuts([sx, sy, sz])
    return [{ name: 'CUT LENGTHWISE', cut: lengthwise }, { name: 'CUT CROSSWISE', cut: crosswise }]
  }, [sx, sy, sz])

  const cell = phone ? BLOCK_PX.phone : BLOCK_PX.wide
  // Every drawing's size comes from the shape alone, the same in FINDER and MAKER, so switching moves nothing.
  const side = { X: sx, Y: sy, Z: sz }
  // And the room each keeps, the biggest size's (the build's own for a blueprint of one size).
  const roomSide = { X: rx, Y: ry, Z: rz }

  const construction = constructionWords(bp.lock, bp.height, bp.game)
  const rev = revisionMark(bp.revision)
  const date = dateOf(bp.drawnAt)
  const note = bp.description.trim() || (bp.prize.reveal === 'hidden' ? 'No word about the prize. Build it and see.' : '')

  // How the prize looks in the world, when its maker shows it as it is, beside the icon its hotbar slot has (owner,
  // 2026-12-23): each only where there is one, never an empty box. A prize not
  // known has the slot's question mark alone, with no word; one with no slot of its own is shown in the world alone, or by
  // its picture where there is no such view. The other views follow, small.
  // '' is a size's picture still being drawn: its frame is kept, empty.
  const look = bp.prize.reveal === 'render' && (bp.prize.views.iso || (sizes && bp.prize.views.iso === '')) ? bp.prize.views.iso : undefined
  const looksWith = (face: PrizeFace | null | undefined): ReactNode => {
    const slot = look !== undefined && face?.kind === 'slotless' ? null : face
    return (look !== undefined || slot) && (
      <div className="bp-ex__looks">
        {look !== undefined && (
          <figure className="bp-ex__look">
            <Chamfer decorative={false}>{look ? <img className="bp-ex__pic" src={look} alt="The prize in the world" /> : <span className="bp-ex__pic" />}</Chamfer>
            <figcaption>{IN_THE_WORLD}</figcaption>
          </figure>
        )}
        {slot && (
          <figure className="bp-ex__look">
            <SlotIcon face={slot} size={LOOK_PX} />
            {slot.kind !== 'unknown' && slot.kind !== 'slotless' && <figcaption>{IN_THE_HOTBAR}</figcaption>}
          </figure>
        )}
      </div>
    )
  }
  const small = look !== undefined ? prizeViews.filter((v) => v !== 'iso') : prizeViews
  const frames = small.length > 0 && (
    <div className="bp-ex__frames">
      {small.map((v) => (
        <figure className="bp-ex__frame" key={v}>
          <Chamfer decorative={false}>{bp.prize.views[v] ? <img className="bp-ex__pic" src={bp.prize.views[v]} alt={`The prize ${VIEW_LABEL[v]}`} /> : <span className="bp-ex__pic" />}</Chamfer>
          <figcaption>{VIEW_LABEL[v]}</figcaption>
        </figure>
      ))}
    </div>
  )
  // PRIZE as a finder gets it: its name only when the maker chose to show it. "Mystery" only when the prize is kept
  // secret (the PRIZE value says "A mystery" then); otherwise a hidden name says just that.
  const finderPrize = bp.prize.reveal === 'hidden' ? (
    <>
      <div className="bp-ex__ptitle">{prizeName ?? MYSTERY_PRIZE}</div>
      {looksWith(bp.prize.slot)}
      {(!bp.prize.slot || bp.prize.slot.kind === 'unknown') && (
        <>
          <div className="bp-ex__redact" aria-hidden><i style={{ width: '86%' }} /><i style={{ width: '58%' }} /></div>
          <p className="bp-ex__ptext bp-ex__ptext--dim">Nothing more is shown. Build it and see.</p>
        </>
      )}
    </>
  ) : (
    <>
      <div className={`bp-ex__ptitle${prizeName ? '' : ' bp-ex__ptitle--hidden'}`}>{prizeName ?? NAME_HIDDEN}</div>
      {bp.prize.text && <p className="bp-ex__ptext">{bp.prize.text}</p>}
      {looksWith(bp.prize.slot)}
      {pictures && (prizeViews.length > 0 ? frames : <p className="bp-ex__ptext bp-ex__ptext--dim">{NO_PICTURES}</p>)}
    </>
  )
  // PRIZE as its maker knows it.
  const makerPrize = maker && (
    <>
      <div className="bp-ex__ptitle">{maker.prizeName?.trim() || 'Your prize'}</div>
      <p className="bp-ex__ptext bp-ex__ptext--dim">Finders see it {prizeWords(bp.prize.reveal, prizeViews.length)}.</p>
      {bp.prize.text && <p className="bp-ex__ptext">{bp.prize.text}</p>}
      {looksWith(maker.slot)}
      {frames}
    </>
  )

  // The blocks shown, with the smoke for those not: KNOWN MATERIALS' and, under it, each layer's own.
  const partsGrid = (parts: Array<[number, number]>, hidden: number, pad: number): JSX.Element => {
    return (
      <div className="bp-ex__parts">
        {parts.map(([id, n]) => {
          const kind = blockKind(id)
          if (!kind) return null
          // A crafted material's picture stands on its tint in the drawing above, so picture and colour are one thing.
          const tint = materialTint(id)
          const go = steps?.open(id), Part = go ? 'button' : 'div'
          return (
            <Part className={`bp-ex__part${go ? ' bp-ex__part--go' : ''}`} key={id} {...(go ? { type: 'button', onClick: leave(go), title: `${kind.name}'s blueprint` } : {})}>
              <Chamfer><img className={`bp-ex__tile${tint ? ' bp-ex__tile--piece' : ''}`} style={tint ? { background: tint.face, borderColor: tint.edge } : undefined} src={tileUrl(kind, 1)} alt="" /></Chamfer>
              {/* On the beacon flare's guide the unknown block is the cell that takes any block (lib/flare/flareRecipe.ts); on the Gravity Well's, any Well Core (lib/gravityWell/wellItem.ts). */}
              <span className="bp-ex__pname">{kind.id === 255 && guide ? (guide === 'well' ? 'Any Well Core' : 'Any block') : kind.name}</span>
              <span className="bp-ex__pcount">× {n}</span>
              {go && <span className="bp-ex__go" aria-hidden><DraftingCompass size={11} strokeWidth={2.5} /></span>}
            </Part>
          )
        })}
        {hidden > 0 && (
          <div className="bp-ex__part">
            <Chamfer><span className="bp-ex__smoke" /></Chamfer>
            <span className="bp-ex__pname">Still hidden</span>
            <span className="bp-ex__pcount">× {hidden}</span>
          </div>
        )}
        {Array.from({ length: pad }, (_, i) => (
          <div className="bp-ex__part bp-ex__part--pad" key={`pad-${i}`} aria-hidden>
            <Chamfer><span className="bp-ex__smoke" /></Chamfer>
            <span className="bp-ex__pname">&nbsp;</span>
            <span className="bp-ex__pcount">&nbsp;</span>
          </div>
        ))}
      </div>
    )
  }
  // KNOWN MATERIALS, in the first panel. Under a finder's counter of known materials (there while something is unknown)
  // it goes without its own heading line: the counter over it says the same, and twice under each other read as a mistake.
  const partsBox = (
    <div className="bp-ex__box bp-ex__box--parts">
      {(finderHidden === 0 || maker) && <div className="bp-ex__bh"><span>{asMaker ? 'EVERY BLOCK' : 'KNOWN MATERIALS'}</span><b>{shown} OF {total}</b></div>}
      {partsGrid(parts, hidden, pad)}
      <div className="bp-ex__btot">{total} BLOCKS IN ALL · VOLUME {sx} × {sy} × {sz}</div>
    </div>
  )
  return (
    <Stacked>
      <div className="modal modal--top bp-ex" role="dialog" aria-modal="true" aria-label={`Examine blueprint ${bp.name}`} data-as={asMaker ? 'maker' : 'finder'} data-shown={shown} onPointerDown={(e) => { e.stopPropagation(); onClose() }} onClick={(e) => e.stopPropagation()}>
        <div className="bp-ex__card" onPointerDown={(e) => e.stopPropagation()}>
          <div className="bp-ex__head">
            {steps?.back && <button type="button" className="bp-ex__back" onClick={steps.back} aria-label="Back to the blueprint before"><Undo2 size={18} strokeWidth={2.25} aria-hidden /></button>}
            <span className="bp-ex__badge"><DraftingCompass size={12} strokeWidth={2.25} aria-hidden />EXAMINE</span>
            <span className="bp-ex__headname">{bp.name}</span>
            {/* The › beside the ✕, off the sheet, so it lies over nothing; its place is kept when it goes. */}
            {coarse && <span className="bp-ex__next">{hint && <button type="button" className={`bp-ex__hint${still ? ' is-still' : ''}`} onClick={onNext} onAnimationIteration={() => { if (moved) setStill(true) }} aria-label="Move the sheet on to the right"><ChevronRight size={18} strokeWidth={2.25} aria-hidden /></button>}</span>}
            <ModalClose onClose={onClose} />
          </div>
          {sizes && (
            <div className="bp-ex__sizes">
              <div className="bp-ex__sizeshead">
                <span>{sizes.label}</span>
                {/* The keys that step through the sizes, printed where a keyboard is the way in. */}
                {!coarse && <span className="bp-ex__keys" aria-hidden><kbd>[</kbd><kbd>]</kbd></span>}
              </div>
              <div className="bp-ex__sizerow" role="radiogroup" aria-label="Size" aria-keyshortcuts="[ ]">
                {sizes.list.map((x, i) => (
                  <button key={x.key} type="button" role="radio" aria-checked={i === sizeAt} className={`bp-ex__size chamfered${i === sizeAt ? ' is-on' : ''}${x.public ? ' is-public' : ''}`} onClick={() => chooseSize(i)} title={`${x.name.charAt(0)}${x.name.slice(1).toLowerCase()}: ${x.sub.toLowerCase()}`}>
                    <img className="bp-ex__sizeart" src={x.icon} alt="" aria-hidden draggable={false} />
                    <span className="bp-ex__sizename">{x.name}</span>
                    <span className="bp-ex__sizesub">{x.sub}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
          {maker && (
            <div className="bp-ex__as" role="radiogroup" aria-label="Whose view the sheet shows">
              <button type="button" role="radio" aria-checked={!asMaker} className={`bp-ex__asbtn${asMaker ? '' : ' is-on'}`} onClick={() => setAs('finder')} title="The sheet exactly as a finder gets it"><Eye size={13} strokeWidth={2.25} aria-hidden /><b>FINDER:</b> what others see</button>
              <button type="button" role="radio" aria-checked={asMaker} className={`bp-ex__asbtn${asMaker ? ' is-on' : ''}`} onClick={() => setAs('maker')} title="Every block and the prize, as you made it"><PencilRuler size={13} strokeWidth={2.25} aria-hidden /><b>MAKER:</b> everything</button>
            </div>
          )}
          <div className={`bp-ex__wrap${pan.panning ? ' is-panning' : ''}`} ref={wrap} tabIndex={steps?.taken ? -1 : undefined} onScroll={onScroll} {...pan.handlers}
            // The player's own move ends a landing under way: from then on, where they scroll is what is kept.
            onPointerDownCapture={() => { settleLanding(); pan.handlers.onPointerDownCapture() }}
            onKeyDownCapture={() => { settleLanding(); pan.handlers.onKeyDownCapture() }}
            onWheelCapture={settleLanding}
            onTouchStartCapture={settleLanding}
          >
            <div className={`bp-ex__sheet${asMaker ? ' bp-ex__sheet--maker' : ''}`} data-mark={asMaker ? "MAKER'S VIEW · EVERY BLOCK" : undefined}>
              {/* 1. Title and settings, and KNOWN MATERIALS */}
              <section className="bp-ex__panel bp-ex__panel--title">
                <div className="bp-ex__kicker">
                  {/* The app's own wordmark (public/logo.png, as the menu shows it); its size is reserved before it loads. */}
                  <img className="bp-ex__wordmark" src="/logo.png" alt="ONOSENDAI" width={1969} height={354} decoding="async" />
                  <span>{asMaker ? "MAKER'S VIEW" : 'BLUEPRINT'}</span>
                </div>
                <div className="bp-ex__titlerow">
                  <h2 className="bp-ex__name">{bp.name}</h2>
                  {bp.mark && <ItemChip mark={bp.mark} />}
                </div>
                {bp.what && <p className="bp-ex__what">{bp.what}</p>}
                <dl className="bp-ex__settings">
                  <div><dt>MATERIALS</dt><dd>{materialsWords(finderShown, finderHidden)}</dd></div>
                  <div><dt>CONSTRUCTION</dt><dd>{bp.game ? GAME_CONSTRUCTION_SHEET : construction}</dd></div>
                  <div><dt>PRIZE</dt><dd>{prizeShort(bp.prize.reveal, !!prizeName, bp.gamePrize)}</dd></div>
                  {bp.requires && <div><dt>REQUIRES</dt><dd>{bp.requires}</dd></div>}
                </dl>
                {/* Only while something is unknown to a finder: the same in FINDER and MAKER, so switching moves nothing. */}
                {finderHidden > 0 && (
                  <div className="bp-ex__meter">
                    <div className="bp-ex__meter-l">{maker ? 'FINDERS SEE' : 'KNOWN MATERIALS'} <b>{finderShown} / {total}</b></div>
                    <div className="bp-ex__bar"><i style={{ width: `${total ? (100 * finderShown) / total : 0}%` }} /></div>
                    <div className="bp-ex__meter-n">{asMaker ? 'You see every block, as you made it.' : 'Smoke marks a block not shown yet.'}</div>
                    <div className="bp-ex__cost"><span>UNKNOWN <b>{finderHidden}</b></span><span>ANY INCORRECT BLOCK BURNS ALL <b>{total}</b> ON COMPILE</span></div>
                  </div>
                )}
                {partsBox}
                {note && <p className="bp-ex__note">{note}<span>~ {bp.game ? <GameMark /> : bp.maker}</span></p>}
                <div className="bp-ex__stamps"><div className="bp-ex__stamp"><b>REV {rev}</b><span>{bp.drawnAt ? `DRAWN ${date}` : 'DRAFT'}</span></div></div>
              </section>

              {/* 1b. Of a blueprint with several sizes: what the size chosen yields, and how it looks placed, beside the title. */}
              {sizes && (
                <section className="bp-ex__panel bp-ex__panel--size">
                  <SizeBoxes list={sizes.list} at={sizeAt} part="yields" />
                  <SizeBoxes list={sizes.list} at={sizeAt} part="placed" />
                </section>
              )}

              {/* 2. Isometric, and from the opposite corner */}
              <section className="bp-ex__panel bp-ex__panel--iso">
                <div className="bp-ex__isocol">
                  <div className="bp-ex__ph">
                    <span>ISOMETRIC VIEW</span>
                    <button type="button" className="bp-ex__replay" onClick={replay} title="Watch the layers come together again"><RotateCcw size={12} strokeWidth={2.25} aria-hidden />REPLAY</button>
                  </div>
                  <Keep on={!!sizes} box={isoRoom}>
                    <SheetCanvas w={iso.w} h={iso.h} paint={paintIso} reg={reg} explodes label={`${asMaker ? `Isometric model: all ${total} blocks, as you made it` : `Isometric model: ${shown} of ${total} blocks shown, the rest as smoke`}. Seen from behind and to the right of a player facing the sun: +X runs down to the right, +Z up to the right, the black sun beyond the build`} />
                  </Keep>
                  <div className="bp-ex__foot">1 block = 1 gibson · volume {sx} × {sy} × {sz}</div>
                </div>
                <div className="bp-ex__isocol">
                  <div className="bp-ex__ph"><span>ISOMETRIC VIEW · FROM THE OPPOSITE CORNER</span></div>
                  <Keep on={!!sizes} box={isoBackRoom}>
                    <SheetCanvas w={isoBack.w} h={isoBack.h} paint={paintBack} reg={reg} label="Isometric model from the opposite corner: +X runs up to the left, +Z down to the left, the black sun before the build" />
                  </Keep>
                </div>
              </section>

              {/* 3. The six views */}
              <section className="bp-ex__panel bp-ex__panel--views">
                <div className="bp-ex__ph"><span>SIX VIEWS · TWO ALONG EACH AXIS</span></div>
                <div className="bp-ex__vrows">
                  {AXIS_ROWS.map((r) => (
                    <div className="bp-ex__vrow" key={r.axis}>
                      <ViewLabel reg={reg} orientation={r.axis} name={r.name} dims={`${side[r.across]} ${r.across} × ${side[r.up]} ${r.up}`} caption={r.caption} />
                      <Keep on={!!sizes} box={{ w: roomSide[r.across] * cell, h: roomSide[r.up] * cell }}>
                        <AxisCanvas view={view} axis={r.axis} words={`${r.name.toLowerCase()}, ${r.caption}`} w={side[r.across] * cell} h={side[r.up] * cell} reg={reg} />
                      </Keep>
                    </div>
                  ))}
                </div>
                <div className="bp-ex__foot">Each square shows the first block met looking in: darker the deeper it sits.</div>
              </section>

              {/* 4. Every layer, from the bottom up, each with its name and which way is which on its left, before its drawing, and what it takes under it */}
              <section className="bp-ex__panel bp-ex__panel--layers">
                <div className="bp-ex__ph"><span>EVERY LAYER · FROM THE BOTTOM UP</span></div>
                <div className="bp-ex__slices">
                  {layers.map((l, y) => (
                    <div className="bp-ex__slice" key={y}>
                      <div className="bp-ex__slabel">
                        <span>LAYER Y{y}</span>
                        <Compass reg={reg} orientation="y" px={VIEW_COMPASS_PX} />
                      </div>
                      <div className="bp-ex__sbody">
                        <Keep on={!!sizes} box={{ w: rx * cell, h: rz * cell }}>
                          <SliceCanvas view={view} layer={y} w={sx * cell} h={sz * cell} hollow={hollow} reg={reg} />
                        </Keep>
                        {partsGrid(l.parts, l.hidden, l.pad)}
                      </div>
                    </div>
                  ))}
                  {/* The layers a bigger size has and this one has not: their room kept, empty, so nothing after them moves. */}
                  {spare.map(({ y, pad }) => (
                    <div className="bp-ex__slice bp-ex__slice--spare" key={`spare-${y}`} aria-hidden>
                      <div className="bp-ex__slabel"><span>LAYER Y{y}</span><span className="bp-ex__spacer" style={{ width: VIEW_COMPASS_PX, height: VIEW_COMPASS_PX }} /></div>
                      <div className="bp-ex__sbody">
                        <span className="bp-ex__spacer" style={{ width: rx * cell, height: rz * cell }} />
                        {partsGrid([], 0, pad)}
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              {/* 5. Cutaways: the front quarter, then lengthwise and crosswise through the middle */}
              <section className="bp-ex__panel bp-ex__panel--cut">
                <div className="bp-ex__ph"><span>CUTAWAY · THE INSIDE</span></div>
                <div className="bp-ex__vrows">
                  <div className="bp-ex__cutiso">
                    <span>FRONT QUARTER CUT AWAY</span>
                    <Keep on={!!sizes} box={cutRoom}>
                      <SheetCanvas w={cut.w} h={cut.h} paint={paintCut} reg={reg} label="The model with its front quarter cut away" />
                    </Keep>
                  </div>
                  {uprights.map(({ name, cut: c }) => {
                    const across = c.seen === 'x' ? 'Z' : 'X'
                    return (
                      <div className="bp-ex__vrow" key={name}>
                        <ViewLabel reg={reg} orientation={c.seen} name={name} dims={`${side[across]} ${across} × ${sy} Y`} caption={`at ${c.seen.toUpperCase()}${c.at} · ${c.seen === 'x' ? '+Z on the right' : 'X right'} · Y up`} />
                        <Keep on={!!sizes} box={{ w: roomSide[across] * cell, h: ry * cell }}>
                          <CutCanvas view={view} cut={c} name={name} w={side[across] * cell} h={sy * cell} hollow={hollow} reg={reg} />
                        </Keep>
                      </div>
                    )
                  })}
                </div>
                {hollow.size > 0 && <div className="bp-ex__foot"><i className="bp-ex__hollow" aria-hidden />A hollow sealed inside the build: {hollow.size} empty cell{hollow.size === 1 ? '' : 's'}.</div>}
              </section>

              {/* 6. The prize */}
              <section className="bp-ex__panel bp-ex__panel--prize">
                <div className="bp-ex__box">
                  <div className="bp-ex__bh"><span>PRIZE</span><b>{prizeShort(bp.prize.reveal, !!prizeName, bp.gamePrize)}</b></div>
                  {makerPrize ? (
                    // Both laid out in one cell, the one not shown hidden, so the box keeps its height.
                    <div className="bp-ex__pstack">
                      <div className={asMaker ? 'is-off' : undefined} aria-hidden={asMaker || undefined}>{finderPrize}</div>
                      <div className={asMaker ? undefined : 'is-off'} aria-hidden={!asMaker || undefined}>{makerPrize}</div>
                    </div>
                  ) : finderPrize}
                </div>
              </section>

              {/* 7. Title block */}
              <section className="bp-ex__panel bp-ex__panel--tb">
                <div className="bp-ex__scale" aria-label="Scale: 1 block is 1 gibson">
                  <div className="bp-ex__sbar"><i /><i /><i /><i /><i /></div>
                  <div className="bp-ex__snum"><span>0</span><span>1</span><span>2</span><span>3</span><span>4</span><span>5</span></div>
                  <div className="bp-ex__sl">GIBSONS · 1 BLOCK = 1 GIBSON</div>
                </div>
                <div className="bp-ex__tblock">
                  <div className="bp-ex__tbtitle">
                    <span>TITLE</span><b>{bp.name}</b>
                    <svg viewBox="0 0 26 28" className="bp-ex__logo" aria-hidden><path d="M13 1L25 7V21L13 27L1 21V7Z M1 7L13 13L25 7M13 13V27" fill="none" stroke="currentColor" strokeWidth="1.3" /></svg>
                  </div>
                  <div className="bp-ex__tbgrid">
                    <div><span>DRAWN BY</span>{bp.game ? <GameMark /> : bp.maker}</div>
                    <div><span>DATE</span>{date}</div>
                    <div><span>SHEET</span>1 OF 1</div>
                    <div><span>CONSTRUCTION</span>{constructionShort(bp.lock, bp.height, bp.game)}</div>
                    <div><span>VOLUME</span>{sx} × {sy} × {sz}</div>
                    <div><span>REVISION</span>{rev}</div>
                  </div>
                </div>
              </section>
            </div>
          </div>
        </div>
      </div>
    </Stacked>
  )
}

const COARSE_QUERY = '(pointer: coarse)'
const PHONE_QUERY = '(max-width: 520px)'
function phoneNow(): boolean {
  try { return typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia(PHONE_QUERY).matches } catch { return false }
}
/** Whether the screen's main pointer is a finger now. */
function coarseNow(): boolean {
  try { return typeof window !== 'undefined' && window.matchMedia(COARSE_QUERY).matches } catch { return false }
}

/** The strip's scroll box, as the › reads it. */
type Strip = Pick<HTMLElement, 'scrollLeft' | 'clientWidth' | 'scrollWidth'>

/** True while the strip has more past its right edge (a strip not laid out yet counts as having more). */
export function moreToRight(w: Strip): boolean {
  if (!(w.scrollWidth > 0) || !(w.clientWidth > 0)) return true
  return w.scrollLeft + w.clientWidth < w.scrollWidth - 8
}

/** How far one press of the › moves the strip: most of a screen, so the panel cut at the edge comes fully in. */
export function nextStep(w: Strip): number {
  return Math.max(160, Math.round((w.clientWidth || 0) * 0.8))
}

/** How far the strip is from the start of the next section past its left edge; null when there is none. */
export function toNextSection(w: Pick<HTMLElement, 'getBoundingClientRect'> & Partial<Pick<HTMLElement, 'querySelectorAll'>>): number | null {
  if (!w.querySelectorAll) return null
  const left = w.getBoundingClientRect().left
  for (const p of w.querySelectorAll('.bp-ex__panel')) { const d = p.getBoundingClientRect().left - left; if (d > 16) return Math.round(d) }
  return null
}

/** How far a mouse moves, CSS pixels, with its button down on the strip before it drags the strip, not clicks. */
export const PAN_SLOP_PX = 4

/** How long a kept scroll is put back while the strip grows as it opens, ms (ExamineSheet's `keep`). */
export const LANDING_MS = 3000

/** What a press on the strip needs of its event. */
type PanEvent = Pick<PointerEvent, 'pointerId' | 'pointerType' | 'button' | 'buttons' | 'clientX' | 'clientY'> & { target: EventTarget | null; currentTarget: EventTarget | null }

/** The strip's handlers for a mouse drag, and whether one is under way. */
export interface MousePan {
  panning: boolean
  handlers: {
    onPointerDownCapture: () => void
    onKeyDownCapture: () => void
    onPointerDown: (e: PanEvent) => void
    onPointerMove: (e: PanEvent) => void
    onPointerUp: (e: PanEvent) => void
    onPointerCancel: (e: PanEvent) => void
    onClickCapture: (e: { preventDefault: () => void; stopPropagation: () => void }) => void
    onDragStart: (e: { preventDefault: () => void }) => void
  }
}

/** Let go of any text a drag began to select. */
function clearSelection(): void {
  try { (typeof window !== 'undefined' ? window.getSelection?.() : null)?.removeAllRanges() } catch { /* nothing selected */ }
}

/**
 * A mouse drags the strip as a finger swipes it (owner, 2026-12-17: "I can't drag"): the sheet hides its scrollbar,
 * so without this a mouse had no way to move it sideways but a sideways wheel. A finger and a pen are the browser's
 * own (its native scroll); a press on a button is the button's, but for a block's tile, which it can be dragged by too. A drag past PAN_SLOP_PX is not a click, selects no
 * text (`panning` marks the strip for it, and what it began to select is let go), and never picks up a picture.
 */
export function useMousePan(wrap: { current: (Strip & { scrollTop: number }) | null }): MousePan {
  const drag = useRef<{ id: number; x: number; y: number; left: number; top: number; moved: boolean } | null>(null)
  const swallow = useRef(false)
  const [panning, setPanning] = useState(false)
  const end = (): void => { drag.current = null; setPanning(false) }
  return {
    panning,
    handlers: {
      // Any new press, or a key, disarms the click swallow: a drag whose click never came eats nothing later (REPLAY's Enter).
      onPointerDownCapture: () => { swallow.current = false },
      onKeyDownCapture: () => { swallow.current = false },
      onPointerDown: (e) => {
        const w = wrap.current
        if (!w || e.pointerType !== 'mouse' || e.button !== 0) return
        if ((e.target as Element | null)?.closest?.('button:not(.bp-ex__part), a, input, select, textarea')) return
        drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, left: w.scrollLeft, top: w.scrollTop, moved: false }
      },
      onPointerMove: (e) => {
        const d = drag.current
        const w = wrap.current
        if (!d || !w || e.pointerId !== d.id) return
        // The button came up where the strip never heard it (outside the window): the drag is over, and no click is owed.
        if (typeof e.buttons === 'number' && (e.buttons & 1) === 0) { swallow.current = false; end(); return }
        const dx = e.clientX - d.x
        const dy = e.clientY - d.y
        if (!d.moved) {
          if (Math.hypot(dx, dy) < PAN_SLOP_PX) return
          d.moved = true
          // Marked at once, before the selection is let go, so no frame draws a selection (React's render follows).
          ;(w as Partial<Element>).classList?.add('is-panning')
          setPanning(true)
          clearSelection()
          try { (e.currentTarget as Element | null)?.setPointerCapture?.(d.id) } catch { /* not an active pointer */ }
        }
        w.scrollLeft = d.left - dx
        w.scrollTop = d.top - dy
      },
      onPointerUp: (e) => {
        const d = drag.current
        if (!d || e.pointerId !== d.id) return
        swallow.current = d.moved
        end()
      },
      onPointerCancel: () => { swallow.current = false; end() },
      onClickCapture: (e) => {
        if (!swallow.current) return
        swallow.current = false
        e.preventDefault()
        e.stopPropagation()
      },
      // A press on a picture would lift a copy of it and cancel the pointer: the strip is what a drag moves.
      onDragStart: (e) => { e.preventDefault() },
    },
  }
}

/** A flat drawing's label: its compass, its name, its size and which way it looks. */
function ViewLabel({ reg, orientation, name, dims, caption }: { reg: Register; orientation: CompassOrientation; name: string; dims: string; caption: string }): JSX.Element {
  return (
    <div className="bp-ex__vl">
      <Compass reg={reg} orientation={orientation} px={VIEW_COMPASS_PX} />
      <b>{name}</b>
      <span className="bp-ex__vdims">{dims}</span>
      <span className="bp-ex__oh">{caption}</span>
    </div>
  )
}

/** A view along an axis, on its own canvas. */
function AxisCanvas({ view, axis, words, w, h, reg }: { view: FinderView; axis: AxisView; words: string; w: number; h: number; reg: Register }): JSX.Element {
  const paint = useCallback<Paint>((ctx, f) => drawAxisView(ctx, view, axis, { x: 0, y: 0, size: w, height: h, smokePhase: f.phase }), [view, axis, w, h])
  return <SheetCanvas w={w} h={h} paint={paint} reg={reg} label={`The build seen ${words}`} />
}

/** An upright cut through the middle, on its own canvas. */
function CutCanvas({ view, cut, name, w, h, hollow, reg }: { view: FinderView; cut: UprightCut; name: string; w: number; h: number; hollow: ReadonlySet<number>; reg: Register }): JSX.Element {
  const paint = useCallback<Paint>((ctx, f) => drawUpright(ctx, view, cut, { x: 0, y: 0, size: w, height: h, smokePhase: f.phase, hollow }), [view, cut, w, h, hollow])
  return <SheetCanvas w={w} h={h} paint={paint} reg={reg} label={`${name.charAt(0)}${name.slice(1).toLowerCase()} through the middle`} />
}

/** One layer's section, on its own canvas. */
function SliceCanvas({ view, layer, w, h, hollow, reg }: { view: FinderView; layer: number; w: number; h: number; hollow: ReadonlySet<number>; reg: Register }): JSX.Element {
  const paint = useCallback<Paint>((ctx, f) => drawSection(ctx, view, layer, { x: 0, y: 0, size: w, height: h, smokePhase: f.phase, hollow }), [view, layer, w, h, hollow])
  return <SheetCanvas w={w} h={h} paint={paint} reg={reg} label={`Layer ${layer}, seen from above`} />
}

/**
 * A drawing of a blueprint with several sizes, in the room the biggest size's takes (`box`), standing on its floor
 * and centred: switching sizes moves nothing round it. Of a blueprint of one size, the drawing alone.
 */
function Keep({ on, box, children }: { on: boolean; box: { w: number; h: number }; children: ReactNode }): JSX.Element {
  if (!on) return <>{children}</>
  return <div className="bp-ex__keep" style={{ width: box.w, height: box.h }}>{children}</div>
}

/** Every size's words in one cell, only the chosen one shown: the box is as tall as the longest, so nothing moves. */
function SizeBoxes({ list, at, part }: { list: readonly SheetSize[]; at: number; part: 'yields' | 'placed' }): JSX.Element {
  return (
    <div className={`bp-ex__sizebox bp-ex__sizebox--${part}${list[at]?.public ? ' is-public' : ''}`}>
      {list.map((x, i) => (
        <div key={x.key} className={i === at ? undefined : 'is-off'} aria-hidden={i === at ? undefined : true}>{x[part]}</div>
      ))}
    </div>
  )
}
