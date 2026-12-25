/**
 * SavedChunks.tsx - SAVED: the chunks and the places you starred, one sheet
 * from either star (owner, 2026-12-03: "maybe it brings up the saved chunks
 * model and this model does double duty as a saved coordinate model as
 * well"). On top, in a band of their own, SAVE THIS CHUNK and SAVE THIS COORD
 * side by side for where you are; under it, apart, the two tabs, CHUNKS and
 * PLACES, standing on the list they switch (owner, 2026-12-19: "the buttons
 * and tabs in a quad layout just doesn't work in my brain"; the saves are
 * blocks in a dark band, the tabs words on a rule, at the left). It opens on PLACES when you
 * are on a saved place, else on CHUNKS (terrain/savedChunksUi.ts). T opens
 * and closes it, as G + Space and MAIN's star do. PLACES and the two saves
 * are terrain/SavedPlaces.tsx. Below, CHUNKS:
 *
 * SAVED CHUNKS: the chunks you starred, and each one's
 * card and whereabouts (owner, 2026-11-28: "you can star a survey card and
 * keep it in the mining panel in a button that triggers a modal that shows all
 * your saved chunks and then you can view the chunk and it'll show you where
 * it's at and then you can navigate to it or set it as a waypoint or set it as
 * a heads-up display target").
 *
 * THE LIST. One row per saved chunk, newest starred first, each the same
 * height: its best find's block, its name (your note, else its finds:
 * "Glowcore ×2, Cinderrock ×40"), its finds or ground under that, the date you
 * starred it, and on the right an arrow and how many chunks away it is, the
 * arrow on a compass with the way you look at the top: ahead points up, to
 * your right points right. It follows the live camera (scene/Scene.tsx
 * CameraShare, lib/cameraPose.ts), so turning the view turns the arrows
 * with nothing else moved (owner, 2026-12-01: the arrow "seems to be
 * assuming I'm facing the black sun and doesnt account for where im
 * actually looking"). The chunk being guided to wears a gold beacon; the
 * chunk you are in wears the gold outline (owner, 2026-12-03). A row just
 * removed stays where it was, as one line with UNDO, for a while. Each row
 * carries TARGET, GLYPH and VIEW on its right, in that order (GLYPH shows and
 * hides its six glyphs in a strip under the row, terrain/SavedGlyph.tsx; owner,
 * 2026-12-19), TARGET and VIEW the same two as in its
 * view, with the same words and icons (owner, 2026-12-03; PLOT gone,
 * 2026-12-06: VIEW, then hold HOP HERE, is the way there; terrain/savedActs.ts
 * says what each does). On a phone they stand in a short row of their own
 * under the row, equally wide, one piece with it (owner, 2026-12-06;
 * styles.css, the 480px query).
 *
 * THE VIEW, a tap on a row. Where it is: near which block of the hyperspace
 * line (owner, 2026-12-21: 'put "near block X" right below the "where it is"
 * line. tapping that should open the hyperspace chip to that block'; then, of
 * the space beside the map over the big words, 2026-12-22: "can we move the
 * block link thing here instead?"), the
 * station of the chunk's centre as the View panel's STATION finds one
 * (hud/useNearStation.ts); then the distance in chunks and gibsons,
 * the way from where you look, the height above or below you, and a small
 * top-down locator with the way you look at the top, you in the middle, the
 * chunk as a gold star (at the rim, pointing out, when it is further than
 * the map) and the black sun on the rim where it lies. Then the actions
 * (owner, 2026-12-03: the detail screen's buttons brought to "the
 * TARGET/VIEW/PLOT convention"; PLOT gone, 2026-12-06):
 *   - TARGET and VIEW, in that order, one row, as on the list's rows:
 *     TARGET is the marker on screen with the distance, pinned to the
 *     screen's edge when the chunk is off screen (hud/Targets.tsx; it was HUD
 *     TARGET); VIEW is VIEW there with the cursor on the chunk's centre and
 *     HOP HERE ready, held to go there. Nothing is signed or paid.
 *   - SET WAYPOINT, below them: the gold beacon over the chunk in the world
 *     (scene/StarredChunkMarks.tsx), a thing of its own (owner, 2026-12-03:
 *     "the Set Waypoint feature is cool for a chunk").
 *     The waypoint and the target are each on or off by themselves, for one
 *     saved chunk at a time: picking another moves them to it.
 *   - RENAME: your note, in place of the name, in a field of the same height.
 *   - REMOVE: off the list at once, with UNDO in its place for a while; never
 *     a removal without a way back.
 * Then its saved card, drawn with the survey card's own parts (SurveyCard.tsx)
 * from the snapshot kept with the star, counted again each time you are there.
 *
 * Stacked (hud/modalStack.tsx): the shared ✕, a tap outside or Esc close it;
 * from a chunk's view, Esc and BACK go back to the list.
 *
 * The look is the survey card's field card: warm dark earth, amber ink, the
 * chamfered frame. The locator is drawn from the round radar insets of sci-fi
 * HUDs (Elite Dangerous' scanner, the mini-maps of Xaero's and JourneyMap
 * with their waypoint beams), in the card's own copper and gold.
 */

import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { ChevronLeft, Check, Crosshair, Eye, MapPin, Navigation2, Pencil, RadioTower, ScrollText, SquareAsterisk, Star, Trash2, Undo2, X, Zap } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { Plane } from 'cyberspace-core'
import { ModalClose } from '../hud/ui/ModalClose'
import { Chamfer } from '../hud/ui/Chamfer'
import { Stacked, useModalStack } from '../hud/modalStack'
import { useCyberspace, ownStand } from '../store/useCyberspace'
import {
  expireUndo, nudgeStarred, renameChunk, setHudTarget, setWaypoint, undoRemove, unstarChunk, useStarredChunks, type ChunkGuide,
} from '../store/starredChunks'
import { MAX_NOTE, type StarEntry } from '../lib/starredChunksRecord'
import { parseChunkKey } from '../lib/terrain/coords'
import { hardnessScale } from '../lib/terrain/assay'
import {
  autoLabel, cardOfSnapshot, chunkCentre, chunkName, chunkWords, gibsonWords, groundOf, locatorPoint, rimPoint, savedDate, sunBearing, topFinds, whereIs, type Facing, type Where,
} from '../lib/terrain/starredChunk'
import { viewHeading } from '../lib/direction'
import { cameraPose } from '../lib/cameraPose'
import { stampDate } from './surveyCardState'
import { Core, HardnessRow, Row, Section, tallyLine } from './SurveyCard'
import { Swatch } from './Swatch'
import { backToList, closeSavedChunks, showSavedTab, useSavedChunksUi, type SavedTab } from './savedChunksUi'
import { PlacesList, SaveHere } from './SavedPlaces'
import { useHere } from './savedHere'
import { GlyphStrip, chunkGlyphUrl, closeGlyphs, pressGlyphChunk, useGlyph } from './SavedGlyph'
import { openBlockChip, viewThere } from './savedActs'
import { useNearStation } from '../hud/useNearStation'
import { useScrubberRoom } from '../hud/scrubberRoom'
import { useStarred } from '../store/useStarred'
import { customModesApply } from '../store/modeOrder'

const PLANE_NAME = ['dataspace', 'ideaspace'] as const

/** The right column of a row: how far, in chunks, or where it is when not on your plane. */
export function rowDistance(w: Where | null): string {
  if (!w) return ''
  if (!w.samePlane) return 'Other plane'
  if (w.inside) return 'You are here'
  return chunkWords(w.chunks)
}

/** The line under a row's name: its finds when it carries your note, else its ground and hardness. */
export function rowSub(e: StarEntry): string {
  if (e.n) return autoLabel(e.s)
  const g = groundOf(e.s?.g ?? null)
  const k = e.s?.k
  return [g ? `${g.name} ground` : null, k !== null && k !== undefined ? `Hardness ${k} / ${hardnessScale(e.s?.h === 1).max}` : null].filter(Boolean).join(' · ') || 'Card not counted yet'
}

/** The block a row shows: its best find, else its ground's rock. */
function rowSwatch(e: StarEntry): number | null {
  const top = topFinds(e.s, 1)[0]
  if (top) return top[0]
  return groundOf(e.s?.g ?? null)?.rock ?? null
}

export function Arrow({ w, size = 16 }: { w: Where | null; size?: number }): JSX.Element {
  // No way on the level (inside, the other plane, straight above or below): a pin, never an arrow pointing nowhere.
  const flat = !w || !w.samePlane || w.inside || !(w.level > 0)
  return (
    <span className={`saved-arrow${flat ? ' is-flat' : ''}`} style={{ '--deg': `${flat ? 0 : w!.deg}deg` } as CSSProperties} aria-hidden>
      {flat ? <MapPin size={size} strokeWidth={2} /> : <Navigation2 size={size} strokeWidth={2} fill="currentColor" />}
    </span>
  )
}

/** A turn of the view smaller than this (its cosine) leaves the arrows as they are: about a degree. */
const TURN_COS = Math.cos(Math.PI / 180)

/**
 * The view the ways are told from: its axes, and the live camera's heading on
 * the level, looked at every animation frame while `on` (SAVED CHUNKS open)
 * and handed on only when it has turned a degree or more, so a still view
 * renders nothing and a turning one turns the arrows with it.
 */
export function useFacing(on: boolean): Facing {
  const view = useCyberspace((s) => s.view)
  const axes = useMemo(() => useCyberspace.getState().axes(), [view])
  const [heading, setHeading] = useState(() => viewHeading(cameraPose))
  useEffect(() => {
    if (!on || typeof requestAnimationFrame === 'undefined') return
    let last = viewHeading(cameraPose)
    setHeading(last)
    let raf = 0
    const tick = (): void => {
      raf = requestAnimationFrame(tick)
      const h = viewHeading(cameraPose)
      if (!h || (last && h[0] * last[0] + h[1] * last[1] >= TURN_COS)) return
      last = h
      setHeading(h)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [on])
  return useMemo(() => ({ axes, heading }), [axes, heading])
}

/** Where your head is, and its plane: WALK's cursor while walking, else your chain's position. */
function useHead(): { head: { x: bigint; y: bigint; z: bigint }; plane: number } {
  const head = useCyberspace(ownStand)
  const plane = useCyberspace((s) => s.headPlane)
  return { head, plane }
}

/** One of SAVED's actions: on a row, a 44px column, its icon over its word (on a phone, a short share of a row under it, its icon beside its word); in a chunk's view, half the row. */
function Act({ icon: Icon, word, label, title, row, on, kept, expanded, busy, disabled, onPress }: { icon: LucideIcon; word: string; label: string; title: string; row?: boolean; on?: boolean; kept?: boolean; expanded?: boolean; busy?: boolean; disabled?: boolean; onPress: () => void }): JSX.Element {
  return (
    <button
      type="button"
      className={`cham-btn saved-act ${row ? 'saved-act--row' : 'saved-act--main'}${on ? ' is-on' : ''}${kept ? ' is-kept' : ''}${busy ? ' is-busy' : ''}`}
      onClick={onPress}
      disabled={disabled}
      aria-busy={busy || undefined}
      aria-pressed={on === undefined || expanded !== undefined ? undefined : on}
      aria-expanded={expanded}
      aria-label={label}
      title={title}
    >
      <Icon size={row ? 16 : 18} strokeWidth={2.25} aria-hidden /><span className="saved-act__word">{word}</span>
    </button>
  )
}

/** TARGET, the reticle: the marker on screen with the distance, on and off; a chunk's row and a place's wear the same one. */
export function TargetAct({ name, on, row, onPress }: { name: string; on: boolean; row?: boolean; onPress: () => void }): JSX.Element {
  return <Act icon={Crosshair} word="TARGET" row={row} on={on} onPress={onPress} label={`${on ? 'Take the target off' : 'Target'} ${name}`} title="TARGET: the marker on screen with the distance" />
}

/** VIEW, the eye: VIEW there, the cursor on it and HOP HERE ready. */
export function ViewAct({ name, row, onPress }: { name: string; row?: boolean; onPress: () => void }): JSX.Element {
  return <Act icon={Eye} word="VIEW" row={row} onPress={onPress} label={`View ${name}`} title={`VIEW there, the cursor on it: hold HOP HERE or ${customModesApply() ? 'Space' : 'Enter'} to hop there`} />
}

/**
 * GLYPH, the framed mark: shows and hides the row's six glyphs, in a strip under the row (terrain/SavedGlyph.tsx).
 * With no cairn yet, the first press makes one. `kept`: the row has a cairn, so the mark is gold; `open`: its strip is
 * shown, so the button wears the pressed look, as a lit TARGET does. It says which with aria-expanded and its label.
 */
export function GlyphAct({ name, kept, open, busy, disabled, onPress }: { name: string; kept: boolean; open: boolean; busy: boolean; disabled: boolean; onPress: () => void }): JSX.Element {
  const label = open ? `Hide the glyphs for ${name}` : kept ? `Show the glyphs for ${name}` : `Make glyphs for ${name}`
  return <Act icon={SquareAsterisk} word="GLYPH" row on={open} kept={kept} expanded={open} busy={busy} disabled={disabled} onPress={onPress} label={label} title="GLYPH: six glyphs that find this place again" />
}

function ListRow({ e, w, guide, here, onOpen }: { e: StarEntry; w: Where | null; guide: ChunkGuide | null; here: boolean; onOpen: () => void }): JSX.Element {
  const sw = rowSwatch(e)
  const guided = guide?.key === e.c
  const targeted = guided && guide.hud
  // Its cairn: the /C/ link of its centre, in its plane (terrain/SavedGlyph.tsx).
  const url = chunkGlyphUrl(e.c)
  const glyph = useGlyph(url)
  return (
    <li className={`saved-item${glyph.known && glyph.open ? ' has-glyph' : ''}`}>
      <button type="button" className={`saved-row${guided ? ' is-guided' : ''}${here ? ' is-here' : ''}`} onClick={onOpen} aria-label={`${chunkName(e)}: ${rowDistance(w)}. Open`}>
        <Chamfer size={44}>{sw ? <Swatch id={sw} size={30} /> : <ScrollText size={20} strokeWidth={1.75} aria-hidden />}</Chamfer>
        <span className="saved-row__text">
          <span className="saved-row__name">
            <Star size={11} strokeWidth={2.25} fill="currentColor" aria-hidden />
            <span className="saved-row__name-text">{chunkName(e)}</span>
            {guided && <RadioTower className="saved-row__beacon" size={12} strokeWidth={2.25} aria-label="Guiding to it" />}
          </span>
          <span className="saved-row__sub">{rowSub(e)}</span>
          <span className="saved-row__date">Saved {savedDate(e.a)}</span>
        </span>
        <span className="saved-row__where">
          <Arrow w={w} />
          <span className="saved-row__dist">{rowDistance(w)}</span>
        </span>
      </button>
      {/* TARGET and VIEW on the row itself, in that order, as in its view (owner, 2026-12-03; PLOT gone, 2026-12-06);
          GLYPH left of VIEW (owner, 2026-12-19). */}
      <span className="saved-acts saved-acts--three">
        <TargetAct name={chunkName(e)} row on={!!targeted} onPress={() => setHudTarget(e.c, !targeted)} />
        <GlyphAct name={chunkName(e)} kept={!!glyph.known} open={!!glyph.known && glyph.open} busy={glyph.busy} disabled={!url || (glyph.anyBusy && !glyph.open)} onPress={() => void pressGlyphChunk(e.c)} />
        <ViewAct name={chunkName(e)} row onPress={() => viewChunk(e)} />
      </span>
      {glyph.known && glyph.open && <GlyphStrip id={glyph.known.event.id} local={!glyph.known.published} name={chunkName(e)} />}
    </li>
  )
}

/** VIEW on a saved chunk: VIEW with the cursor on its centre and HOP HERE ready (terrain/savedActs.ts viewThere). */
function viewChunk(e: StarEntry): void {
  const c = parseChunkKey(e.c)
  if (c) viewThere(chunkCentre(c), c.plane as Plane, chunkName(e))
}

function RemovedRow({ e }: { e: StarEntry }): JSX.Element {
  return (
    <li>
      <div className="saved-row saved-row--removed" role="status">
        <span className="saved-row__removed-words">Removed {chunkName(e)}</span>
        <button type="button" className="cham-btn saved-undo" onClick={() => undoRemove()}><Undo2 size={13} strokeWidth={2.25} aria-hidden />UNDO</button>
      </div>
    </li>
  )
}

/**
 * The locator: a top-down map with the way you look at the top, you in the
 * middle, the chunk as a gold star, the black sun on the rim where it lies
 * (none when it is straight above or below you); rings at half and the whole
 * of its span, in chunks.
 */
export function Locator({ w, sun, size = 132 }: { w: Where; sun: number | null; size?: number }): JSX.Element {
  const r = size / 2
  const rim = r - 14
  const p = locatorPoint(w)
  const sp = sun === null ? null : rimPoint(sun)
  const sunX = sp ? r + sp.x * (rim + 7) : 0, sunY = sp ? r + sp.y * (rim + 7) : 0
  const sunLeft = !!sp && (sp.x > 0.5 || (sp.y > 0.5 && sp.x >= -0.3))
  const sx = r + p.x * rim, sy = r + p.y * rim
  const star = (cx: number, cy: number, o: number, i: number): string => Array.from({ length: 10 }, (_, k) => {
    const a = (Math.PI / 5) * k - Math.PI / 2
    const rr = k % 2 === 0 ? o : i
    return `${(cx + rr * Math.cos(a)).toFixed(1)},${(cy + rr * Math.sin(a)).toFixed(1)}`
  }).join(' ')
  return (
    <svg className="saved-locator" width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`Map from above, the way you look at the top: the chunk is ${w.inside ? 'where you are' : w.way.toLowerCase()}, ${chunkWords(w.chunks)} away`}>
      <circle cx={r} cy={r} r={rim} className="saved-locator__rim" />
      <circle cx={r} cy={r} r={rim / 2} className="saved-locator__ring" />
      <line x1={r} y1={r - rim} x2={r} y2={r + rim} className="saved-locator__axis" />
      <line x1={r - rim} y1={r} x2={r + rim} y2={r} className="saved-locator__axis" />
      {/* The black sun (+Z) on the rim, where it lies from the way you look. */}
      {sp && (
        <>
          <circle cx={sunX} cy={sunY} r={4.5} className="saved-locator__sun" />
          {/* Its word beside it: to its left on the right of the map and at its foot (where the span sits, bottom right), else to its right; never off the edge. */}
          <text x={sunX + (sunLeft ? -8 : 8)} y={sunY + 3} textAnchor={sunLeft ? 'end' : 'start'} className="saved-locator__label">SUN</text>
        </>
      )}
      <text x={size - 4} y={size - 4} textAnchor="end" className="saved-locator__label">{chunkWords(BigInt(p.span))}</text>
      {/* You. */}
      <circle cx={r} cy={r} r={3.5} className="saved-locator__you" />
      {w.samePlane && !w.inside && (p.x !== 0 || p.y !== 0) && <line x1={r} y1={r} x2={sx} y2={sy} className="saved-locator__path" />}
      {w.samePlane && <polygon points={star(sx, sy, 7, 3)} className={`saved-locator__star${p.past ? ' is-past' : ''}`} />}
    </svg>
  )
}

/** The big words beside the map; how many letters they have, so they keep to one line (styles.css .saved-where__big). */
function BigWords({ words }: { words: string }): JSX.Element {
  return <span className="saved-where__big" style={{ '--n': words.length } as CSSProperties}>{words}</span>
}

/** The map, and beside it the block's line at the top with where the chunk is under it, in the middle as ever (styles.css .saved-where__side). */
function WhereItIs({ chunk, w, plane, sun }: { chunk: string; w: Where | null; plane: number; sun: number | null }): JSX.Element {
  if (!w) return <p className="saved-where__words">Not a chunk this build reads.</p>
  return (
    <div className="saved-where">
      <Locator w={w} sun={sun} />
      <div className="saved-where__side">
        <div className="saved-where__near"><NearBlock chunk={chunk} /></div>
        <div className="saved-where__facts">
          {!w.samePlane ? (
            <>
              <BigWords words={`In ${PLANE_NAME[plane === 0 ? 1 : 0]}`} />
              <span className="saved-where__line">You are in {PLANE_NAME[plane]}: switch planes to go there.</span>
            </>
          ) : w.inside ? (
            <>
              <BigWords words="You are here" />
              <span className="saved-where__line">You are in this chunk.</span>
            </>
          ) : (
            <>
              <BigWords words={chunkWords(w.chunks)} />
              <span className="saved-where__line saved-where__line--num">{gibsonWords(w.gibsons)}</span>
              <span className="saved-where__line saved-where__way"><Arrow w={w} size={14} />{w.way}</span>
              <span className="saved-where__line">{w.height}</span>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

/** The block nearest a saved chunk, or nothing while none can be named (its place is kept, so its coming moves nothing). Words alone where the chip it opens is not drawn. */
function NearBlock({ chunk }: { chunk: string }): JSX.Element | null {
  const c = useMemo(() => parseChunkKey(chunk), [chunk])
  const centre = useMemo(() => (c ? chunkCentre(c) : null), [c])
  const { near } = useNearStation(centre, (c?.plane ?? 0) as Plane)
  const room = useScrubberRoom()
  if (!c || near === null) return null
  return (
    <button type="button" className={`saved-near${near.height > 999_999 ? ' saved-near--long' : ''}`} disabled={!room} onClick={() => openBlockChip(near.height)} title={!room ? undefined : `Open block ${near.height} in HYPERSPACE: it is h${near.distance} from this chunk`}>
      <Zap size={13} strokeWidth={2.25} aria-hidden />
      <span className="saved-near__words">near block {near.height}</span>
    </button>
  )
}

function ChunkView({ e, w, plane, guide, sun }: { e: StarEntry; w: Where | null; plane: number; guide: ChunkGuide | null; sun: number | null }): JSX.Element {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(e.n ?? '')
  const name = chunkName(e)
  const on = guide?.key === e.c ? guide : null
  const card = e.s ? cardOfSnapshot(e.s) : null
  const h = card?.hardness ?? null
  const save = (): void => { renameChunk(e.c, draft); setEditing(false) }
  return (
    <>
      <div className="saved-view__name">
        {editing ? (
          <form className="saved-rename" onSubmit={(ev) => { ev.preventDefault(); save() }}>
            <input
              className="saved-rename__input"
              value={draft}
              onChange={(ev) => setDraft(ev.target.value)}
              onKeyDown={(ev) => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); setEditing(false) } }}
              maxLength={MAX_NOTE}
              placeholder={autoLabel(e.s)}
              aria-label={`Name for ${name}`}
              autoComplete="off"
              spellCheck={false}
              enterKeyHint="done"
              autoFocus
            />
            <button type="submit" className="saved-rename__btn" aria-label="Keep this name" title="Keep this name"><Check size={14} strokeWidth={2.5} aria-hidden /></button>
            <button type="button" className="saved-rename__btn" aria-label="Cancel renaming" title="Leave the name as it was" onClick={() => setEditing(false)}><X size={14} strokeWidth={2.5} aria-hidden /></button>
          </form>
        ) : (
          <>
            <Star size={14} strokeWidth={2.25} fill="currentColor" aria-hidden />
            <span className="saved-view__name-text">{name}</span>
          </>
        )}
      </div>
      <h3 className="survey-card__section"><span>WHERE IT IS</span><span className="survey-card__rule" aria-hidden /></h3>
      <WhereItIs chunk={e.c} w={w} plane={plane} sun={sun} />
      {/* TARGET and VIEW, in that order, the same words and icons as the rows (owner, 2026-12-03; PLOT gone, 2026-12-06). */}
      <div className="saved-actions saved-actions--main" role="group" aria-label="Target or view it">
        <TargetAct name={name} on={!!on?.hud} onPress={() => setHudTarget(e.c, !on?.hud)} />
        <ViewAct name={name} onPress={() => viewChunk(e)} />
      </div>
      <div className="saved-actions" role="group" aria-label="More">
        <button type="button" className={`cham-btn saved-act saved-act--wide${on?.waypoint ? ' is-on' : ''}`} aria-pressed={!!on?.waypoint} onClick={() => setWaypoint(e.c, !on?.waypoint)} title="The gold beacon over the chunk in the world"><RadioTower size={14} strokeWidth={2.25} aria-hidden />{on?.waypoint ? 'WAYPOINT ON' : 'SET WAYPOINT'}</button>
        <button type="button" className="cham-btn saved-act" onClick={() => { setDraft(e.n ?? ''); setEditing(true) }} disabled={editing}><Pencil size={14} strokeWidth={2.25} aria-hidden />RENAME</button>
        <button type="button" className="cham-btn saved-act saved-act--remove" onClick={() => { unstarChunk(e.c); backToList() }}><Trash2 size={14} strokeWidth={2.25} aria-hidden />REMOVE</button>
      </div>
      <h3 className="survey-card__section"><span>SAVED CARD</span><span className="survey-card__rule" aria-hidden /></h3>
      {card ? (
        <>
          <Core strata={card.strata} />
          <div className="survey-card__facts">
            <div className="survey-card__ground">
              {card.ground ? <Chamfer size={44}><Swatch id={card.ground.rock} size={30} /></Chamfer> : <Chamfer size={44}><ScrollText size={22} strokeWidth={1.75} aria-hidden /></Chamfer>}
              <span className="survey-card__fact">
                <span className="survey-card__label">Ground type:</span>
                <span className="survey-card__value">{card.ground ? card.ground.name : 'Unknown'}</span>
              </span>
            </div>
            <span className="survey-card__stamp" aria-label={`Starred ${stampDate(e.a * 1000)}`}><span className="survey-card__stamp-word">STARRED</span><span className="survey-card__stamp-date">{stampDate(e.a * 1000)}</span></span>
          </div>
          <HardnessRow h={h} />
          <p className="survey-card__tally">{tallyLine(card.minedTotal, card.total)}</p>
          <Section name="FINDS" />
          {card.finds.length > 0
            ? <ul className="survey-card__list">{card.finds.map((r) => <Row key={r.id} row={r} />)}</ul>
            : <p className="survey-card__empty">Nothing rare in this chunk.</p>}
          <Section name="COMMON MATERIALS" />
          {card.common.length > 0
            ? <ul className="survey-card__list">{card.common.map((r) => <Row key={r.id} row={r} />)}</ul>
            : <p className="survey-card__empty">Nothing here: open space.</p>}
          <p className="survey-card__foot"><span>Card as of {stampDate((e.st ?? e.a) * 1000)}.</span><span>Counted again each visit.</span></p>
        </>
      ) : <p className="survey-card__empty">This chunk's card was not counted yet. It is counted the next time you are there.</p>}
    </>
  )
}

export function SavedChunks(): JSX.Element | null {
  const open = useSavedChunksUi((s) => s.open)
  const view = useSavedChunksUi((s) => s.view)
  const tab = useSavedChunksUi((s) => s.tab)
  const entries = useStarredChunks((s) => s.entries)
  const guide = useStarredChunks((s) => s.guide)
  const removed = useStarredChunks((s) => s.removed)
  const places = useStarred((s) => s.places)
  const { head, plane } = useHead()
  // The chunk where you are, outlined in gold on its row (owner, 2026-12-03).
  const hereChunk = useHere().chunk
  // The place just saved with SAVE THIS COORD, its row asking for a nickname.
  const [naming, setNaming] = useState<string | null>(null)
  // The ways are told from where the camera looks, live while open.
  const facing = useFacing(open)
  // Esc from a chunk's view goes back to the list; from the list, it closes.
  useModalStack(open, () => (useSavedChunksUi.getState().view ? backToList() : closeSavedChunks()))
  // Open: read the other devices' list (never a write), at most once a minute.
  useEffect(() => { if (open) nudgeStarred('panel') }, [open])
  useEffect(() => { if (!open) setNaming(null) }, [open])
  // Every row's glyphs are hidden again each time SAVED opens (owner, 2026-12-19).
  useEffect(() => { closeGlyphs() }, [open])
  // UNDO goes once its time is up; the removal holds.
  useEffect(() => {
    if (!removed) return
    const t = setTimeout(() => expireUndo(), Math.max(0, removed.until - Date.now()))
    return () => clearTimeout(t)
  }, [removed])
  const viewed = view && tab === 'chunks' ? entries.find((e) => e.c === view) ?? null : null
  // A chunk removed while it was viewed (here or on another device): back to the list.
  useEffect(() => { if (open && view && !viewed) backToList() }, [open, view, viewed])
  if (!open) return null
  const rows: Array<{ e: StarEntry; gone: boolean }> = entries.map((e) => ({ e, gone: false }))
  if (removed && !entries.some((e) => e.c === removed.entry.c)) {
    rows.push({ e: removed.entry, gone: true })
    rows.sort((p, q) => q.e.a - p.e.a || (p.e.c < q.e.c ? -1 : 1))
  }
  const tabBtn = (t: SavedTab, word: string, n: number): JSX.Element => (
    <button
      type="button"
      role="tab"
      aria-selected={tab === t}
      className={`saved-tab${tab === t ? ' is-on' : ''}`}
      onClick={() => showSavedTab(t)}
    >{word}{n > 0 ? ` (${n})` : ''}</button>
  )
  return (
    <Stacked>
      <div className="modal survey-modal saved-modal" role="dialog" aria-modal="true" aria-label={viewed ? `Saved chunk: ${chunkName(viewed)}` : 'Saved'} onPointerDown={closeSavedChunks}>
        <div className="survey-card saved-card" onPointerDown={(ev) => ev.stopPropagation()}>
          <div className="survey-card__head">
            {viewed ? (
              <button type="button" className="saved-back" onClick={backToList} aria-label="Back to saved chunks"><ChevronLeft size={16} strokeWidth={2.25} aria-hidden />SAVED CHUNKS</button>
            ) : (
              <>
                <Star size={16} strokeWidth={2} aria-hidden />
                <h2>SAVED</h2>
              </>
            )}
            <ModalClose onClose={closeSavedChunks} title="Close (T or Esc)" />
          </div>
          {!viewed && (
            <div className="saved-top">
              {/* The saves in a band of their own at the top, apart from the tabs (owner, 2026-12-19: "make space in
                  the top of this modal for the save buttons so they don't confuse my brain being right next to the
                  tabs"). SAVE THIS CHUNK and SAVE THIS COORD, for where you are (SavedPlaces.tsx). */}
              <div className="saved-band">
                <SaveHere onAdded={setNaming} />
              </div>
              <div className="saved-tabs" role="tablist" aria-label="Saved">
                {tabBtn('chunks', 'CHUNKS', entries.length)}
                {tabBtn('places', 'PLACES', places.length)}
              </div>
            </div>
          )}
          <div className="survey-card__body">
            {viewed ? (
              <ChunkView key={viewed.c} e={viewed} w={whereIs(head, plane, viewed.c, facing)} plane={plane} guide={guide} sun={sunBearing(facing)} />
            ) : tab === 'places' ? (
              <PlacesList head={head} plane={plane} facing={facing} naming={naming} onNamed={() => setNaming(null)} />
            ) : rows.length === 0 ? (
              <p className="saved-empty">No saved chunks yet. Press SAVE THIS CHUNK where you stand, or open a chunk's survey card and tap its star.</p>
            ) : (
              <ul className="saved-list">
                {rows.map(({ e, gone }) => gone
                  ? <RemovedRow key={e.c} e={e} />
                  : <ListRow key={e.c} e={e} w={whereIs(head, plane, e.c, facing)} guide={guide} here={e.c === hereChunk} onOpen={() => useSavedChunksUi.setState({ view: e.c })} />)}
              </ul>
            )}
          </div>
        </div>
      </div>
    </Stacked>
  )
}
