/**
 * usePortals.ts - entering a portal (owner, 2026-11-30, ruling B: "a
 * teleporter pad or portal starts an ordinary paid HOP to its destination";
 * DECK-0003 §1.20, §3.6).
 *
 * What it watches: the hidden shards around you whose item carries a
 * `portal` tag, and the windows in each build (a shard marked PORTAL, itself
 * or a part inside a frame), each as a box in whole gibsons (lib/portal.ts
 * portalBoxes). The walker is your cursor in WALK, which is where each step
 * shows you, and your head otherwise, so a HOP that lands in a window counts
 * as stepping into it.
 *
 * | What happens | What it does |
 * |---|---|
 * | a WALK step comes into a window's box, or passes through it | offers ENTER (`offer`): the destination, its distance and the hop's time |
 * | a HOP lands in a box | the same offer |
 * | you were already in the box (the page loaded there, the portal was found while you were in it, or you just arrived through it) | nothing until you leave it and come back |
 * | you move more than OFFER_KEEP gibsons from the window, or start watching someone, or look at history | the offer goes |
 * | ENTER | the walk's steps land first (WALK waits for its queue), WALK is left, and an ordinary HOP to the destination is committed, the whole route as AUTOMATIC runs it (useCyberspace hopTo): every check, proof, signature and HOSAKA quote is COMMIT's own. On landing, WALK comes back if you were walking (its gravity waits for your first press) |
 * | arriving | a faint ring where you landed, for you alone (`arrival`), and the offer to make a RETURN PORTAL here leading back (`returnOffer`), which nothing requires |
 *
 * Nothing here makes a signature, moves you or publishes anything by itself: ENTER is a
 * press, and the hop is the HOP's. Watching someone (spectate), your own
 * history, a free VIEW and BUILD never enter a portal.
 */

import { create } from 'zustand'
import type { Plane } from 'cyberspace-core'
import type { ShardModel } from 'sno-core/shards'
import { resolveParts, type Placed } from 'sno-core/parts'
import { settledPayload } from '../lib/parts'
import { positionHex } from '../lib/events'
import { useCalibration, recommendedHopHeight } from '../lib/calibration'
import type { Position } from '../lib/space'
import { originIsCorner } from '../lib/shardOrigin'
import { boxCentre, entered, gibsonsBetween, inBox, isPortal, portalBoxes, portalEta, portalTo, readPortalTag, type PortalBox, type PortalEta, type PortalTo } from '../lib/portal'
import { MAX_COMPUTE_HEIGHT, samePosition, useCyberspace } from './useCyberspace'
import { putBackSelect, useShards, type WorldItem } from './useShards'
import { SHARD_KIND } from '../lib/hidden'
import { poseAt } from '../lib/pose'
import { useWalk } from './useWalk'
import { moveInFlight, walkIdle } from './walkIdle'
import { useBuilder } from './useBuilder'
import { cancelSelect, dropPortalPrefill, endPortalDraft, portalPlaced, usePortalDraft } from './portalDraft'
import { BRIEF_TOAST_MS, useToast } from './useToast'

/** How far from you a portal is watched at all, in gibsons along any axis. */
export const WATCH_REACH = 4096n

/** How near a portal says its name on approach (`near`), in gibsons. */
export const APPROACH = 24n

/** How far you may wander from a window before its ENTER goes, in gibsons. */
export const OFFER_KEEP = 8n

/** How long ENTER waits for WALK's steps to land before it gives up, in ms. */
export const WALK_SETTLE_WAIT_MS = 20_000

/** How long the arrival ring shows, in ms. */
export const ARRIVAL_MS = 2_400

/** One portal around you: a hidden shard whose item names a destination, and its windows. */
export interface WorldPortal {
  key: string
  at: Position
  plane: Plane
  to: PortalTo
  boxes: PortalBox[]
  mine: boolean
  /** Drawn from its gibson's low corner (DECK-0003 §1.21): where its windows look from (scene/PortalMirrors farEnd). */
  corner?: boolean
}

export interface PortalOffer {
  key: string
  /** The portal itself: where its item is, and its windows. What a RETURN PORTAL leads back to. */
  portal: { at: Position; plane: Plane; boxes: PortalBox[] }
  to: PortalTo
  /** Where you were when you entered: what RETURN leads back to. */
  from: Position
  fromPlane: Plane
  distance: bigint
  eta: PortalEta
}

export interface ReturnOffer {
  to: PortalTo
  boxes: PortalBox[]
  /** Where you arrived, and in which plane: the region a portal leading back is looked for in. */
  near: Position
  nearPlane: Plane
}

/** The height of the region round where you arrived in which a portal leading back makes RETURN PORTAL unneeded (owner, 2026-11-30). */
export const RETURN_REGION = 12

/** How near the portal you came through a destination must be to count as leading back to it, outside its windows, in gibsons. */
export const RETURN_MATCH = 16n

/**
 * Whether a portal around where you arrived already leads back to the one you
 * came through: one hidden in the same aligned 2^RETURN_REGION region as
 * `ret.near`, in the plane you arrived in, whose destination is in that
 * portal's windows or within RETURN_MATCH gibsons of it, in its plane.
 */
export function returnCovered(ret: ReturnOffer, portals: readonly WorldPortal[]): boolean {
  const h = BigInt(RETURN_REGION)
  const region = (p: Position): string => `${p.x >> h}:${p.y >> h}:${p.z >> h}`
  const here = region(ret.near)
  return portals.some((p) => p.plane === ret.nearPlane && region(p.at) === here && p.to.plane === ret.to.plane
    && (within(p.to.position, ret.to.position, RETURN_MATCH) || ret.boxes.some((b) => inBox(p.to.position, b))))
}

export interface PortalNear {
  key: string
  to: PortalTo
  distance: bigint
  eta: PortalEta
}

interface PortalsState {
  portals: WorldPortal[]
  near: PortalNear | null
  offer: PortalOffer | null
  /** ENTER pressed and the hop not yet landed or stopped. */
  entering: boolean
  /**
   * After arriving through a portal: the offer of a RETURN PORTAL here,
   * leading to the portal you came through (`to`, its location; `boxes`, its
   * windows), made while you were in the h12 region around `near`. Dropped
   * once a portal in that region already leads back to it (returnCovered).
   */
  returnOffer: ReturnOffer | null
  arrival: { at: Position; plane: Plane; t: number } | null
  enter: () => Promise<void>
  dismiss: () => void
  dismissReturn: () => void
}

export const usePortals = create<PortalsState>((set) => ({
  portals: [],
  near: null,
  offer: null,
  entering: false,
  returnOffer: null,
  arrival: null,
  enter: () => enterPortal(),
  dismiss: () => set({ offer: null }),
  dismissReturn: () => set({ returnOffer: null }),
}))

/** Window boxes kept per shard, measured from its origin (lib/portal.ts portalBoxes at 0). */
const boxesOf = new WeakMap<ShardModel, PortalBox[]>()
const ORIGIN: Position = { x: 0n, y: 0n, z: 0n }

/** What a build's parts resolve to from what is in hand: carried, your own, or fetched already (the world draw fetches the rest). */
async function placedNow(shard: ShardModel, author: string | null): Promise<{ placed: Placed[]; whole: boolean }> {
  if (!shard.parts?.length) return { placed: [], whole: true }
  const placed = await resolveParts(shard, (ref) => Promise.resolve(settledPayload(ref, true) ?? null), { author })
  const whole = !placed.some(function gone(p): boolean { return p.missing === 'unreachable' || p.children.some(gone) })
  return { placed, whole }
}

/** A shard's window boxes from its origin: kept once every part it places was in hand. */
export async function localBoxes(shard: ShardModel, author: string | null): Promise<PortalBox[]> {
  const kept = boxesOf.get(shard)
  if (kept) return kept
  if (!shard.parts?.length) {
    const boxes = isPortal(shard) ? portalBoxes(shard, [], ORIGIN) : []
    boxesOf.set(shard, boxes)
    return boxes
  }
  const { placed, whole } = await placedNow(shard, author)
  const boxes = portalBoxes(shard, placed, ORIGIN)
  if (whole) boxesOf.set(shard, boxes)
  return boxes
}

function shift(b: PortalBox, at: Position): PortalBox {
  return { lo: { x: b.lo.x + at.x, y: b.lo.y + at.y, z: b.lo.z + at.z }, hi: { x: b.hi.x + at.x, y: b.hi.y + at.y, z: b.hi.z + at.z }, thin: b.thin }
}

/** Whether `a` is within `r` gibsons of `b` along every axis. */
function within(a: Position, b: Position, r: bigint): boolean {
  const d = (u: bigint, v: bigint): bigint => (u > v ? u - v : v - u)
  return d(a.x, b.x) <= r && d(a.y, b.y) <= r && d(a.z, b.z) <= r
}

/** The gibsons from `p` to the nearest point of a box, along the worst axis. */
export function boxGap(p: Position, b: Pick<PortalBox, 'lo' | 'hi'>): bigint {
  let gap = 0n
  for (const k of ['x', 'y', 'z'] as const) {
    const g = p[k] < b.lo[k] ? b.lo[k] - p[k] : p[k] > b.hi[k] ? p[k] - b.hi[k] : 0n
    if (g > gap) gap = g
  }
  return gap
}

/** The portals among the world's items around `at` in `plane`, with the windows each build holds. */
export async function portalsAround(items: readonly WorldItem[], at: Position, plane: Plane): Promise<WorldPortal[]> {
  const out: WorldPortal[] = []
  for (const w of items) {
    if (w.type !== 'shard' || !w.shard || w.plane !== plane) continue
    // Only a hidden shard's own item, kind 3330, says where it leads (DECK-0003 §3.6): never a
    // public object a LIVE LINK places, whose tags are its author's and anyone's to read.
    if (w.event?.kind !== SHARD_KIND) continue
    const to = readPortalTag(w.event.tags)
    if (!to) continue
    const author = w.shard.author ?? w.author ?? null
    // A shard snapped to the Earth turns its windows with it (lib/portal.ts portalBoxes).
    const boxes = w.shard.up && w.plane === 0
      ? portalBoxes(w.shard, (await placedNow(w.shard, author)).placed, w.at, poseAt(w.at, w.shard.spin))
      : (await localBoxes(w.shard, author)).map((b) => shift(b, w.at))
    // Near by its windows, not its origin: a frame can place its window far from its own centre.
    if (boxes.some((b) => boxGap(at, b) <= WATCH_REACH)) out.push({ key: w.key, at: w.at, plane: w.plane, to, boxes, mine: w.mine, corner: originIsCorner(w.shard) })
  }
  return out
}

/** Where the walker is, and whether a portal may be entered from here at all. */
export function walkerNow(cs = useCyberspace.getState()): { at: Position; plane: Plane; walking: boolean } | null {
  if (!cs.atHead() || cs.spectate !== null || cs.exploreIndex !== null || cs.transit !== null) return null
  if (cs.viewing() || useBuilder.getState().active) return null
  return cs.walking ? { at: cs.cursor, plane: cs.plane, walking: true } : { at: cs.position, plane: cs.headPlane, walking: false }
}

/** The ids of the boxes the walker is inside, and of the boxes known: a box first known with the walker in it offers nothing. */
const inside = new Set<string>()
const known = new Set<string>()
let prev: { at: Position; plane: Plane } | null = null

function etaTo(from: Position, to: PortalTo): PortalEta {
  return portalEta(from, to.position, to.plane, Math.min(MAX_COMPUTE_HEIGHT, recommendedHopHeight()), useCalibration.getState().cantorMsByHeight)
}

/**
 * One look at the walker against the portals (called on every change of
 * where it is, and when the portals change). Exported for tests.
 */
export function checkPortals(): void {
  const s = usePortals.getState()
  const w = walkerNow()
  if (!w) {
    prev = null
    if (s.offer || s.near) usePortals.setState({ offer: null, near: null })
    return
  }
  const from = prev && prev.plane === w.plane ? prev.at : null
  prev = { at: w.at, plane: w.plane }
  let offer = s.offer
  let near: PortalNear | null = null
  let nearGap: bigint | null = null
  const seen = new Set<string>()
  for (const p of s.portals) {
    if (p.plane !== w.plane) continue
    let gap: bigint | null = null
    p.boxes.forEach((b, i) => {
      const id = `${p.key}#${i}`
      seen.add(id)
      const now = inBox(w.at, b)
      const g = boxGap(w.at, b)
      if (gap === null || g < gap) gap = g
      if (!known.has(id)) {
        known.add(id)
        if (now) inside.add(id)
        return
      }
      const was = inside.has(id)
      // A WALK step that jumps clean across a thin window still went through it; a HOP is judged where it lands.
      const came = now || (w.walking && entered(from, w.at, b))
      if (now) inside.add(id)
      else inside.delete(id)
      // Never while a move is on its way (an automatic route landing step by step), outside WALK.
      if (was || !came || s.entering || (!w.walking && moveInFlight())) return
      offer = { key: p.key, portal: { at: p.at, plane: p.plane, boxes: p.boxes }, to: p.to, from: { ...w.at }, fromPlane: w.plane, distance: gibsonsBetween(w.at, p.to.position), eta: etaTo(w.at, p.to) }
    })
    if (gap !== null && gap <= APPROACH && (nearGap === null || gap < nearGap)) {
      nearGap = gap
      near = { key: p.key, to: p.to, distance: gibsonsBetween(w.at, p.to.position), eta: etaTo(w.at, p.to) }
    }
  }
  for (const id of [...known]) if (!seen.has(id)) { known.delete(id); inside.delete(id) }
  // Wandered off: the offer goes.
  if (offer && !s.entering) {
    const p = s.portals.find((x) => x.key === offer!.key)
    if (!p || p.plane !== w.plane || p.boxes.every((b) => boxGap(w.at, b) > OFFER_KEEP)) offer = null
  }
  // A portal found here that already leads back: RETURN PORTAL is not needed.
  const ret = s.returnOffer && returnCovered(s.returnOffer, s.portals) ? null : s.returnOffer
  if (offer !== s.offer || !sameNear(near, s.near) || ret !== s.returnOffer) usePortals.setState({ offer, near, returnOffer: ret })
}

function sameNear(a: PortalNear | null, b: PortalNear | null): boolean {
  if (a === b) return true
  if (!a || !b) return false
  return a.key === b.key && a.distance === b.distance && a.eta.seconds === b.eta.seconds
}

/** Forget what was inside and known (a new identity, tests). */
export function resetPortalWatch(): void {
  inside.clear()
  known.clear()
  prev = null
  awaitingReturn = null
  dropPortalPrefill()
  usePortals.setState({ portals: [], near: null, offer: null, entering: false, returnOffer: null, arrival: null })
}

let indexRun = 0
let indexedAt: { at: Position; plane: Plane } | null = null
let indexedItems: readonly WorldItem[] | null = null

/**
 * The RETURN PORTAL offer for an arrival, held until the portals round where
 * you arrived have been indexed: offered at once, it was checked against the
 * portals round where you left, and showed, then went (review of #1013).
 */
let awaitingReturn: ReturnOffer | null = null

/** Whether the index was built round `ret`'s arrival, so RETURN can be checked against it. */
function indexedFor(ret: ReturnOffer): boolean {
  return !!indexedAt && indexedAt.plane === ret.nearPlane && within(indexedAt.at, ret.near, WATCH_REACH / 4n)
}

/** Build the portal index again (when the world's items change, or the walker has gone far). */
export async function indexPortals(force = false): Promise<void> {
  const w = walkerNow()
  if (!w) return
  const items = useShards.getState().worldItems()
  if (!force && items === indexedItems && indexedAt && indexedAt.plane === w.plane && within(indexedAt.at, w.at, WATCH_REACH / 4n)) return
  indexedItems = items
  indexedAt = { at: { ...w.at }, plane: w.plane }
  const run = ++indexRun
  const portals = await portalsAround(items, w.at, w.plane)
  if (run !== indexRun) return
  // An arrival's RETURN offer, now that the portals round it are known.
  const ret = awaitingReturn && indexedFor(awaitingReturn) ? awaitingReturn : null
  if (ret) awaitingReturn = null
  usePortals.setState(ret ? { portals, returnOffer: returnCovered(ret, portals) ? null : ret } : { portals })
  checkPortals()
}

/** How often a wait looks again with no change to wake it (waitFor). */
export const WAIT_LOOK_MS = 1_000

function waitFor(done: () => boolean, ms: number): Promise<boolean> {
  if (done()) return Promise.resolve(true)
  return new Promise((resolve) => {
    let timer: ReturnType<typeof setTimeout> | null = null
    let finished = false
    const stop = (ok: boolean): void => { if (finished) return; finished = true; if (timer !== null) clearTimeout(timer); clearInterval(beat); unsubA(); unsubB(); resolve(ok) }
    const look = (): void => { if (done()) stop(true) }
    const unsubA = useCyberspace.subscribe(look)
    const unsubB = useWalk.subscribe(look)
    const beat = setInterval(look, WAIT_LOOK_MS)
    timer = setTimeout(() => stop(done()), ms)
  })
}

// moveInFlight and walkIdle live in store/walkIdle.ts (Cyberspace TV reads them too), exported here as before.
export { moveInFlight, walkIdle }

/**
 * What WALK is re-entered with after a portal's hop, so the scene opens in WALK as it was left; past the tour MAIN, which
 * walks, never WALK as a mode of its own (owner, 2026-12-03: only MAIN and VIEW). Replaced in tests.
 */
export async function walkAgainAfterPortal(): Promise<void> {
  // Past the tour you fall as soon as you are out, as after any press of yours: ENTER was one.
  const [m, o] = await Promise.all([import('./padMode'), import('./modeOrder')])
  if (o.customModesApply()) m.enterTerrainMode()
  else m.enterWalk({ noFall: true })
}
let rewalk: () => void | Promise<void> = walkAgainAfterPortal
export function setRewalk(fn: () => void | Promise<void>): void { rewalk = fn }

/**
 * ENTER: the offered portal's hop. Steps WALK still owes land first, then the
 * ordinary commit goes to the destination (useCyberspace hopTo). Resolves
 * when the hop lands or stops.
 */
export async function enterPortal(): Promise<void> {
  const s = usePortals.getState()
  const offer = s.offer
  if (!offer || s.entering) return
  const cs = useCyberspace.getState()
  if (!walkerNow(cs)) return
  const wasWalking = cs.walking
  // A move already on its way (an automatic route, a proof, a HOSAKA job) is never taken over.
  if (!wasWalking && moveInFlight()) {
    useToast.getState().show({ label: 'PORTAL', meta: 'A move is under way.', mark: 'place', ms: BRIEF_TOAST_MS })
    return
  }
  usePortals.setState({ entering: true })
  const done = (patch: Partial<PortalsState> = {}): void => usePortals.setState({ entering: false, ...patch })
  // WALK (MAIN) opens again while `entering` still stands: let go first, the watcher of an empty HOP (store/mainOrView.ts)
  // opened MAIN before this did, as a thing the app does by itself, and you hung in the air until a press of your own.
  const walkAgain = async (): Promise<void> => {
    if (!wasWalking) return
    try { await rewalk() } catch { /* the watcher opens MAIN */ }
  }
  // A hop that does not land (refused, cancelled with X, a declined signature): WALK comes back as it was.
  const giveUp = async (): Promise<void> => { await walkAgain(); done() }
  if (wasWalking) {
    useWalk.getState().settle()
    if (!(await waitFor(walkIdle, WALK_SETTLE_WAIT_MS))) {
      useToast.getState().show({ label: 'PORTAL', meta: 'WALK is still landing its steps. Try again.', mark: 'walk', ms: BRIEF_TOAST_MS })
      done()
      return
    }
    useWalk.getState().exit()
  }
  const to = offer.to
  await useCyberspace.getState().hopTo(to.position, to.plane)
  const arrived = (): boolean => {
    const n = useCyberspace.getState()
    return samePosition(n.position, to.position) && n.headPlane === to.plane
  }
  // hopTo returns once COMMIT has started the move, or quietly when it did not
  // (a plane switch held, a refusal): with nothing on its way, it is over.
  if (!arrived() && !moveInFlight()) { await giveUp(); return }
  // Nothing on its way any more and not there; looked at on every change, and each second besides, so ENTER never sticks.
  const stopped = (): boolean => useCyberspace.getState().proof.status === 'infeasible' || !moveInFlight()
  const ok = await waitFor(() => arrived() || stopped(), 24 * 60 * 60 * 1000)
  if (!ok || !arrived()) { await giveUp(); return }
  await walkAgain()
  // The way back leads to the portal you came through, where it is hidden (owner, 2026-11-30).
  // Offered once the portals round the arrival are indexed (indexPortals), never against those round where you left.
  awaitingReturn = { to: portalTo(positionHex(offer.portal.at, offer.portal.plane)), boxes: offer.portal.boxes, near: { ...to.position }, nearPlane: to.plane }
  done({ offer: null, returnOffer: null, arrival: { at: { ...to.position }, plane: to.plane, t: Date.now() } })
  void indexPortals(true)
}

let watching: (() => void) | null = null

/**
 * Start watching (App, once): the walker against the portals, and the
 * index as the world's items change. Returns what stops it.
 */
export function watchPortals(): () => void {
  if (watching) return watching
  let idx: ReturnType<typeof setTimeout> | null = null
  const soon = (force = false): void => {
    if (idx !== null) return
    idx = setTimeout(() => { idx = null; void indexPortals(force) }, 150)
  }
  const unA = useCyberspace.subscribe((n, o) => {
    if (n.identity.pubkey !== o.identity.pubkey) { resetPortalWatch(); soon(true); return }
    // The cursor moved after CONFIRM (a retry after a refusal, a price declined): the portal goes where its ghost now is.
    if (n.cursor !== o.cursor && usePortalDraft.getState().spot) usePortalDraft.setState({ spot: null })
    if (n.cursor !== o.cursor || n.position !== o.position || n.plane !== o.plane || n.headPlane !== o.headPlane || n.walking !== o.walking || n.spectate !== o.spectate || n.exploreIndex !== o.exploreIndex || n.focus !== o.focus) {
      checkPortals()
      soon()
    }
  })
  const unB = useShards.subscribe((n, o) => {
    if (n.mine !== o.mine || n.discovered !== o.discovered) soon(true)
    // The PORTAL row's draft lives as long as its deploy (store/portalDraft.ts): over, the next seeds afresh;
    // placed on SELECT, the copy lined up after picks its own endpoint.
    if (n.pending === null && o.pending !== null) endPortalDraft()
    else if (n.deployStatus === 'done' && o.deployStatus !== 'done') portalPlaced()
  })
  const unC = useBuilder.subscribe((n, o) => {
    if (n.active === o.active) return
    // BUILD over: a RETURN lined up and never placed is not carried into the next one.
    if (!n.active) dropPortalPrefill()
    checkPortals()
  })
  soon(true)
  watching = () => { unA(); unB(); unC(); if (idx !== null) clearTimeout(idx); watching = null }
  return watching
}

/**
 * Just above the top of the window nearest the walker, along cyberspace +Y: where its name is drawn, clear of the
 * window. Read from the window's box, which holds the gibsons the window is drawn over whichever origin its shard
 * is drawn from (lib/portal.ts portalBoxes, DECK-0003 §1.21), so a "corner" portal's name sits over it as well.
 */
export function windowTop(p: Pick<WorldPortal, 'boxes'>, at: Position): Position {
  let best = p.boxes[0]
  let gap = boxGap(at, best)
  for (const b of p.boxes) { const g = boxGap(at, b); if (g < gap) { gap = g; best = b } }
  const c = boxCentre(best)
  return { x: c.x, y: best.hi.y + 1n, z: c.z }
}

/**
 * CONFIRM (the deploy bar's action during SELECT): the endpoint is the centre
 * of the cursor's cell, in the plane the build view shows; the cursor goes
 * back to where the portal was aimed, and the portal is hidden where HIDE
 * held it, its tag leading there. The deploy does all of it (useShards
 * deploy), so Space and the pad's PLACE confirm the same way.
 */
export function confirmPortalSelect(): void {
  if (usePortalDraft.getState().selecting) void useShards.getState().deploy()
}

/** CANCEL during SELECT: back to aiming the portal where it was. */
export function cancelPortalSelect(): void {
  const held = cancelSelect()
  if (held) putBackSelect(held)
}
