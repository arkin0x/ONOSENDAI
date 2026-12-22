/**
 * director.ts: what Cyberspace TV shows, and when.
 *
 * The tape is every action anyone published, in the order they were signed
 * (arkinox, 2026-10-18: "basically you just witness Cyberspace's state
 * changing chronologically"). Played as it happened it would be unwatchable:
 * hours of nothing, then three people moving at once. So the tape is cut into
 * SHOTS, one avatar each, and the shots are played one after another:
 *
 * - One avatar's run of actions, with no gap longer than TRIP_GAP_S between
 *   two of them, is one trip, and a trip is one shot: the camera follows the
 *   path rather than cutting on every hop.
 * - Shots play in the order they started. When B started while A was still
 *   moving, B plays after A, from B's own start, a little in the past: "we
 *   would technically go back a little in time to start user B even though
 *   it's slightly in the past. then we dont lose anything" (arkinox,
 *   2026-10-18). Nothing is dropped.
 * - A trip longer than MAX_SHOT_S is cut into several shots, so an avatar
 *   that drifts for an hour takes turns with whoever else was out instead of
 *   holding everyone else back for the hour.
 * - A cross-space jump (a hyperjump, or any step further than JUMP_CELLS at
 *   the shot's zoom) starts a new shot: there is no fly-over across the
 *   universe, only a cut.
 * - So does the first move after a stretch its publisher asked not to be
 *   broadcast (spec §8.13: a tutorial's moves, which the tape leaves out and
 *   marks the next move after, Beat `afterHidden`). TV jumps over the
 *   stretch with a cut, never a fly-over of a path it did not show.
 * - A shot that opens with a hyperjump plays the ride first, JUMP_S of it
 *   before its first beat: the rainbow tunnel, then the line from block A to
 *   block B with only those two blocks drawn (arkinox, 2026-10-18: "we
 *   should see the rainbow tunnel effect, and perhaps zoom out and show the
 *   line slowly traveling between point a and b").
 * - An arrival that goes nowhere (a spawn with nothing after it) is not a
 *   shot. Over half of v2's trips are exactly that, visitors who opened the
 *   page once (census, 2026-10-18: 648 of 1,145), and cutting across the
 *   universe to each would make the tape mostly static. It is handed out as
 *   an arrival instead, for the ticker; an arrival who then moves gets a shot
 *   that starts with the spawn.
 * - Between shots, dead air is skipped (ruled 2026-10-18), and each shot holds
 *   on its avatar HOLD_S after its last action, so a cut never lands on the
 *   tail of a move.
 * - TERRAIN work is not dead air (the TERRAIN plan, step 5). Mining and
 *   building publish no move, only block layers (kind 33339, a survey among
 *   them), so a digger still for minutes was cut away. A layer by the
 *   avatar's author, for a chunk round where the tape last showed the avatar
 *   (`near`: its chunk and the 26 round it, by the layer's public lookup id),
 *   is a beat of its own there (Beat `stay`, no move): it keeps the trip
 *   open as a move would, or opens one. It is only a candidate here: the
 *   tape reads a layer's tags and nothing else, so it plays (BUILDING) only
 *   once the TV terrain reader has accepted that very layer (store/
 *   useTvTerrain.ts, Beat `accepted`: its builder key valid for its author
 *   by §4.4, no tagged move of the author's within the reader's look-back
 *   or its NB_SKEW_S after) and the shot plays in the TERRAIN scene; until
 *   then it is passed over, and a shot of nothing else is never on air.
 *   Never after a stretch the author asked not to be broadcast (`hide`)
 *   until a move shows them again, never where the tape has not shown the
 *   avatar, and never placed by the layer itself: where it plays is only
 *   ever the avatar's public place.
 *
 * Pure: the store (store/useTv.ts) feeds it events as the tape loads and
 * plays the shots it releases.
 */

import type { ActionEvent, NostrEvent } from '../events'
import type { HintBox } from '../hint'
import type { ContentsCounts } from '../hidden'
import type { Position } from '../space'
import type { ChunkBase } from '../terrain/coords'

/** Longest pause inside one trip; a longer one ends the shot. 30 s covers a hop's proof on a slow phone. */
export const TRIP_GAP_S = 30
/** Longest stretch of tape one shot covers before it is cut and the others get a turn. */
export const MAX_SHOT_S = 45
/** How long the camera stays on an avatar after its last action in the shot. */
export const HOLD_S = 3
/** Screen time between two actions, at least: two hops signed in the same second still read as two. */
export const MIN_STEP_S = 0.7
/** Screen time between two actions, at most: a long think between hops is shortened, never skipped. */
export const MAX_STEP_S = 3
/** Screen time before a shot's first action, to see the avatar where it stood. */
export const LEAD_S = 1.2
/** A hyperjump's ride, before its shot's first beat: the tunnel, then the line from A to B. */
export const JUMP_WARP_S = 2.4
export const JUMP_LINE_S = 6.2
export const JUMP_S = JUMP_WARP_S + JUMP_LINE_S

/** One action on the tape. */
export interface Beat {
  id: string
  pubkey: string
  /** When it was signed, seconds. */
  at: number
  action: ActionEvent
  /** Where the avatar stood before it: the `c` tag's place, or this action's own for a spawn. */
  from: { position: Position; plane: number }
  /**
   * The avatar's moves just before this one were left off the tape, asked
   * not to be broadcast (spec §8.13; tape.ts TapeReader): this move starts a
   * shot of its own, from where that stretch left the avatar.
   */
  afterHidden?: true
  /**
   * A TERRAIN move (lib/tv/terrainShot.ts): a small step into a chunk with a
   * counted survey at or before its tape time. Set by store/useTvTerrain.ts
   * once the TV terrain reader has the chunk, before the shot plays.
   */
  terrain?: true
  /**
   * Not a move: a block layer its author published where the avatar was
   * (Director.addLayer), a beat that lands where it already is. Its id is
   * the layer's; its action is a step of no length from the avatar's last
   * place; `stayChunk` the chunk the layer's lookup id names.
   */
  stay?: true
  stayChunk?: ChunkBase
  /**
   * A `stay` the TV terrain reader accepted (store/useTvTerrain.ts): that
   * layer counts in its chunk at its time, by every check the reader makes.
   * Only an accepted stay plays; any other is passed over.
   */
  accepted?: true
  /**
   * What an accepted stay's layer did, once worked out (store/useTvTerrain.ts
   * describeStays), for the chiron and the survey card: a first survey, or
   * mostly mining or building, with how many blocks it placed and took.
   */
  edit?: StayEdit
}

/** What a BUILDING beat's layer did (Beat `edit`). */
export interface StayEdit {
  kind: 'survey' | 'mine' | 'build'
  placed: number
  removed: number
  /** A first survey's card: the ground as anyone can make it at that corner, never what is buried in it. */
  survey?: SurveyFacts
}

/** A survey card's facts (lib/terrain/assay.ts GROUND_LOOK, the generator's K): the ground's name and signature rock, its hardness, when it was surveyed; a developed plot has no ground. */
export interface SurveyFacts {
  ground: string
  rock: number | null
  /** Terrain K of the costliest cube, out of 16; or, `folded` (revision 4 or 5 ground, DECK-0009 §3.9), |K - 8| of the most extreme cube, out of 8. */
  hardness: number | null
  folded?: boolean
  surveyed: number
  developed: boolean
}

/** A block layer on the tape (kind 33339): its id, its author (the `p` tag, not the builder key that signed it), when, and its public lookup id. */
export interface LayerMark {
  id: string
  pubkey: string
  at: number
  lookupId: string
}

/** The chunk round a place that a layer's lookup id names, or null (the store's: lib/tv/terrainShot.ts makeLayerNear). */
export type LayerNear = (lookupId: string, position: Position, plane: number) => ChunkBase | null

/** How many authors' last shown beat the director keeps, for their layers. */
export const SEEN_KEPT = 4096
/** How many of each author's recent shown beats and hidden moves it keeps, for mayShow. */
export const HISTORY_KEPT = 64

/**
 * The tape time a shot opens at: its first beat's, or a second before a
 * BUILDING beat that opens it, so its layer's burst plays with the beat,
 * not at the cut. The one place both the store's beginShot (store/useTv.ts)
 * and the TERRAIN read-ahead that meshes the opening (store/useTvTerrain.ts
 * prepareShot) take it from.
 */
export function shotOpensAt(shot: Pick<Shot, 'start' | 'beats'>): number {
  return shot.beats[0]?.stay ? shot.start - 1 : shot.start
}

/**
 * Something on the tape other than a move: each is a shot of its own, a
 * segment with its own graphics (arkinox, 2026-10-18), played in its place
 * among the trips by when it was signed.
 */
export type TapeItem =
  /** A bag sealed (its newest version: relays keep only that). Where it is, only when its hint box says so. */
  | { kind: 'bag'; id: string; pubkey: string; at: number; hint: HintBox | null; height: number | null; money: boolean; nft?: boolean; counts: ContentsCounts | null }
  /** A public SNO object published. */
  | { kind: 'object'; id: string; pubkey: string; at: number; event: NostrEvent }
  /** A comment on a move or on a bag: its words when they are public, null when sealed to a region. */
  | { kind: 'comment'; id: string; pubkey: string; at: number; text: string | null; on: 'move' | 'bag'; about: string | null }
  /** A new avatar: the shape its owner chose (kind 11333; relays keep only the newest). */
  | { kind: 'avatar'; id: string; pubkey: string; at: number; event: NostrEvent }
  /** A reaction to a shard or a move: a line on the ticker, no screen time of its own, as an arrival. */
  | { kind: 'reaction'; id: string; pubkey: string; at: number; content: string; on: 'shard' | 'move' }
  /**
   * A blueprint record published (kind 33343, TERRAIN on TV only): its name,
   * its box and what a finder sees of it (0 empty, null smoke, else a revealed
   * block), never its prize.
   */
  | { kind: 'blueprint'; id: string; pubkey: string; at: number; title: string; size: readonly [number, number, number]; cells: ReadonlyArray<number | null> }
  /**
   * A first survey's card, over the TERRAIN shot while its BUILDING beat is
   * on (scene/tvPainter.ts): never on the tape itself, only painted from the
   * beat's `edit`.
   */
  | ({ kind: 'survey'; id: string; pubkey: string; at: number } & SurveyFacts)
  /**
   * A beacon flare lit (store/useFlares.ts; owner, 2026-12-11): heard live,
   * cued at once (store/useTvFlares.ts), framed where it burns, its chiron
   * "<name> / HAS LIT A FLARE" with a LIVE mark (scene/tvPainter.ts).
   */
  | { kind: 'flare'; id: string; pubkey: string; at: number; position: Position; plane: number; block: number }

/** How long each kind of segment stays on screen, seconds. A comment's grows with its words. */
export const BAG_S = 7
export const OBJECT_S = 7
export const AVATAR_S = 6
export const BLUEPRINT_S = 7
export const SURVEY_S = 6
export const FLARE_S = 8
export const COMMENT_BASE_S = 4
export const COMMENT_PER_CHAR_S = 0.05
export const COMMENT_MAX_S = 16
/** The longest quote the desk prints; a longer one is cut with an ellipsis, so it always finishes in its shot. */
export const QUOTE_MAX = 240

export function itemLength(item: TapeItem): number {
  if (item.kind === 'bag') return BAG_S
  if (item.kind === 'object') return OBJECT_S
  if (item.kind === 'avatar') return AVATAR_S
  if (item.kind === 'blueprint') return BLUEPRINT_S
  if (item.kind === 'survey') return SURVEY_S
  if (item.kind === 'flare') return FLARE_S
  if (item.kind === 'reaction') return 0
  const chars = Math.min(QUOTE_MAX + 1, item.text?.length ?? 64)
  return Math.min(COMMENT_MAX_S, COMMENT_BASE_S + chars * COMMENT_PER_CHAR_S)
}

export interface Shot {
  /** The first beat's id: stable across reloads of the same tape. */
  id: string
  /**
   * A trip; an arrival (a spawn and nothing after it, which plays as a
   * ticker line, not a shot); or a segment for a tape item.
   */
  kind: 'trip' | 'arrival' | TapeItem['kind']
  /** The segment's item, for a bag, an object or a comment. */
  item?: TapeItem
  pubkey: string
  beats: Beat[]
  /** Tape time of the first and last beat. */
  start: number
  end: number
  /** Seconds after the shot begins at which each beat plays. */
  offsets: number[]
  /** Screen length of the whole shot, the hold included. */
  length: number
  /** Seconds played before the first beat's lead: a hyperjump's ride (JUMP_S), or none. */
  prelude?: number
}

/** When each beat of a shot plays, from its first: the real gaps, clamped. */
export function beatOffsets(beats: Beat[]): number[] {
  const out: number[] = []
  let t = LEAD_S
  beats.forEach((b, i) => {
    if (i > 0) t += Math.min(MAX_STEP_S, Math.max(MIN_STEP_S, b.at - beats[i - 1].at))
    out.push(t)
  })
  return out
}

function shotOf(beats: Beat[]): Shot {
  const prelude = beats[0].action.type === 'hyperjump' ? JUMP_S : 0
  const offsets = beatOffsets(beats).map((o) => o + prelude)
  return {
    id: beats[0].id,
    kind: beats.length === 1 && beats[0].action.type === 'spawn' ? 'arrival' : 'trip',
    pubkey: beats[0].pubkey,
    beats,
    start: beats[0].at,
    end: beats[beats.length - 1].at,
    offsets,
    length: offsets[offsets.length - 1] + HOLD_S,
    ...(prelude > 0 ? { prelude } : {}),
  }
}

/** Whether a step crosses so much space that it is a cut, not a move. */
export function isJump(b: Beat): boolean {
  if (b.action.type === 'hyperjump' || b.action.type === 'spawn' || b.from.plane !== b.action.plane) return true
  const p = b.action.position
  const q = b.from.position
  const far = (u: bigint, v: bigint): boolean => (u > v ? u - v : v - u) > JUMP_GIBSONS
  return far(p.x, q.x) || far(p.y, q.y) || far(p.z, q.z)
}

/** A step this far, in gibsons on any axis, is a cut: past it no zoom shows both ends and the avatar at once. */
export const JUMP_GIBSONS = 1n << 40n

/**
 * Cuts beats into shots as they arrive. Feed it beats in signing order with
 * `add`, tell it how far the tape has been read with `release`, and it hands
 * back, in start order, every shot that can no longer change: one whose last
 * beat is more than TRIP_GAP_S behind the read edge, or that has reached its
 * length cap.
 */
export class Director {
  private open = new Map<string, Beat[]>()
  private closed: Shot[] = []
  /** Each author's last beat on the tape, lately seen last (SEEN_KEPT). */
  private seen = new Map<string, Beat>()
  /** Each author's last move left off the tape (asked not to be broadcast). */
  private hiddenAt = new Map<string, number>()
  /**
   * Each author's recent shown beats and hidden moves, by time (HISTORY_KEPT
   * each), for mayShow at a tape time behind the read edge; and the newest
   * hidden time let go, so a time before the kept ones is never taken for
   * clear.
   */
  private history = new Map<string, { shown: number[]; hidden: number[]; hiddenDropped?: number }>()

  /**
   * Whether `pubkey`'s TERRAIN work may show at tape time `t` (its ghosts:
   * store/useTvTerrain.ts), by the rules a BUILDING beat keeps: the tape has
   * shown a move of theirs at or before `t`, and no move of theirs left off
   * the tape since that one. What it no longer remembers does not show.
   */
  mayShow(pubkey: string, t: number): boolean {
    const h = this.history.get(pubkey)
    if (!h) return false
    // Before the oldest hidden move it still remembers, some let go may have come between: not shown (fail closed).
    if (h.hiddenDropped !== undefined && (h.hidden.length === 0 || t < h.hidden[0])) return false
    let shown = -Infinity, hidden = -Infinity
    for (const x of h.shown) if (x <= t && x > shown) shown = x
    for (const x of h.hidden) if (x <= t && x > hidden) hidden = x
    return shown > -Infinity && hidden < shown
  }

  private remember(pubkey: string, at: number, kind: 'shown' | 'hidden'): void {
    let h = this.history.get(pubkey)
    if (h) this.history.delete(pubkey)
    else h = { shown: [], hidden: [] }
    this.history.set(pubkey, h)
    const list = h[kind]
    list.push(at)
    if (list.length > HISTORY_KEPT) {
      const dropped = list.shift()!
      if (kind === 'hidden') h.hiddenDropped = Math.max(dropped, h.hiddenDropped ?? -Infinity)
    }
    if (this.history.size > SEEN_KEPT) this.history.delete(this.history.keys().next().value as string)
  }

  /** `near` lets block layers play (addLayer); without it they never do. */
  constructor(private opts: { near?: LayerNear } = {}) {}

  /** A move of `pubkey`'s at `at` was left off the tape (spec §8.13): its layers wait for a move that shows it again. */
  hide(pubkey: string, at: number): void {
    this.remember(pubkey, at, 'hidden')
    this.hiddenAt.delete(pubkey)
    this.hiddenAt.set(pubkey, at)
    if (this.hiddenAt.size > SEEN_KEPT) this.hiddenAt.delete(this.hiddenAt.keys().next().value as string)
  }

  /**
   * A block layer: a beat where its author's avatar was last shown, when it
   * is for a chunk round there and nothing hidden came between. Returns
   * whether it plays. Fed in signing order with the beats and the hidden moves.
   */
  addLayer(m: LayerMark): boolean {
    const near = this.opts.near
    const last = this.seen.get(m.pubkey)
    if (!near || !last || m.at < last.at) return false
    if ((this.hiddenAt.get(m.pubkey) ?? -Infinity) >= last.at) return false
    const a = last.action
    const chunk = near(m.lookupId, a.position, a.plane)
    if (!chunk) return false
    this.add(stayBeat(last, m, chunk))
    return true
  }

  /** A tape item: a shot of its own at once, nothing to wait for. */
  addItem(item: TapeItem): void {
    this.closed.push({ id: item.id, kind: item.kind, item, pubkey: item.pubkey, beats: [], start: item.at, end: item.at, offsets: [], length: itemLength(item) })
  }

  add(b: Beat): void {
    if (!b.stay) this.remember(b.pubkey, b.at, 'shown')
    this.seen.delete(b.pubkey)
    this.seen.set(b.pubkey, b)
    if (this.seen.size > SEEN_KEPT) this.seen.delete(this.seen.keys().next().value as string)
    const run = this.open.get(b.pubkey)
    if (run) {
      const last = run[run.length - 1]
      if (b.at - last.at > TRIP_GAP_S || b.at - run[0].at > MAX_SHOT_S || isJump(b) || b.afterHidden) {
        this.closed.push(shotOf(run))
        this.open.set(b.pubkey, [b])
        return
      }
      run.push(b)
      return
    }
    this.open.set(b.pubkey, [b])
  }

  /**
   * The shots ready to play, oldest start first, given that every beat signed
   * at or before `readTo` has been added. A shot is held back while any run
   * that started before it is still open, so the order never has to change
   * after a shot is handed out: an open run can only be followed by a shot
   * that starts later.
   */
  release(readTo: number): Shot[] {
    for (const [pk, run] of this.open) {
      const last = run[run.length - 1]
      if (readTo - last.at > TRIP_GAP_S || readTo - run[0].at > MAX_SHOT_S) {
        this.closed.push(shotOf(run))
        this.open.delete(pk)
      }
    }
    let earliestOpen = Infinity
    for (const run of this.open.values()) earliestOpen = Math.min(earliestOpen, run[0].at)
    this.closed.sort(byStart)
    const ready: Shot[] = []
    while (this.closed.length > 0 && this.closed[0].start <= earliestOpen) ready.push(this.closed.shift()!)
    return ready
  }
}

/**
 * Hand one window's moves, block layers and hidden moves to the director in
 * signing order: a layer is a candidate where the moves before it left its
 * author, and not after a hidden one (Director.addLayer, hide). In one
 * second, a hidden move goes first, then the moves, then the layers, so a
 * tagged move signed in the same second as a layer always stops it (ids
 * break ties within each).
 */
export function feedInOrder(d: Director, beats: readonly Beat[], layers: readonly LayerMark[], hidden: ReadonlyArray<{ pubkey: string; at: number; id: string }>): void {
  const all: Array<{ at: number; rank: number; id: string; run: () => void }> = [
    ...hidden.map((h) => ({ at: h.at, rank: 0, id: h.id, run: () => d.hide(h.pubkey, h.at) })),
    ...beats.map((b) => ({ at: b.at, rank: 1, id: b.id, run: () => d.add(b) })),
    ...layers.map((l) => ({ at: l.at, rank: 2, id: l.id, run: () => { d.addLayer(l) } })),
  ]
  all.sort((x, y) => x.at - y.at || x.rank - y.rank || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0))
  for (const e of all) e.run()
}

/**
 * A shot with the BUILDING candidates that will not play taken out (store/
 * useTv.ts beginShot, as it comes on screen, with stayPlays): its beats,
 * their times on screen, its end and length worked out again, so a layer
 * passed over holds the trip on screen not a moment. In place; returns
 * whether any beat is left (none: the shot is not played).
 */
export function pruneStays(shot: Shot, plays: (b: Beat) => boolean): boolean {
  if (!shot.beats.some((b) => b.stay && !plays(b))) return shot.beats.length > 0
  shot.beats = shot.beats.filter((b) => !b.stay || plays(b))
  if (shot.beats.length === 0) return false
  const prelude = shot.prelude ?? 0
  shot.offsets = beatOffsets(shot.beats).map((o) => o + prelude)
  // It starts where its first beat now is: the same for every viewer, since what plays is decided by the same checks.
  shot.start = shot.beats[0].at
  shot.end = shot.beats[shot.beats.length - 1].at
  shot.length = shot.offsets[shot.offsets.length - 1] + HOLD_S
  return true
}

/** A layer as a beat: a step of no length from where `last` left its avatar. */
export function stayBeat(last: Beat, m: LayerMark, chunk: ChunkBase): Beat {
  const a = last.action
  const action: ActionEvent = {
    id: m.id, pubkey: m.pubkey, createdAt: m.at, type: 'hop', name: 'hop', role: 'base',
    coordHex: a.coordHex, position: a.position, plane: a.plane, prevCoordHex: a.coordHex,
    genesisId: a.genesisId, previousId: a.id, proofHash: null, sector: a.sector,
  }
  return { id: m.id, pubkey: m.pubkey, at: m.at, action, from: { position: a.position, plane: a.plane }, stay: true, stayChunk: chunk }
}

function byStart(a: Shot, b: Shot): number {
  return a.start - b.start || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
}

/**
 * How a shot is framed: how far the camera stands from the avatar and how
 * steeply it looks down. One distance for every shot made every shot a wide
 * one (arkinox, 2026-10-18: "vary the zoom levels on the avatars so we get
 * some variety. i dont want all the shots to be far away"), so each shot
 * draws its own from its id: mostly close-ups and medium shots, some wide.
 * Drawn from the id rather than at random, so the same tape always cuts the
 * same way. The camera pushes in a little over the shot (`from` to `to`),
 * as a broadcast camera would.
 */
export interface Framing {
  /** Camera distance at the start and the end of the shot, in cells. */
  from: number
  to: number
  /** The angle down from straight overhead, radians. */
  polar: number
  name: 'close' | 'medium' | 'wide'
  /** Where the camera stands: above the avatar, level with it, or below looking up. */
  view: 'above' | 'side' | 'below'
  /** With the black sun in frame: the camera on the far side of the avatar from it. */
  sun: boolean
  /** Which way the camera goes round: 1 or -1. */
  spin: 1 | -1
}

/**
 * The share of shots taken some other way than from above: from the side,
 * close up, or from below (arkinox, 2026-10-18: "some could be randomly
 * from the side, closeup, or from below 20% of the time").
 */
export const VARIATION_SHARE = 0.2
/** The share of shots with the black sun in frame ("lets lean toward that angle 60% of the time"). */
export const SUN_SHARE = 0.6
/** A close-up variation's distance, in cells: nearer than any ordinary close shot. */
const CLOSE_UP = 4

const FRAMINGS: Array<{ name: Framing['name']; share: number; distance: number }> = [
  { name: 'close', share: 0.4, distance: 6 },
  { name: 'medium', share: 0.35, distance: 12 },
  { name: 'wide', share: 0.25, distance: 24 },
]
/** How much further out a shot starts than it ends: the push-in. */
const PUSH = 1.3

/**
 * A number in [0, 1) from a hex id and a salt (which 8 hex digits it reads),
 * the same every time: so the same tape always cuts, frames and films the
 * same way. The one copy every TV module uses (terrainShot, terrainCamera).
 */
export function idFraction(id: string, salt: number): number {
  const hex = id.slice(salt * 8, salt * 8 + 8).padEnd(8, '0')
  const n = parseInt(hex, 16)
  return Number.isFinite(n) ? n / 2 ** 32 : 0
}

export function shotFraming(id: string): Framing {
  const pick = idFraction(id, 0)
  let acc = 0
  let chosen = FRAMINGS[FRAMINGS.length - 1]
  for (const f of FRAMINGS) {
    acc += f.share
    if (pick < acc) { chosen = f; break }
  }
  // From above: between nearly overhead (0.35) and low over the shoulder (1.05).
  let polar = 0.35 + idFraction(id, 1) * 0.7
  let view: Framing['view'] = 'above'
  let distance = chosen.distance
  let name = chosen.name
  if (idFraction(id, 2) < VARIATION_SHARE) {
    const which = Math.floor(idFraction(id, 3) * 3)
    if (which === 0) { view = 'side'; polar = 1.4 + idFraction(id, 1) * 0.2 }
    else if (which === 1) { view = 'below'; polar = 2.0 + idFraction(id, 1) * 0.45 }
    else { name = 'close'; distance = CLOSE_UP }
  }
  return {
    from: distance * PUSH,
    to: distance,
    polar,
    name,
    view,
    sun: idFraction(id, 4) < SUN_SHARE,
    // Either way round ("allow orbit in both directions").
    spin: idFraction(id, 5) < 0.5 ? 1 : -1,
  }
}
