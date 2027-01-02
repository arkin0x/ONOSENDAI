/**
 * BlueprintTool.tsx - the BLUEPRINT tool in BUILD (design page 4.8): four
 * steps on one sheet, in the workshop's style (store/useBlueprintTool.ts).
 *
 * 1. ARRANGEMENT: CAPTURE FROM THE WORLD (aim at a build that stands alone,
 *    RECORD; the blocks stay where they are) or COMPOSE in a 16 by 16 by 16
 *    cage, a layer at a time, placing kinds without spending them. The cage
 *    is drawn from above as the game's top-down view shows it: +X to the
 *    right, +Z up, the black sun past the top edge (CYBERSPACE_V2 §11.1).
 * 2. PRIZE: a shard from the workshop or from ITEMS, and the blueprint's name.
 * 3. SETTINGS: the recipe reveal (an eye per block type, a tap on a block in
 *    the finder's preview to flip it, the random shortcut; everything starts
 *    revealed; a one-line summary), the prize reveal (hidden, description,
 *    silhouette or render, with the views facing the sun, from above, from +X or isometric, drawn
 *    now), and the lock (standard or location). SEE AS A FINDER opens EXAMINE.
 * 4. SEAL: the key, the sealed prize and the record, kept in ITEMS ›
 *    BLUEPRINTS › MINE until it is placed.
 */

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { ArrowLeft, ArrowRight, Boxes, Check, DraftingCompass, Eraser, Eye, EyeOff, Lock, MapPin, Minus, Plus, Radar, RotateCcw, ScanSearch, Stamp, Undo2 } from 'lucide-react'
import { toPayload, type ShardModel } from 'sno-core/shards'
import { useBlueprintTool, partsList, revealSummary, shownCell, type ToolPrize, type ToolStep } from '../../store/useBlueprintTool'
import { useBlueprints } from '../../store/useBlueprints'
import { useWorkshop } from '../../store/useWorkshop'
import { useInventory } from '../../store/useInventory'
import { useCyberspace } from '../../store/useCyberspace'
import { useToast, BRIEF_TOAST_MS } from '../../store/useToast'
import { enterTerrainMode } from '../../store/padMode'
import { KINDS, blockKind, blockName, isMade, type BlockKind } from '../../lib/terrain/blocks'
import { isWellCore, wellCoresOpen } from '../../lib/gravityWell/wellCore'
import { isWellItem, wellItemsOpen } from '../../lib/gravityWell/wellItem'
import { MATERIALS_RELEASED } from '../../lib/materials/released'
import { tileUrl } from '../../lib/terrain/tiles'
import { materialTint } from '../../lib/materials/materialTints'
import { MAX_SIDE, PRIZE_VIEWS_SHOWN, fullView, type PrizeReveal, type PrizeView } from '../../lib/blueprint/format'
import { blockCount } from '../../lib/blueprint/arrangement'
import { SEALED_WORDS, makeBlueprint, makeRefusal, makerSecret, publishRecord } from '../../lib/blueprint/make'
import { keyOf } from '../../lib/blueprint/keyClient'
import { neverSent } from '../../lib/blueprint/neverSent'
import { prizeImagesWhole } from '../../lib/blueprint/prizeViews'
import { Switch } from '../ui/Switch'
import { LOCK_HEIGHT_MAX } from '../../lib/blueprint/smashRun'
import { regionKeyAt } from '../../lib/shardCrypto'
import { withAuthoredConstrain } from '../../lib/walkConstrain'
import { isKeyItem } from '../../lib/inventory'
import { ModalClose } from '../ui/ModalClose'
import { ItemThumb } from '../ItemThumb'
import { MISSING_NOTE, UNPUBLISHED_LINES, publishedByMe } from '../../lib/blueprint/prizeGuard'
import { prizeModelOf } from '../../store/useShards'
import { shardRefusal } from '../../lib/hidden'
import { usePublished } from '../../store/usePublished'
import { modelEditedAt, modelRef, useNewestFirst } from '../ShardFolders'
import { useShardFolders } from '../../store/useShardFolders'
import { FolderChips, chipWhileRead, folderFilter } from '../FolderChips'
import { Stacked, useModalStack } from '../modalStack'
import { shownFace } from '../../terrain/PrizeIcon'
import type { BlueprintCard } from '../../lib/blueprint/blueprintDb'
import { BlueprintModel } from './BlueprintModel'
import { BlueprintLanding } from './BlueprintLanding'
import { constructionWords, materialsWords, prizeShort } from './ExamineSheet'
import { Examine } from './ExamineSteps'
import type { Position } from '../../lib/space'
import type { NostrEvent } from '../../lib/events'
import { TOUR_BUILDS_NOTHING, tourBuildsNothing } from '../../store/tourBuilds'
import { needWorkshop } from '../../store/workshopStorage'

const STEPS = ['ARRANGEMENT', 'PRIZE', 'SETTINGS', 'SEAL'] as const
const VIEW_WORDS: Record<PrizeView, string> = { x: 'FROM +X', y: 'FROM ABOVE', z: 'FACING THE SUN', iso: 'ISOMETRIC' }
const REVEAL_WORDS: Record<PrizeReveal, string> = { hidden: 'HIDDEN', description: 'DESCRIPTION', silhouette: 'SILHOUETTE', render: 'RENDER' }

function Swatch({ id, size = 20 }: { id: number; size?: number }): JSX.Element {
  const k = blockKind(id)
  // A crafted material's picture is clear behind and stands on its tint, as in the drawing.
  const tint = k ? materialTint(k.id) : null
  const style: CSSProperties = { width: size, height: size, backgroundColor: tint?.face ?? k?.color ?? 'transparent', ...(k ? { backgroundImage: `url(${tileUrl(k)})` } : {}) }
  return <span className={`bpt-swatch${k?.glow ? ' is-glow' : ''}${tint ? ' is-piece' : ''}`} style={style} aria-hidden />
}

/** The build cursor's place (BUILD rides the view's cursor): where a composed blueprint is built for a location lock. */
function cursorPlace(): { lo: Position; plane: number } {
  const cs = useCyberspace.getState()
  return { lo: { x: cs.cursor.x, y: cs.cursor.y, z: cs.cursor.z }, plane: cs.plane }
}

/** A region's side in plain words. */
function regionWords(h: number): string {
  return `${(2 ** h).toLocaleString()} gibsons across`
}

/** The key of the region of height h holding the whole box at `lo`, or null when the box crosses its border. */
export function lockRegionKey(lo: Position, size: readonly [number, number, number], h: number): Uint8Array | null {
  const H = BigInt(h)
  const ends = [[lo.x, lo.x + BigInt(size[0] - 1)], [lo.y, lo.y + BigInt(size[1] - 1)], [lo.z, lo.z + BigInt(size[2] - 1)]]
  if (ends.some(([a, b]) => a >> H !== b >> H)) return null
  try { return regionKeyAt(lo, h, LOCK_HEIGHT_MAX).key } catch { return null }
}

function StepBar({ step }: { step: ToolStep }): JSX.Element {
  const st = useBlueprintTool()
  const can = (i: number): boolean => i === 0 || (i === 1 && !!st.arrangement) || (i >= 2 && !!st.arrangement && !!st.prize)
  return (
    <ol className="bpt-steps">
      {STEPS.map((label, i) => (
        <li key={label}>
          <button className={`bpt-step${i === step ? ' is-on' : ''}`} disabled={!can(i)} onClick={() => st.setStep(i as ToolStep)}>
            <span className="bpt-step__n">{i + 1}</span>{label}
          </button>
        </li>
      ))}
    </ol>
  )
}

/**
 * Keeps an element on whole device pixels: its 1px grid lines then fall on
 * pixels at any screen density (1, 2 or 3), never across two. A centred box
 * can land half a pixel off; this moves it by that fraction.
 */
function usePixelSnap(): (el: HTMLElement | null) => void {
  const [el, setEl] = useState<HTMLElement | null>(null)
  useLayoutEffect(() => {
    if (!el) return
    const snap = (): void => {
      el.style.transform = ''
      // The grid's cells: as big as the room left for it allows, 14 to 20 whole pixels, so the whole step fits without
      // scrolling (owner, 2026-11-27: "beware on mobile").
      const wrap = el.parentElement
      const scroll = el.closest('.bpt-scroll')
      if (wrap && scroll) {
        const w = wrap.clientWidth - (parseFloat(getComputedStyle(wrap).paddingLeft) || 0)
        const h = scroll.getBoundingClientRect().bottom - wrap.getBoundingClientRect().top - 26 - 18 - 8
        const cell = Math.max(14, Math.min(20, Math.floor((w - 17) / 16), Math.floor((h - 17) / 16)))
        wrap.style.setProperty('--cell', `${cell}px`)
      }
      const r = el.getBoundingClientRect()
      const dpr = window.devicePixelRatio || 1
      const dx = Math.round(r.left * dpr) / dpr - r.left
      const dy = Math.round(r.top * dpr) / dpr - r.top
      if (Math.abs(dx) > 0.001 || Math.abs(dy) > 0.001) el.style.transform = `translate(${dx}px, ${dy}px)`
    }
    snap()
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(snap) : null
    ro?.observe(document.body)
    const box = el.closest('.bpt-scroll')
    if (box) ro?.observe(box)
    window.addEventListener('resize', snap)
    return () => { ro?.disconnect(); window.removeEventListener('resize', snap) }
  }, [el])
  return setEl
}

/** How long CLEAR ALL's UNDO stays: six seconds, as the BLUEPRINTS list's ARCHIVE and DELETE (BlueprintsModal UNDO_MS). */
export const CLEAR_UNDO_MS = 6000
/** A second tap this soon after CLEAR ALL turns to UNDO (or back) is the same double tap, not a new press. */
export const CLEAR_TAP_GUARD_MS = 400

/**
 * CLEAR ALL on the compose grid (owner, 2026-12-06: "the blueprint arrangement
 * screen where you place your blocks needs a clear all button"): every block
 * off the grid at once, no confirm; then UNDO in its place for six seconds,
 * which puts back the grid exactly as it was. Any edit to the grid in that
 * time lets UNDO go, so it never drops a block placed since. Off while the
 * grid is empty. One slot of one size whatever it says, so nothing moves; on
 * a phone with the big preview on, the icon alone (styles.css .bpt-clear).
 */
export function ClearAll(): JSX.Element {
  const cage = useBlueprintTool((s) => s.cage)
  // The grid as it was, and the empty grid CLEAR ALL left: once the store holds any other grid, it was edited.
  const [kept, setKept] = useState<{ was: Uint16Array; cleared: Uint16Array } | null>(null)
  const swapped = useRef(0)
  useEffect(() => {
    if (!kept) return
    const t = setTimeout(() => setKept((k) => (k === kept ? null : k)), CLEAR_UNDO_MS)
    return () => clearTimeout(t)
  }, [kept])
  useEffect(() => { setKept((k) => (k && k.cleared !== cage ? null : k)) }, [cage])
  const live = kept && kept.cleared === cage ? kept : null
  const tap = (go: () => void): void => {
    const now = Date.now()
    if (now - swapped.current < CLEAR_TAP_GUARD_MS) return
    swapped.current = now
    go()
  }
  if (live) {
    return (
      <button
        className="bpt-mini bpt-clear is-undo"
        style={{ '--undo-ms': `${CLEAR_UNDO_MS}ms` } as CSSProperties}
        onClick={() => tap(() => { useBlueprintTool.getState().set({ cage: live.was }); setKept(null) })}
        aria-label="Undo"
        title="Put every block back as it was"
      >
        <Undo2 size={14} aria-hidden /><span className="bpt-clear__words">UNDO</span>
      </button>
    )
  }
  return (
    <button
      className="bpt-mini bpt-clear"
      disabled={!cage.some((id) => id !== 0)}
      onClick={() => tap(() => { const was = useBlueprintTool.getState().clearCage(); setKept({ was, cleared: useBlueprintTool.getState().cage }) })}
      aria-label="Clear all"
      title="Take every block off the grid"
    >
      <Eraser size={14} aria-hidden /><span className="bpt-clear__words">CLEAR ALL</span>
    </button>
  )
}

/** One kind to compose with (0: ERASE): picked, it is the block in hand. */
function PaletteKind({ id, name }: { id: number; name: string }): JSX.Element {
  const on = useBlueprintTool((t) => t.brush === id)
  return <button className={`bpt-pal${on ? ' is-on' : ''}`} onClick={() => useBlueprintTool.getState().set({ brush: id })} aria-label={name} title={name}>{id ? <Swatch id={id} size={22} /> : 'ERASE'}</button>
}

/**
 * The materials, where there are any on this page (lib/materials/released.ts): KINDS has them only then. The Well Cores
 * only where they are open (lib/gravityWell/wellCore.ts wellCoresOpen): their kinds are always known, their names not.
 * The Wells likewise (lib/gravityWell/wellItem.ts wellItemsOpen).
 */
const madeHere = (): BlockKind[] => KINDS.filter((k) => isMade(k.id) && (!isWellCore(k.id) || wellCoresOpen()) && (!isWellItem(k.id) || wellItemsOpen()))

/** The blocks to compose with: ERASE and the blocks the ground gives, then the materials apart from them (owner, 2026-12-25), each kind in one group. */
export function BlockPicker(): JSX.Element {
  const made = madeHere()
  return (
    <div className="bpt-palette" role="listbox" aria-label="Block to place">
      <div className="bpt-palette__group" role="group" aria-label="Blocks">
        <PaletteKind id={0} name="Erase" />
        {KINDS.filter((k) => !isMade(k.id)).map((k) => <PaletteKind key={k.id} id={k.id} name={k.name} />)}
      </div>
      {made.length > 0 && (
        <div className="bpt-palette__group bpt-palette__group--made" role="group" aria-label="Materials">
          {made.map((k) => <PaletteKind key={k.id} id={k.id} name={k.name} />)}
        </div>
      )}
    </div>
  )
}

function Compose(): JSX.Element {
  const st = useBlueprintTool()
  const cageRef = usePixelSnap()
  const [big, setBig] = useState(false)
  const view = useMemo(() => {
    const blocks: Array<{ at: [number, number, number]; id: number }> = []
    st.cage.forEach((id, i) => { if (id) blocks.push({ at: [i % MAX_SIDE, Math.floor(i / 256), Math.floor(i / MAX_SIDE) % MAX_SIDE], id }) })
    return blocks
  }, [st.cage])
  const preview = useMemo(() => {
    if (!view.length) return null
    const xs = view.map((b) => b.at)
    const lo = [0, 1, 2].map((a) => Math.min(...xs.map((c) => c[a])))
    const hi = [0, 1, 2].map((a) => Math.max(...xs.map((c) => c[a])))
    const size: [number, number, number] = [hi[0] - lo[0] + 1, hi[1] - lo[1] + 1, hi[2] - lo[2] + 1]
    const cells = new Uint16Array(size[0] * size[1] * size[2])
    for (const b of view) cells[(b.at[0] - lo[0]) + size[0] * ((b.at[2] - lo[2]) + size[2] * (b.at[1] - lo[1]))] = b.id
    return fullView({ size, cells })
  }, [view])
  return (
    <div className="bpt-compose">
      <BlockPicker />
      <div className="bpt-layer">
        <button className="bpt-mini" onClick={() => st.set({ layer: Math.max(0, st.layer - 1) })} aria-label="Layer down"><Minus size={14} aria-hidden /></button>
        <span>LAYER Y{st.layer}</span>
        <button className="bpt-mini" onClick={() => st.set({ layer: Math.min(MAX_SIDE - 1, st.layer + 1) })} aria-label="Layer up"><Plus size={14} aria-hidden /></button>
        {/* USE THIS at the top, always in sight (owner, 2026-11-27: "use this button should be on top"). */}
        <button className="bpt-go bpt-layer__go" disabled={!view.length} onClick={() => { const why = st.takeCage(cursorPlace()); if (why) st.set({ error: why }) }}>USE THIS <ArrowRight size={14} aria-hidden /></button>
      </div>
      {/* The preview and the block in hand in a column left of the grid on wider screens, a row over it on a phone; the
          grid takes the rest, its cells sized to fit (usePixelSnap), so nothing needs a scroll. */}
      <div className="bpt-compose__main">
        <div className={`bpt-compose__side${big ? ' has-big' : ''}`}>
          {preview
            ? <button type="button" className={`bpt-compose__preview${big ? ' is-big' : ''}`} onClick={() => setBig((b) => !b)} aria-label={big ? 'Make the preview small' : 'Make the preview bigger'} aria-pressed={big}><BlueprintModel view={preview} size={200} /></button>
            // The empty slot keeps the size chosen (big or not), so the row never shrinks when the grid empties: CLEAR
            // ALL's UNDO stays under the finger that cleared.
            : <span className={`bpt-compose__preview is-empty${big ? ' is-big' : ''}`} aria-hidden />}
          <span className="bpt-layer__brush">{st.brush ? blockName(st.brush) : 'Erase'}</span>
          <ClearAll />
        </div>
        <div className="bpt-cage-wrap">
          <span className="bpt-cage__axis bpt-cage__axis--x">+X →</span>
          <span className="bpt-cage__axis bpt-cage__axis--z">↑<br />+Z</span>
          <div ref={cageRef} className="bpt-cage" role="grid" aria-label={`Layer Y${st.layer}, seen from above`}>
            {Array.from({ length: MAX_SIDE * MAX_SIDE }, (_, n) => {
              // +Z up: the top row is z 15, the black sun past the top edge.
              const x = n % MAX_SIDE, z = MAX_SIDE - 1 - Math.floor(n / MAX_SIDE)
              const id = st.cage[x + MAX_SIDE * z + 256 * st.layer]
              const below = st.layer > 0 ? st.cage[x + MAX_SIDE * z + 256 * (st.layer - 1)] : 0
              return (
                <button key={n} className={`bpt-cell${id ? ' is-full' : below ? ' is-below' : ''}`} onClick={() => st.paint(x, z)} aria-label={`x ${x}, z ${z}${id ? `: ${blockName(id)}` : ''}`}>
                  {id ? <Swatch id={id} size={14} /> : null}
                </button>
              )
            })}
          </div>
          <span className="bpt-cage__sun" aria-label="The black sun lies along +Z" />
        </div>
      </div>
    </div>
  )
}

function ArrangementStep(): JSX.Element {
  const st = useBlueprintTool()
  if (st.composing) return <Compose />
  return (
    <div className="bpt-body">
      {st.arrangement && (
        <div className="bpt-have">
          <BlueprintModel view={fullView(st.arrangement)} size={120} />
          <span>{blockCount(st.arrangement)} blocks, a box {st.arrangement.size[0]} by {st.arrangement.size[1]} by {st.arrangement.size[2]}</span>
        </div>
      )}
      <button className="bpt-choice" onClick={() => { st.set({ capturing: true, open: false }); if (!enterTerrainMode()) st.set({ capturing: false, open: true, error: 'Capture cannot start here right now.' }) }}>
        <Radar size={22} strokeWidth={1.75} aria-hidden />
        <span><b>CAPTURE FROM THE WORLD</b><small>Aim at an air gapped build and press RECORD.</small></span>
      </button>
      <button className="bpt-choice" onClick={() => st.set({ composing: true })}>
        <Boxes size={22} strokeWidth={1.75} aria-hidden />
        <span><b>COMPOSE ON A GRID</b><small>A 16x16x16 grid, one layer at a time.</small></span>
      </button>
      {st.arrangement && <button className="bpt-go" onClick={() => st.setStep(1)}>NEXT <ArrowRight size={14} aria-hidden /></button>}
    </div>
  )
}

/**
 * One prize tile: an 80px chamfered thumbnail, its name and status under it
 * in a slot of fixed height (styles.css .bpt-tile__status), so every tile
 * lines up and choosing one never grows it. The tile is itself the button:
 * one tap makes it the prize. `note` shows under "Prize" once chosen, a line
 * each (lib/blueprint/prizeGuard.ts UNPUBLISHED_LINES), and is read out with
 * the tile's name whether chosen or not.
 */
function PrizeTile({ shard, chosen, status, note, choose }: { shard: ShardModel; chosen: boolean; status: string; note?: readonly string[]; choose: () => void }): JSX.Element {
  const name = shard.name || 'object'
  return (
    <li className={`bpt-tile${chosen ? ' is-on' : ''}`}>
      <button className="bpt-tile__hit" onClick={choose} aria-pressed={chosen} aria-label={note ? `${name}: use as prize. ${note.join(' ')}` : `${name}: use as prize`}>
        <ItemThumb type="shard" shard={shard} size={80} lazy />
        <span className="bpt-tile__name">{name}</span>
        <span className="bpt-tile__status">
          {chosen
            ? <><span className="bpt-tile__line"><Check size={11} strokeWidth={2.5} aria-hidden />Prize</span>{note?.map((line) => <span key={line} className="bpt-tile__note">{line}</span>)}</>
            : status}
        </span>
      </button>
    </li>
  )
}

function PrizeStep(): JSX.Element {
  const st = useBlueprintTool()
  const workshop = useWorkshop((s) => s.shards)
  // The library is read when something shows it (boot.tsx).
  useEffect(() => { needWorkshop() }, [])
  const newest: ShardModel[] = useNewestFirst(workshop, modelRef, modelEditedAt)
  const items = useInventory((s) => s.items)
  const ledger = usePublished((s) => s.ledger)
  const tree = useShardFolders((s) => s.tree)
  // Kept in the tool's state while it is open: a step back finds the folder it was in.
  const chosenFolder = st.prizeFolder
  const setFolder = (f: string | null): void => st.set({ prizeFolder: f })
  // A chip filters nothing while the folders are not read (hud/FolderChips.tsx).
  const folder = chipWhileRead(useShardFolders((s) => s.storage), chosenFolder)
  const loot = useMemo(() => Object.values(items).filter((i) => i.type === 'shard' && i.shard && !i.cleared && !i.archived && !isKeyItem(i)), [items])
  const me = useCyberspace((s) => s.identity.pubkey)
  // A read-only filter by the workshop's folders (hud/FolderChips.tsx): no folder is made, renamed, moved or deleted here.
  const shown = useMemo(() => { const within = folderFilter(tree, folder); return folder ? newest.filter((s) => within(modelRef(s))) : newest }, [newest, tree, folder])
  const choose = (shard: ShardModel, from: 'workshop' | 'items'): void => st.set({ prize: { name: shard.name || 'object', shard, from }, title: st.title || '' })
  return (
    <div className="bpt-body">
      <h3 className="bpt-h">FROM THE WORKSHOP</h3>
      <FolderChips value={chosenFolder} onChange={setFolder} />
      {shown.length ? (
        <ul className="bpt-tiles">
          {shown.map((s) => {
            // Every object may be the prize, one tap (owner, 2026-11-30): one never published says so once chosen, and nothing more.
            const published = publishedByMe(s, me, ledger)
            return <PrizeTile key={s.id} shard={s} chosen={st.prize?.shard === s} status={published ? 'Published' : 'Not published'} note={published ? undefined : UNPUBLISHED_LINES} choose={() => choose(s, 'workshop')} />
          })}
        </ul>
      ) : <p className="bpt-empty">{newest.length ? 'Nothing in this folder.' : 'No models yet. Make one in the workshop.'}</p>}
      <h3 className="bpt-h">FROM ITEMS</h3>
      {loot.length ? (
        <ul className="bpt-tiles">
          {loot.map((i) => <PrizeTile key={i.rowKey} shard={i.shard!} chosen={st.prize?.shard === i.shard} status="From ITEMS" choose={() => choose(i.shard!, 'items')} />)}
        </ul>
      ) : <p className="bpt-empty">No shards in ITEMS yet.</p>}
      <button className="bpt-go" disabled={!st.prize} onClick={() => st.setStep(2)}>NEXT <ArrowRight size={14} aria-hidden /></button>
    </div>
  )
}

function SettingsStep({ onExamine }: { onExamine: () => void }): JSX.Element {
  const st = useBlueprintTool()
  const a = st.arrangement!
  const parts = partsList(st)
  const view = fullView(a, (i) => shownCell(st, i))
  // Up to 2^12 steps of work: made only when the place, the box or the size changes.
  const lockKey = useMemo(() => (st.lock === 'location' && st.place ? lockRegionKey(st.place.lo, a.size, st.height) : null), [st.lock, st.place, a.size, st.height])
  return (
    <div className="bpt-body">
      <h3 className="bpt-h">1 · HOW MUCH OF THE RECIPE SHOWS</h3>
      <div className="bpt-reveal">
        <div className="bpt-reveal__preview">
          <BlueprintModel view={view} size={150} onCellTap={(i) => st.flip(i)} label="What finders will see" />
          <small>Tap a block to flip it</small>
        </div>
        <ul className="bpt-parts">
          {parts.map((p) => {
            const off = p.shown === 0
            return (
              <li key={p.id} className="bpt-part">
                <Swatch id={p.id} />
                <span className="bpt-part__name">{blockName(p.id)}</span>
                <span className="bpt-part__n">{p.shown === p.count ? p.count : `${p.shown} of ${p.count} shown`}</span>
                <button className={`bpt-eye${off ? ' is-off' : ''}`} onClick={() => st.toggleType(p.id)} aria-label={`${off ? 'Reveal' : 'Hide'} every ${blockName(p.id)}`} aria-pressed={!off}>{off ? <EyeOff size={16} aria-hidden /> : <Eye size={16} aria-hidden />}</button>
              </li>
            )
          })}
        </ul>
      </div>
      <label className="bpt-slider">
        <span>Reveal about {st.randomPct}% at random</span>
        <input type="range" min={0} max={100} step={5} value={st.randomPct} onChange={(e) => st.set({ randomPct: Number(e.target.value) })} />
      </label>
      <p className="bpt-summary">{revealSummary(parts)}</p>
      <button className="bpt-mini bpt-reset" onClick={() => st.reset()}><RotateCcw size={13} aria-hidden />RESET</button>

      <h3 className="bpt-h">2 · HOW MUCH OF THE PRIZE SHOWS</h3>
      <div className="bpt-seg" role="radiogroup">
        {(Object.keys(REVEAL_WORDS) as PrizeReveal[]).map((r) => (
          <button key={r} role="radio" aria-checked={st.reveal === r} className={st.reveal === r ? 'is-on' : ''} onClick={() => st.set({ reveal: r, ...((r === 'silhouette' || r === 'render') && st.views.size === 0 ? { views: new Set<PrizeView>(['iso']) } : {}) })}>{REVEAL_WORDS[r]}</button>
        ))}
      </div>
      {(st.reveal === 'silhouette' || st.reveal === 'render') && (
        <div className="bpt-seg bpt-seg--views">
          {PRIZE_VIEWS_SHOWN.map((v) => (
            <button key={v} aria-pressed={st.views.has(v)} className={st.views.has(v) ? 'is-on' : ''} onClick={() => { const n = new Set(st.views); if (n.has(v)) { if (n.size > 1) n.delete(v) } else n.add(v); st.set({ views: n }) }} title={st.views.has(v) && st.views.size === 1 ? 'At least one view is shown' : undefined}>{VIEW_WORDS[v]}</button>
          ))}
        </div>
      )}
      {st.reveal !== 'hidden' && (
        <textarea className="bpt-text" value={st.text} maxLength={280} rows={2} placeholder={st.reveal === 'description' ? 'A line or two about the prize' : 'A hint about the prize (optional)'} onChange={(e) => st.set({ text: e.target.value })} />
      )}
      {/* The prize's own name is part of what the maker reveals: off unless chosen. */}
      <label className="bpt-switch">
        <span><b>Show the prize's name</b><small>{st.showName && st.prize ? `Finders see "${st.prize.name}".` : 'Name hidden.'}</small></span>
        <Switch checked={st.showName} onCheckedChange={(on) => st.set({ showName: on })} aria-label="Show the prize's name" />
      </label>

      <h3 className="bpt-h">3 · WHAT LOCKS IT</h3>
      <div className="bpt-seg" role="radiogroup">
        <button role="radio" aria-checked={st.lock === 'standard'} className={st.lock === 'standard' ? 'is-on' : ''} onClick={() => st.set({ lock: 'standard' })}><Lock size={13} aria-hidden />STANDARD</button>
        <button role="radio" aria-checked={st.lock === 'location'} className={st.lock === 'location' ? 'is-on' : ''} onClick={() => st.set({ lock: 'location' })}><MapPin size={13} aria-hidden />LOCATION</button>
      </div>
      <p className="bpt-note">{st.lock === 'standard' ? 'Builds anywhere.' : lockKey ? `Builds only in this region, ${regionWords(st.height)}.` : 'Crosses a region border: choose a larger region.'}</p>
      {st.lock === 'location' && (
        <div className="bpt-layer">
          <button className="bpt-mini" onClick={() => st.set({ height: Math.max(1, st.height - 1) })} aria-label="Smaller region"><Minus size={14} aria-hidden /></button>
          <span>REGION {regionWords(st.height).toUpperCase()}</span>
          <button className="bpt-mini" onClick={() => st.set({ height: Math.min(LOCK_HEIGHT_MAX, st.height + 1) })} aria-label="Larger region"><Plus size={14} aria-hidden /></button>
        </div>
      )}
      <div className="bpt-row">
        <button className="bpt-mini" onClick={onExamine}><ScanSearch size={14} aria-hidden />SEE AS A FINDER</button>
        <button className="bpt-go" onClick={() => st.setStep(3)}>NEXT <ArrowRight size={14} aria-hidden /></button>
      </div>
    </div>
  )
}

/** Where the shard just sealed is kept here, for its blueprint's icon (blueprintDb.ts prizeFrom); nothing when it is not found. */
function prizeFromOf(p: ToolPrize): Pick<BlueprintCard, 'prizeFrom'> {
  if (p.from === 'workshop') return { prizeFrom: { kind: 'shard', id: p.shard.id } }
  const item = Object.entries(useInventory.getState().items).find(([, it]) => it.shard?.id === p.shard.id)
  return item ? { prizeFrom: { kind: 'item', id: item[0] } } : {}
}

function SealStep(): JSX.Element {
  const st = useBlueprintTool()
  const a = st.arrangement!
  const parts = partsList(st)
  const me = useCyberspace((s) => s.identity.pubkey)
  // Placed pieces it can neither carry nor point finders to: said before SEAL, calmly; it seals anyway.
  const missing = useMemo(() => { try { return st.prize ? prizeModelOf(st.prize.shard, me).missing : 0 } catch { return 0 } }, [st.prize, me])
  const seal = async (): Promise<void> => {
    if (!st.prize || st.sealing) return
    // The tour builds nothing (store/tourBuilds.ts).
    if (tourBuildsNothing()) { st.set({ error: TOUR_BUILDS_NOTHING }); return }
    // The pieces it places from your workshop go inside it, as a chest carries them, so a finder gets the whole object;
    // then the format's own check, as a chest's (useShards chestShardRefusal). The record's size is make.ts's.
    let whole: ShardModel
    try { whole = prizeModelOf(st.prize.shard, useCyberspace.getState().identity.pubkey).model } catch { st.set({ error: 'The prize could not be packed with its pieces.' }); return }
    const bad = shardRefusal(whole)
    if (bad) { st.set({ error: bad }); return }
    st.set({ sealing: true, error: null })
    // The pictures are drawn now, with every piece the prize places, and kept in the record (DECK-0010 §5.3).
    const flat = st.reveal === 'silhouette' || st.reveal === 'render'
    const views = flat ? await prizeImagesWhole(st.prize.shard, st.reveal as 'silhouette' | 'render', [...st.views]) : undefined
    st.set({ sealing: false })
    if (flat && !Object.keys(views ?? {}).length) { st.set({ error: 'The prize pictures could not be drawn. Try again, or choose another view.' }); return }
    const regionKey = st.lock === 'location' && st.place ? lockRegionKey(st.place.lo, a.size, st.height) : null
    const why = makeRefusal({ arrangement: a, reveal: st.reveal, text: st.text, views, lock: st.lock, height: st.height, regionKey })
    if (why) { st.set({ error: why }); return }
    st.set({ sealing: true, error: null })
    try {
      const made = await makeBlueprint({
        arrangement: a, shown: (i) => shownCell(st, i), title: st.title, prize: { type: 'sno', payload: toPayload(withAuthoredConstrain(whole)) as unknown as Record<string, unknown> },
        reveal: st.reveal, text: st.text, views, lock: st.lock, height: st.height, regionKey, prizeName: st.showName ? st.prize.name : null,
      }, (t) => useCyberspace.getState().signEvent(t))
      if ('refused' in made) { st.set({ sealing: false, error: made.refused }); return }
      const card = useBlueprints.getState().addMade({ lookup: made.lookup, record: made.record as NostrEvent, secret: makerSecret(a, made.key), prizeKind: 'sno', ...prizeFromOf(st.prize) })
      // LIVE, the record goes to the relays too, so a smash anywhere finds it.
      // One that uses a material stays here where materials are not released, and one on the never-sent list always does:
      // locked to a place it has another lookup, so it is known by the one its blocks have without the lock.
      const kept = neverSent(made.lookup) || (st.lock === 'location' && neverSent((await keyOf(a)).lookup))
      const withheld = kept || (!MATERIALS_RELEASED && a.cells.some(isMade))
      const went = withheld ? 'withheld' : await publishRecord(made.record, useCyberspace.getState().live)
      // Kept on the card, so its DELETE can say whether this is the only copy (BlueprintsModal blueprintDeleteWarning).
      useBlueprints.getState().markPublished(card.rowKey, went === 'sent')
      st.set({ sealing: false })
      useToast.getState().show({ label: 'BLUEPRINT', meta: SEALED_WORDS[went], mark: 'build', ms: BRIEF_TOAST_MS })
      // Back to the list, the new one first and marked NEW, so DEPLOY is one tap away (owner, 2026-11-27).
      useBlueprintTool.getState().sealed(card.rowKey)
    } catch {
      st.set({ sealing: false, error: 'The signer did not sign it. Try again.' })
    }
  }
  return (
    <div className="bpt-body">
      {/* The blueprint's own name: what cards, rows and the sheet's title show. The prize's name is a separate choice (SETTINGS). */}
      <label className="bpt-field">
        <span>BLUEPRINT NAME</span>
        <input value={st.title} maxLength={64} placeholder="blueprint" onChange={(e) => st.set({ title: e.target.value })} />
      </label>
      <div className="bpt-have">
        <BlueprintModel view={fullView(a, (i) => shownCell(st, i))} size={120} />
        <span>
          <b>{st.title.trim() || 'blueprint'}</b><br />
          <span className="bpt-sum__k">MATERIALS</span> {materialsWords(parts.reduce((n, p) => n + p.shown, 0), parts.reduce((n, p) => n + p.count - p.shown, 0))}<br />
          <span className="bpt-sum__k">CONSTRUCTION</span> {constructionWords(st.lock, st.lock === 'location' ? st.height : undefined)}<br />
          <span className="bpt-sum__k">PRIZE</span> {prizeShort(st.reveal, st.showName)} ({st.prize?.name ?? 'no prize yet'}, seen only by you here)<br />
          {/* Sealed and shared, its name and what finders see can show on Cyberspace TV (the owner ruled A, 2026-11-28); never the prize. */}
          <span className="bpt-sum__k">TV</span> Can show on Cyberspace TV.
        </span>
      </div>
      {missing > 0 && <p className="bpt-note">{MISSING_NOTE}</p>}
      <button className="bpt-go bpt-go--seal" disabled={st.sealing} onClick={() => { void seal() }}><Stamp size={15} aria-hidden />{st.sealing ? 'SEALING' : 'SEAL'}</button>
    </div>
  )
}

/** The BLUEPRINT tool's sheet. */
export function BlueprintTool(): JSX.Element | null {
  const st = useBlueprintTool()
  const [examine, setExamine] = useState(false)
  // SEE AS A FINDER draws the chosen views now, from the chosen prize, exactly as SEAL will keep them.
  const [preview, setPreview] = useState<Partial<Record<PrizeView, string>>>({})
  useEffect(() => {
    let live = true
    setPreview({})
    const flat = st.reveal === 'silhouette' || st.reveal === 'render'
    if (examine && flat && st.prize) void prizeImagesWhole(st.prize.shard, st.reveal as 'silhouette' | 'render', [...st.views]).then((v) => { if (live) setPreview(v) })
    return () => { live = false }
  }, [examine, st.reveal, st.views, st.prize])
  const close = (): void => st.close()
  useModalStack(st.open, close)
  if (!st.open) return null
  const a = st.arrangement
  return (
    <Stacked>
      <div className="modal bpt" role="dialog" aria-modal="true" aria-label="Blueprint" onPointerDown={close}>
        <div className="modal__card bpt-card" onPointerDown={(e) => e.stopPropagation()}>
          <div className="bpt-head">
            <DraftingCompass size={16} strokeWidth={2} aria-hidden />
            <h2>BLUEPRINT</h2>
            {st.view === 'make' && <button className="bpt-mini" onClick={() => (st.step > 0 ? st.setStep((st.step - 1) as ToolStep) : st.set({ view: 'list', error: null }))} aria-label="Back"><ArrowLeft size={14} aria-hidden /></button>}
            <ModalClose onClose={close} />
          </div>
          {st.view === 'make' && <StepBar step={st.step} />}
          <div className="bpt-error" role="status">{st.error ?? ''}</div>
          <div className="bpt-scroll">
            {st.view === 'list' && <BlueprintLanding onCreate={st.createNew} freshRowKey={st.freshRowKey} />}
            {st.view === 'make' && st.step === 0 && <ArrangementStep />}
            {st.view === 'make' && st.step === 1 && <PrizeStep />}
            {st.view === 'make' && st.step === 2 && a && <SettingsStep onExamine={() => setExamine(true)} />}
            {st.view === 'make' && st.step === 3 && a && <SealStep />}
          </div>
        </div>
      </div>
      {examine && a && (
        <Examine
          bp={{ name: st.title.trim() || 'blueprint', maker: 'you', description: st.text, view: fullView(a, (i) => shownCell(st, i)), prize: { reveal: st.reveal, text: st.text || undefined, views: preview, name: st.showName ? st.prize?.name ?? null : null, slot: shownFace(st.reveal, preview) }, lock: st.lock, height: st.lock === 'location' ? st.height : undefined }}
          onClose={() => setExamine(false)}
        />
      )}
    </Stacked>
  )
}
