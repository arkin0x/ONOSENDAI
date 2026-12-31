/**
 * BagCodexWells.tsx - the CODEX's WELLS section: the wild gravity wells you WATCH (owner, 2026-12-26: "inside, the wild
 * well should have a watch button to put it in the codex"), as the SPRITES section's WATCHING rows are
 * (terrain/BagCodexSprites.tsx). The record is store/wildWatch.ts: this device's own, per identity, never published.
 *
 * - WATCHING: a row a watched well: its core (the cracked silver of a wild well, each its own way), its size, its pull,
 *   the block you began to watch it at, how far it has drifted since, how far it is from you now, how far its HOME is
 *   (where each cycle of its drift begins, and ends: lib/wildWells/watch.ts wildHomeOffset), and a sprite card's
 *   buttons: VIEW WELL (a VIEW on where it is now, the bag closing), ORBIT (its whole path drawn, HOME round to HOME:
 *   store/wildOrbit.ts; again, it goes), TARGET (the HUD target's marker on it, following it round its orbit, and a
 *   ship's pointer to it: owner, 2026-12-27) and UNWATCH (owner, 2026-12-26). A wild well drifts, so it is followed by
 *   its id and the world clock, worked out again once a second while this shows.
 *
 * The same details open from the gravity chip's DETAILS beside a wild well (WellDetails), watched or not.
 *
 * VIEW WELL and ORBIT from here leave a way back to the CODEX as it was (terrain/codexBack.ts).
 *
 * A well in another plane than yours is not here: its distance says so and VIEW WELL stands off. Nothing else to do: a
 * wild well is nobody's, and nothing changes one.
 */

import { useEffect, useMemo, useState } from 'react'
import { Binoculars, Crosshair, Eye, House, Orbit } from 'lucide-react'
import { heightWords } from '../lib/codex'
import { cragSeed } from '../scene/wellCrags'
import { currentWatched, draftWatched, driftBetween, driftWords, effectWords, farBothWords, homeDistance, memberDistances, nearerMemberAt, orbitWords, speedRangeWords, speedWords, wildCentreAt, wildHomeAt, wildSizeWords, wildSpeedAt, wildWellOfId, type WildMark } from '../lib/wildWells/watch'
import { hideWildOrbit, orbitLabel, showWildOrbit, useWildOrbit } from '../store/wildOrbit'
import { routeScale } from '../lib/sprites/route'
import type { WildWell } from '../lib/wildWells/wildWells'
import { useCyberspace } from '../store/useCyberspace'
import { useTerrain } from '../store/useTerrain'
import { dropDraftWatches, loadWildWatch, setWildWatch, useWildWatch } from '../store/wildWatch'
import { wildClock } from '../store/wildClock'
import { sceneFov } from '../store/portraitFov'
import { Chamfer } from '../hud/ui/Chamfer'
import { sinceWords } from '../hud/spriteLook'
import { codexList, codexPlace, keepCodexPlace } from './codexBack'
import { wildCode } from '../lib/wildWells/wellCode'
import { Arrow, useFacing } from './SavedChunks'
import { whereAt, type Where } from '../lib/terrain/starredChunk'
import { chunkOf } from '../lib/terrain/coords'
import type { Position } from '../lib/space'
import { setWellTarget, useStarredChunks, wellTargeted } from '../store/starredChunks'

/** Which way you face, as SAVED's arrows read it (terrain/SavedChunks.tsx useFacing). */
type Facing = ReturnType<typeof useFacing>

/** How often the rows' distances are worked out again while the section shows, ms: the wells drift. */
export const WELLS_TICK_MS = 1000

export function CodexWells(): JSX.Element {
  const me = useCyberspace((s) => s.identity.pubkey)
  const owner = useWildWatch((s) => s.owner)
  const record = useWildWatch((s) => s.record)
  useEffect(() => { loadWildWatch() }, [me])
  const [now, setNow] = useState(() => wildClock.now())
  useEffect(() => { const t = setInterval(() => setNow(wildClock.now()), WELLS_TICK_MS); return () => clearInterval(t) }, [])
  // Oldest watch first, as a list that only grows at its end: the watches made under the wells' name now.
  const rows = useMemo(() => (owner === me ? Object.entries(currentWatched(record)).sort((a, b) => a[1].at - b[1].at) : []), [owner, me, record])
  // Draft-era watches (before 2.66.0, lib/wildWells/watch.ts WELL_NAME): their wells moved with the update. Shown here
  // once, as MOVED, and taken off at once, on every device: the next time the CODEX opens they are gone.
  const [moved, setMoved] = useState<ReadonlyArray<[string, WildMark]>>([])
  useEffect(() => {
    if (!me || owner !== me) return
    const old = Object.entries(draftWatched(record))
    if (old.length === 0) return
    setMoved((had) => [...had, ...old.filter(([id]) => !had.some(([k]) => k === id))].sort((a, b) => a[1].at - b[1].at))
    void dropDraftWatches(old.map(([id]) => id))
  }, [owner, me, record])
  // Which way you face, followed once for the whole list (as SAVED does), not once a row.
  const facing = useFacing(true)
  return (
    <div className="codex__scroll codex__scroll--wells" ref={codexList}>
      <section className="codex__group" aria-label="WATCHING">
        <h3 className="bagsection codex__head">
          <span className="bagsection__word">WATCHING</span>
          <span className="bagsection__rule" aria-hidden="true" />
          <span className="codex__count">{heightWords(rows.length)}</span>
        </h3>
        {rows.length > 0 && (
          <ul className="codexwatch">
            {rows.map(([id, mark]) => <WellRow key={id} id={id} mark={mark} now={now} facing={facing} />)}
          </ul>
        )}
      </section>
      {moved.length > 0 && (
        <section className="codex__group" aria-label="MOVED">
          <h3 className="bagsection codex__head">
            <span className="bagsection__word">MOVED</span>
            <span className="bagsection__rule" aria-hidden="true" />
            <span className="codex__count">{heightWords(moved.length)}</span>
          </h3>
          <ul className="codexwatch">
            {moved.map(([id, mark]) => <MovedRow key={id} id={id} mark={mark} />)}
          </ul>
        </section>
      )}
    </div>
  )
}

/**
 * A draft-era watch (lib/wildWells/watch.ts WELL_NAME): the well it named moved with the update, and its region may
 * hold another well now, so nothing of a well is worked out from it. Its picture and code as they were, and when you
 * began to watch it.
 */
function MovedRow({ id, mark }: { id: string; mark: WildMark }): JSX.Element {
  return (
    <li className="codexwatch__row codexwatch__row--well codexwatch__row--moved" data-moved={id}>
      <div className="codexwatch__hit codexwatch__hit--well">
        <WellArt id={id} pinned={false} size={DETAILS_ART_PX} />
        <span className="codexwatch__words">
          <span className="codexwatch__name">Wild well<span className="wellcode wellcode--name">{wildCode(id)}</span></span>
          <span className="codexwatch__kind">{MOVED_WORDS}</span>
        </span>
        <span className="codexwatch__facts codexwatch__facts--all">
          <span className="codexwatch__fact"><span className="codexwatch__label">Since</span><span className="codexwatch__value">{capital(sinceWords(mark))}</span></span>
        </span>
      </div>
    </li>
  )
}

/** What a draft-era watch's row says. */
export const MOVED_WORDS = 'Moved by the update'


/** VIEW WELL: a VIEW on where the well is now, its reach on the screen; the bag closes, with a way back to the CODEX. */
export function routeToWell(w: WildWell, now: number): void {
  const place = codexPlace()
  if (useTerrain.getState().sheet) useTerrain.getState().setSheet(false)
  const aspect = typeof window === 'undefined' || !(window.innerHeight > 0) ? 1 : window.innerWidth / window.innerHeight
  const label = `${wildSizeWords(w)} wild well`.toUpperCase()
  useCyberspace.getState().viewAt(wildCentreAt(w, now), w.plane, label, routeScale(w.reach, aspect, 0, sceneFov()))
  keepCodexPlace(place, label)
}

/** What a VIEW of a well's HOME is called. */
export const homeLabel = (w: WildWell): string => `${wildSizeWords(w)} wild well home`.toUpperCase()

/**
 * VIEW HOME (owner, 2026-12-27: "it says home but there is no way to view the home, so we need a home button too"): the
 * well's HOME, the place its HOME line measures to, viewed as VIEW WELL views the well, with a way back to the CODEX.
 */
export function routeToHome(w: WildWell): void {
  const place = codexPlace()
  if (useTerrain.getState().sheet) useTerrain.getState().setSheet(false)
  const aspect = typeof window === 'undefined' || !(window.innerHeight > 0) ? 1 : window.innerWidth / window.innerHeight
  const label = homeLabel(w)
  useCyberspace.getState().viewAt(wildHomeAt(w), w.plane, label, routeScale(w.reach, aspect, 0, sceneFov()))
  keepCodexPlace(place, label)
}

/** ORBIT from a row: its path drawn and a VIEW on it, with a way back to the CODEX. */
function orbitWell(w: WildWell): void {
  const place = codexPlace()
  showWildOrbit(w)
  keepCodexPlace(place, orbitLabel(w))
}

function WellRow({ id, mark, now, facing }: { id: string; mark: WildMark; now: number; facing: Facing }): JSX.Element {
  return (
    <li className="codexwatch__row codexwatch__row--well" data-well={id}>
      <WellDetails id={id} mark={mark} now={now} facing={facing} unwatch />
    </li>
  )
}

/**
 * A wild well's details, as its WELLS row shows them: its core, size, pull, EFFECT (how far its pull reaches), its orbit,
 * its SPEED (the CODEX its slowest to fastest, the gravity chip how fast it goes now: `speed`), the block you began to watch it at and how far it has drifted since (with no mark: not watched), how far it is and its
 * HOME, VIEW WELL, VIEW HOME, ORBIT and TARGET, and UNWATCH where asked. The gravity chip's DETAILS shows the same, for a
 * well watched or not (hud/AuroraChip.tsx), less TARGET, which its row has.
 *
 * Laid out with no room left empty (owner, 2026-12-27: "We don't need all that empty space under the well picture. use
 * it."): its picture, small, with its name and size beside it, then every fact in one table across the whole width
 * (one label column, one value column), then its buttons in one row under everything.
 */
export function WellDetails({ id, mark, now, unwatch = false, target = true, artPx, facing: given, speed = 'range' }: { id: string; mark: WildMark | null; now: number; unwatch?: boolean; target?: boolean; artPx?: number; facing?: Facing; speed?: 'range' | 'live' }): JSX.Element {
  const well = useMemo(() => wildWellOfId(id), [id])
  const targeted = useStarredChunks((s) => wellTargeted(s, id))
  const here = useCyberspace((c) => c.cursor ?? c.position)
  const plane = useCyberspace((c) => c.plane)
  const there = well !== null && well.plane === plane
  const away = there && here ? Math.min(...memberDistances(well, here, now)) : null
  const drift = well && mark ? driftBetween(well, mark.at, now) : null
  const home = there && here ? homeDistance(well, here) : null
  const orbiting = useWildOrbit((s) => s.shown?.well.id === id)
  const size = well ? `${wildSizeWords(well)}, ${well.core === 1 ? '1 core' : `${well.core} cores`}${well.pair ? ' each' : ''}` : 'Not known'
  // The way to it and to its HOME, as SAVED's arrows point (terrain/SavedChunks.tsx Arrow), following the view.
  // A list passes the way you face down; a lone details card follows it itself.
  const own = useFacing(given === undefined)
  const facing = given ?? own
  const way = (to: Position | null): Where | null => (to && here && well ? whereAt(here, plane, to, chunkOf(to.x, to.y, to.z, well.plane), facing) : null)
  const wellWay = there ? way(here ? nearerMemberAt(well, here, now) : null) : null
  const homeWay = there ? way(wildHomeAt(well)) : null
  const fact = (label: string, value: string): JSX.Element => <span className="codexwatch__fact"><span className="codexwatch__label">{label}</span><span className="codexwatch__value">{value}</span></span>
  return (
    <div className="codexwatch__hit codexwatch__hit--well">
      <WellArt id={id} pinned={mark !== null} size={artPx ?? DETAILS_ART_PX} />
      <span className="codexwatch__words">
        <span className="codexwatch__name">Wild well<span className="wellcode wellcode--name">{wildCode(id)}</span></span>
        <span className="codexwatch__kind">{size}</span>
      </span>
      <span className="codexwatch__facts codexwatch__facts--all">
          {fact('Pull', well ? `${well.strength}X` : 'Not known')}
          {well && fact('Effect', effectWords(well.core))}
          {well && <span className="codexwatch__fact"><span className="codexwatch__label">Orbit</span><span className="codexwatch__value codexwatch__value--wrap" aria-label={orbitWords(well)}><span className="codexwatch__parts">{orbitWords(well).split(' · ').map((part, i) => <span key={i}>{part}</span>)}</span></span></span>}
          {well && <span className="codexwatch__fact"><span className="codexwatch__label">Speed</span>{speed === 'live' ? <LiveSpeed well={well} /> : <span className="codexwatch__value">{speedRangeWords(well)}</span>}</span>}
          <span className="codexwatch__fact"><span className="codexwatch__label">Since</span><span className="codexwatch__value">{mark ? capital(sinceWords(mark)) : NOT_WATCHED}</span></span>
          <span className="codexwatch__fact"><span className="codexwatch__label">Drifted</span><span className="codexwatch__value">{!mark ? NOT_WATCHED : drift === null ? 'Not known' : driftWords(drift)}</span></span>
          <span className="codexwatch__fact"><span className="codexwatch__label">Distance</span><span className="codexwatch__value">{away === null ? 'Another plane' : <>{wellWay && <Arrow w={wellWay} size={11} />}{farBothWords(away)}</>}</span></span>
          <span className="codexwatch__fact"><span className="codexwatch__label">Home</span><span className="codexwatch__value">{home === null ? 'Another plane' : <>{homeWay && <Arrow w={homeWay} size={11} />}{farBothWords(home)}</>}</span></span>
      </span>
      {/* A sprite card's buttons, under everything: VIEW WELL (as a sprite card's VIEW SPRITE), VIEW HOME and ORBIT, then TARGET and UNWATCH. */}
      <span className="spritecard__acts codexwatch__acts">
          <button type="button" className="spritecard__view chamfered" disabled={!there} onClick={() => { if (well) routeToWell(well, wildClock.now()) }}><Eye size={13} strokeWidth={2.25} aria-hidden />VIEW WELL</button>
          <button type="button" className="spritecard__view spritecard__home chamfered" disabled={!there} onClick={() => { if (well) routeToHome(well) }}><House size={13} strokeWidth={2.25} aria-hidden />VIEW HOME</button>
          <button type="button" className={`spritecard__view spritecard__route chamfered${orbiting ? ' is-on' : ''}`} aria-pressed={orbiting} disabled={!there} onClick={() => { if (orbiting) hideWildOrbit(); else if (well) orbitWell(well) }}><Orbit size={13} strokeWidth={2.25} aria-hidden />ORBIT</button>
          {target && <button type="button" className={`spritecard__view spritecard__target chamfered${targeted ? ' is-on' : ''}`} aria-pressed={targeted} disabled={!well || (!there && !targeted)} title="TARGET: the marker on screen with the distance" onClick={() => { if (well) setWellTarget({ kind: 'wild', id, well }, !targeted) }}><Crosshair size={13} strokeWidth={2.25} aria-hidden />TARGET</button>}
          {unwatch && <button type="button" className="spritecard__view spritecard__watch chamfered is-on" aria-pressed onClick={() => void setWildWatch(id, false)}><Binoculars size={13} strokeWidth={2.25} aria-hidden />UNWATCH</button>}
      </span>
    </div>
  )
}

/** How often the chip's SPEED is read again, ms: often enough to move smoothly, never once a frame. */
export const SPEED_TICK_MS = 250

/**
 * SPEED as the gravity chip shows it (owner, 2026-12-29: "the speed in Gibson's per second of a wild well"): how fast it
 * goes now, in gibsons a second, read a few times a second; only this one value renders again, and only when its words
 * change. The number always has its tenth and tabular figures, so it never changes width.
 */
function LiveSpeed({ well }: { well: WildWell }): JSX.Element {
  const [words, setWords] = useState(() => speedWords(wildSpeedAt(well, wildClock.now())))
  useEffect(() => {
    // The same string again is no change, so React renders nothing for it.
    const read = (): void => setWords(speedWords(wildSpeedAt(well, wildClock.now())))
    read()
    const t = setInterval(read, SPEED_TICK_MS)
    return () => clearInterval(t)
  }, [well])
  return <span className="codexwatch__value" data-speed="live">{words}</span>
}

/**
 * The details' picture, CSS px: about as tall as the name and size beside it, so no empty band opens under it and every
 * fact can sit in the one table under both (look review, 2026-12-27: one label column and one value column for all).
 */
export const DETAILS_ART_PX = 48

/** Since and Drifted for a well not watched: there is no block to count from. */
export const NOT_WATCHED = 'Not watched'

const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1)

/** A small number from the well's own (scene/wellCrags.ts cragSeed), and the next, as the picture's cracks run. */
function rng(seed: number): () => number {
  let a = Math.floor(seed * 4096) >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** The picture's cracks: a few jagged runs across the ball, by the well's own number. */
export function wellArtCracks(id: string): Array<{ points: string; lit: boolean }> {
  const r = rng(cragSeed(id) + 1)
  const out: Array<{ points: string; lit: boolean }> = []
  const runs = 4 + Math.floor(r() * 3)
  for (let k = 0; k < runs; k++) {
    // From a point on the rim, across, in sharp turns.
    const a0 = r() * Math.PI * 2
    let x = 29 + 25 * Math.cos(a0), y = 29 + 25 * Math.sin(a0)
    let dir = a0 + Math.PI + (r() - 0.5) * 1.2
    const pts = [`${x.toFixed(1)},${y.toFixed(1)}`]
    const steps = 4 + Math.floor(r() * 4)
    for (let i = 0; i < steps; i++) {
      dir += (r() - 0.5) * 1.6
      const len = 4 + r() * 6
      x += Math.cos(dir) * len
      y += Math.sin(dir) * len
      if ((x - 29) ** 2 + (y - 29) ** 2 > 26 * 26) break
      pts.push(`${x.toFixed(1)},${y.toFixed(1)}`)
    }
    if (pts.length > 1) out.push({ points: pts.join(' '), lit: r() < 0.55 })
  }
  return out
}

/** A wild well's core, small: polished silver, cracked its own way, some cracks with an ember in them. */
function WellArt({ id, pinned = true, size }: { id: string; pinned?: boolean; size?: number }): JSX.Element {
  const cracks = useMemo(() => wellArtCracks(id), [id])
  const grad = `wellart-${id.replace(/[^0-9a-z]/gi, '')}`
  // The ball at its own 58px, or inside a smaller frame with its line's room round it.
  const ball = size ? Math.min(58, size - 6) : 58
  return (
    <Chamfer size={size} className={`codex-frame is-found${pinned ? ' is-pinned' : ''}`}>
      <span className="codex-art codex-art--well">
        <svg viewBox="0 0 58 58" width={ball} height={ball} aria-hidden>
          <defs>
            <radialGradient id={grad} cx="0.38" cy="0.32" r="0.75">
              <stop offset="0" stopColor="#f4f7fa" />
              <stop offset="0.45" stopColor="#aab3bd" />
              <stop offset="1" stopColor="#3c434c" />
            </radialGradient>
          </defs>
          <circle cx="29" cy="29" r="26" fill={`url(#${grad})`} />
          {cracks.map((c, i) => <polyline key={i} points={c.points} fill="none" stroke={c.lit ? '#ff6a1a' : 'rgba(30, 34, 40, 0.75)'} strokeWidth={c.lit ? 1.1 : 0.8} strokeLinejoin="miter" strokeLinecap="round" />)}
        </svg>
      </span>
      {pinned && <span className="codex-frame__pin"><Binoculars size={11} strokeWidth={2.5} aria-hidden /></span>}
    </Chamfer>
  )
}
