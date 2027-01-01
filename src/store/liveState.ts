/**
 * liveState.ts - live movement in the app: people near you seen as they move,
 * and you by them (owner, 2026-12-22; the draft DECK "Live state";
 * lib/live/link.ts does the talking, lib/live/viewer.ts the drawing).
 *
 * IT DECIDES NOTHING. A live place is a picture. It is kept here, in viewers,
 * and handed to nothing but the scene's drawing of other people: never to
 * usePresence, chainStand, a target, a distance, a game or a door. Nobody
 * appears because of it: only somebody whose chain already stands here is
 * drawn by it, and never far from there.
 *
 * WHEN YOU ARE TOLD OF (`mayTell`): LIVE, with Share live movement on (the
 * default), your chain public and whole. Never while LOCAL, in the tutorial, in
 * a game, on a ride, with a chain held back or in conflict, on Cyberspace TV,
 * or with the tab hidden. LOCAL is every window's: the saved choice is read
 * again before each message, in case another window's has not been heard yet.
 *
 * THE SIGNER is asked to vouch for this device once for a login, LIVE turned
 * on or the switch turned on, and never because somebody was heard: at once,
 * or, when it could not be asked within a minute, at the next pause in the
 * play (`pausing`; lib/live/link.ts). Without a voucher you only watch.
 *
 * WHERE THE RELAY DOES NOT TAKE IT, all of this comes to one refused message
 * and one subscription an hour, and everybody is drawn as before.
 *
 * THE ONE YOU SPECTATE is heard as well, however far (owner, 2027-01-01: a
 * spectator 19,900 AU away saw him standing the wrong way up on a Mossweave
 * ceiling). Their rooms are listened to, never spoken in (lib/live/link.ts
 * `watched`), and they are drawn by the same viewer as anyone near you, held
 * to their spectated chain as presence holds the others to theirs: the head of
 * that chain, in its own plane (`watchedNow`). scene/Avatar.tsx draws them.
 */

import { create } from 'zustand'
import { clockVersion, noteMoving, worldNow } from '../lib/worldClock'
import { hexToBytes, type NostrEvent } from '../lib/events'
import { CYBERSPACE_RELAY, publishLive, subscribeOne } from '../lib/relay'
import { changeCached, readCachedOrFail } from '../lib/deviceCache'
import { loadFastVerify, verifyFast } from '../lib/fastVerify'
import { signLive } from '../lib/signers'
import { ABOARD } from '../lib/live/message'
import { LiveLink } from '../lib/live/link'
import type { KeptSession } from '../lib/live/session'
import { DRAWN_LIVE, DRAWN_LIVE_KEPT, HEARD_MS, LEASH, LIVE_KIND, NEAR, ROOM_HEIGHT } from '../lib/live/tuning'
import type { Quat } from '../lib/live/turn'
import { LiveViewer, type ChainStand, type Drawn } from '../lib/live/viewer'
import type { ClearLine, LiveFrame } from '../lib/live/writer'
import { avatarInBuild } from '../lib/buildCursor'
import { holdingBroadcast } from '../lib/noBroadcast'
import { signerRefused } from '../lib/signWithin'
import type { Position } from '../lib/space'
import { isBroadcast } from '../lib/tv/broadcast'
import type { RegionRequest, RegionResponse } from '../workers/region.worker'
import { hiddenIn, hideChoiceFor } from './avatarHide'
import { liveShare } from './hudSwitches'
import { MAX_COMPUTE_HEIGHT, savedLocal, useCyberspace } from './useCyberspace'
import { useGame } from './useGame'
import { useMutes } from './useMutes'
import { usePresence, type Person } from './usePresence'
import { useTerrain } from './useTerrain'
import { useTv } from './useTv'
import { sightLine, wallItemsAt, type WallItem } from './walkWalls'

/** What is drawn of the people live now, by pubkey: the same object for as long as they are, filled in place every frame. */
export const useLiveDrawn = create<{ drawn: Readonly<Record<string, Drawn>> }>(() => ({ drawn: {} }))

/** What live state draws of somebody, or undefined: then they are drawn from their chain, as ever. */
export const useLiveOf = (pubkey: string): Drawn | undefined => useLiveDrawn((s) => s.drawn[pubkey])

// ---------- Whether you are told of ----------

/** Whether your body may be told of now. Every way your place may not be public is here. */
export function mayTell(): boolean {
  const s = useCyberspace.getState()
  const me = s.identity.pubkey
  return s.live
    && liveShare.onFor(me)
    && s.genesisId !== null
    && !s.held && s.chainConflict === null
    && s.transit === null
    && !holdingBroadcast(me)
    && useGame.getState().session === null
}

/** Whether anything live is heard at all: not on Cyberspace TV, whatever shows it, nor in a tab nobody sees. */
export function mayHear(): boolean {
  return !isBroadcast() && !useTv.getState().on && (typeof document === 'undefined' || document.visibilityState !== 'hidden')
}

// ---------- The rooms' keys, off the main thread ----------

let worker: Worker | null = null
let asked = 0
const answers = new Map<number, (k: { lookupId: string; key: Uint8Array } | null) => void>()

function roomKey(base: Position): Promise<{ lookupId: string; key: Uint8Array } | null> {
  if (!worker) {
    worker = new Worker(new URL('../workers/region.worker.ts', import.meta.url), { type: 'module' })
    worker.addEventListener('message', (e: MessageEvent<RegionResponse>) => {
      const m = e.data, tell = answers.get(m.id)
      if (!tell) return
      answers.delete(m.id)
      tell(m.type === 'key' ? { lookupId: m.key.lookupId, key: hexToBytes(m.key.keyHex) } : null)
    })
  }
  return new Promise((resolve) => {
    const id = ++asked
    answers.set(id, resolve)
    const ask: RegionRequest = { id, x: String(base.x), y: String(base.y), z: String(base.z), heights: [ROOM_HEIGHT], maxComputeHeight: MAX_COMPUTE_HEIGHT }
    worker!.postMessage(ask)
  })
}

// ---------- The session keys kept on this device ----------

const SESSIONS = 'live-sessions'
let writing: Promise<unknown> = Promise.resolve()
/** Rejects when the store will not open: it is asked again later, and nothing in it is taken for gone. */
const readSessions = async (): Promise<Record<string, unknown>> => {
  await writing
  const all = await readCachedOrFail(SESSIONS)
  return all && typeof all === 'object' ? all as Record<string, unknown> : {}
}
function writeSession(identity: string, kept: KeptSession | null, was?: string): void {
  writing = writing.then(() => changeCached(SESSIONS, (all) => {
    const next = { ...(all && typeof all === 'object' ? all as Record<string, Partial<KeptSession> | undefined> : {}) }
    if (kept) next[identity] = kept
    else if (identity in next && (was === undefined || next[identity]?.secret === was)) delete next[identity]
    else return undefined
    return next
  })).catch(() => { /* kept in memory for this visit */ })
}

/** One window asks the signer at a time; one that had to wait only looks at what came of it. */
async function askAlone(identity: string, ask: (first: boolean) => Promise<boolean>): Promise<boolean> {
  const run = async (first: boolean): Promise<boolean> => { const got = await ask(first); await writing; return got }
  const locks = typeof navigator !== 'undefined' ? (navigator as Navigator & { locks?: LockManager }).locks : undefined
  if (!locks) return run(true)
  const name = `onosendai:live-voucher:${identity}`
  const got: boolean | null = await locks.request(name, { ifAvailable: true }, async (lock) => (lock ? run(true) : null))
  return got ?? locks.request(name, async () => run(false))
}

// ---------- Walls ----------

/** The walls round a place, asked for again now and then: a person drawn live asks every frame. */
let walls: { items: WallItem[]; plane: number; x: bigint; y: bigint; z: bigint; at: number } | null = null
const WALLS_MS = 500
const WALLS_NEAR = 16n
const apart = (a: bigint, b: bigint): boolean => (a > b ? a - b : b - a) > WALLS_NEAR

/** Whether the way between two places is clear of the walls this device knows: from the middle of one gibson to another's, as WALK's own anchors ask (sightLine). One still being built is no wall yet. */
const clearIn = (plane: () => number): ClearLine => (o, ax, ay, az, bx, by, bz) => {
  const X = Math.floor(ax), Y = Math.floor(ay + 0.5), Z = Math.floor(az), U = Math.floor(bx), V = Math.floor(by + 0.5), W = Math.floor(bz)
  if (X === U && Y === V && Z === W) return true
  if (![X, Y, Z, U, V, W].every(Number.isSafeInteger)) return true
  const a: Position = { x: o.x + BigInt(X), y: o.y + BigInt(Y), z: o.z + BigInt(Z) }
  const now = performance.now(), p = plane()
  if (!walls || walls.plane !== p || now - walls.at > WALLS_MS || apart(walls.x, a.x) || apart(walls.y, a.y) || apart(walls.z, a.z)) walls = { items: wallItemsAt(p, a), plane: p, ...a, at: now }
  const met = sightLine(a, { x: o.x + BigInt(U), y: o.y + BigInt(V), z: o.z + BigInt(W) }, walls.items)
  return met === null || met.wait
}

// ---------- The people ----------

interface Shown { viewer: LiveViewer; actionId: string; heardAt: number; distance: number; settledAt: number }
const people = new Map<string, Shown>()
/** Drawn by the chain alone this long, with nothing left to blend, and they are handed back to today's drawing. */
const SETTLED_MS = 1_500
/** Somebody drawn live stays so until this much farther than NEAR. */
const NEAR_KEPT = NEAR * 1.25
/** Near enough by their chain that live messages could be drawn of them soon. */
const FOLLOWED = 1_536
/** What the scene knows and this store does not: which items it has a model for, and which way somebody it draws is turned; your own body, to be forgotten with the identity it was; and whether a panel, a menu or a dialog is open over it. */
let scene: { draws: (item: string) => boolean; turnOf: (pubkey: string) => Quat | null; forget: () => void; panelOpen: () => boolean } = { draws: () => false, turnOf: () => null, forget: () => {}, panelOpen: () => false }
export function setLiveScene(s: typeof scene): void { scene = s }

const standOf = (p: Person): ChainStand => ({ position: p.position, at: p.lastActive, kind: p.type, plane: p.plane as 0 | 1 })

/** The one you spectate, by the chain the spectation holds: its head, where a rejected proof stops it (avatarInBuild). */
interface Watched { pubkey: string; stand: ChainStand; actionId: string }
let watchedMemo: { chain: unknown; pubkey: string; out: Watched | null } | null = null
/**
 * Whom you spectate and where their chain stands, or null: nobody, their chain not in hand yet (where they were last
 * seen is no chain position), or presence holding them on a broken chain.
 */
export function watchedNow(): Watched | null {
  const s = useCyberspace.getState()
  const pubkey = s.spectate?.pubkey
  if (!pubkey || pubkey === s.identity.pubkey || usePresence.getState().people[pubkey]?.frozen) return null
  const chain = s.focusChain()
  if (watchedMemo && watchedMemo.chain === chain && watchedMemo.pubkey === pubkey) return watchedMemo.out
  const head = chain[chain.length - 1]
  const at = head ? avatarInBuild(s, null) : null
  const out = head && at ? { pubkey, actionId: head.id, stand: { position: at.position, at: head.createdAt, kind: head.type, plane: at.plane as 0 | 1 } } : null
  watchedMemo = { chain, pubkey, out }
  return out
}

/** The presence list the viewers were last made from. */
let madeFrom: Readonly<Record<string, Person>> | null = null

/**
 * The chain's word on who is here: a viewer for each, told of every movement
 * action as it comes, so that live state takes over from wherever today's
 * glide has them. Nobody else ever has one, and there are none until the relay
 * is known to take live state.
 */
function follow(now: number): void {
  const here = usePresence.getState().people
  if (here !== madeFrom && link?.state === 'open') {
    madeFrom = here
    const s = useCyberspace.getState()
    for (const p of Object.values(here)) if (p.plane === s.headPlane && near(p.position, s.position)) personOf(p.pubkey)
  }
  const w = watchedNow()
  for (const [pk, s] of people) {
    // The one you spectate: by the chain the spectation holds.
    if (w && pk === w.pubkey) {
      if (w.actionId !== s.actionId) { s.actionId = w.actionId; s.viewer.chain(w.stand, now) }
      continue
    }
    const p = here[pk]
    // Gone, or standing on a broken chain: today's drawing has them.
    if (!p || p.frozen) { people.delete(pk); show(pk, null); continue }
    if (p.actionId !== s.actionId) { s.actionId = p.actionId; s.viewer.chain(standOf(p), now) }
  }
}

const near = (a: Position, b: Position, within = FOLLOWED): boolean => Math.hypot(Number(a.x - b.x), Number(a.y - b.y), Number(a.z - b.z)) <= within

/** Whether somebody's chain, whole, stands by a place in your plane: as near as it must be for them to be drawn there. */
function standsBy(pubkey: string, at: Position, within = LEASH): boolean {
  const w = watchedNow()
  if (w && w.pubkey === pubkey) return near(w.stand.position, at, within)
  const p = usePresence.getState().people[pubkey]
  return !!p && !p.frozen && p.plane === useCyberspace.getState().headPlane && near(p.position, at, within)
}

function personOf(pubkey: string): Shown | null {
  const held = people.get(pubkey)
  if (held) return held
  if (pubkey === useCyberspace.getState().identity.pubkey) return null
  const w = watchedNow()
  const p = usePresence.getState().people[pubkey]
  const by = w && w.pubkey === pubkey ? { stand: w.stand, actionId: w.actionId } : p && !p.frozen ? { stand: standOf(p), actionId: p.actionId } : null
  if (!by) return null
  const plane = (): number => (watchedNow()?.pubkey === pubkey ? watchedNow()!.stand.plane : usePresence.getState().people[pubkey]?.plane ?? 0)
  const made: Shown = { viewer: new LiveViewer(by.stand, { clear: clearIn(plane), knows: (item) => scene.draws(item), turn: scene.turnOf(pubkey) ?? undefined }), actionId: by.actionId, heardAt: -Infinity, distance: Infinity, settledAt: 0 }
  people.set(pubkey, made)
  return made
}

function show(pubkey: string, d: Drawn | null): void {
  const { drawn } = useLiveDrawn.getState()
  if ((drawn[pubkey] ?? null) === d) return
  const next = { ...drawn }
  if (d) next[pubkey] = d
  else delete next[pubkey]
  useLiveDrawn.setState({ drawn: next })
}

/** Whether somebody this far is among those drawn live: near enough, and not one too many. */
function drawnLive(s: Shown, pubkey: string, distance: number, now: number): boolean {
  // The one you spectate always: LiveViewer holds them within LEASH of their chain.
  if (watchedNow()?.pubkey === pubkey) return true
  const already = now - s.heardAt < HEARD_MS
  if (distance > (already ? NEAR_KEPT : NEAR)) return false
  let nearer = 0
  for (const [pk, o] of people) if (pk !== pubkey && now - o.heardAt < HEARD_MS && o.distance < distance) nearer++
  return nearer < (already ? DRAWN_LIVE_KEPT : DRAWN_LIVE)
}

/** Everybody drawn live, one frame on. Before anything in the scene reads them. */
export function stepLivePeople(now: number): void {
  if (!link) return
  follow(now)
  for (const [pk, s] of people) {
    const d = s.viewer.at(now)
    if (d.source !== 'chain' || d.blending) s.settledAt = now
    if (d.source !== 'chain') show(pk, d)
    else if (now - s.settledAt > SETTLED_MS) show(pk, null)
  }
}

// ---------- The link ----------

let link: LiveLink | null = null
let myPlane = 0
/** Whether the clock is being kept right for this (lib/worldClock.ts): what is told and heard is told by it. */
let clocked = false
function keepClock(on: boolean): void {
  if (on === clocked) return
  clocked = on
  noteMoving(on ? 1 : -1)
}

/** Standing this long is standing about, and MAIN has just been opened for this long. */
const STAND_MS = 2_000
let stood: LiveFrame | null = null
let movedAt = -Infinity
let mainAt = -Infinity
/** Where your body is this frame, and since when. */
function standing(b: LiveFrame, now: number): void {
  const w = stood
  if (w && w.plane === b.plane && Math.hypot(Number(b.origin.x - w.origin.x) + b.x - w.x, Number(b.origin.y - w.origin.y) + b.y - w.y, Number(b.origin.z - w.origin.z) + b.z - w.z) < 0.05) return
  stood = { ...b }
  movedAt = now
}
/** A pause in the play, when a signer may put its request on the screen: standing about with something open over the world, or MAIN just opened, and never in a ship under way. */
export function pausing(now: number): boolean {
  const stands = now - movedAt >= STAND_MS
  return (stands && scene.panelOpen()) || (now - mainAt < STAND_MS && (stands || stood?.mode !== ABOARD))
}

/** Nobody sees this page, or you are not in the world. */
function sleep(now: number): void {
  link?.sleep(now)
  keepClock(false)
}

function makeLink(): LiveLink {
  void loadFastVerify()
  return new LiveLink({
    nowS: () => worldNow(),
    publish: publishLive,
    subscribe: (ids, on) => subscribeOne(CYBERSPACE_RELAY, { kinds: [LIVE_KIND], '#d': ids, limit: 0 }, { onevent: on.event, oneose: on.ready, onclose: () => on.close() }).close,
    roomKey,
    store: { read: readSessions, write: writeSession, alone: askAlone },
    sign: async (t, identity) => {
      const s = useCyberspace.getState()
      if (s.identity.pubkey !== identity) throw new Error('that identity is not here any more')
      return s.signEvent(t).catch((e: unknown) => {
        // The person's own no turns the switch off, for the identity asked, where it can be seen and turned on again. Any other fault is no answer: asked again at the next login.
        if (signerRefused(e instanceof Error ? e.message : String(e))) liveShare.set(false, identity)
        throw e
      })
    },
    silent: () => useCyberspace.getState().signerKind === 'local',
    may: (identity) => useCyberspace.getState().identity.pubkey === identity && mayTell() && mayHear() && !savedLocal(identity),
    stands: standsBy,
    here: (identity) => identity === watchedNow()?.pubkey || standsBy(identity, useCyberspace.getState().position, FOLLOWED),
    watched: () => watchedNow()?.stand.position ?? null,
    pause: () => pausing(performance.now()),
    clock: clockVersion,
    verify: verifyFast as (ev: NostrEvent) => boolean,
    signSession: signLive,
    clear: clearIn(() => myPlane),
    ignores: (pk) => useMutes.getState().muted.pubkeys.has(pk),
    heard: (h, distance, now) => {
      if (hiddenIn(hideChoiceFor(useCyberspace.getState().identity.pubkey), h.identity)) return
      const s = personOf(h.identity)
      if (!s || !drawnLive(s, h.identity, distance, now)) return
      s.heardAt = now
      s.distance = distance
      s.viewer.live(h.msg, h.base, now)
    },
  })
}

/** One frame of your body (scene/live/LiveScene.tsx), or null when there is none to tell of. */
export function stepLiveSelf(body: LiveFrame | null, now: number): void {
  const me = useCyberspace.getState().identity.pubkey
  if (!body || !mayHear()) { sleep(now); return }
  link ??= makeLink()
  myPlane = body.plane
  standing(body, now)
  link.frame(me, body, mayTell(), now)
  keepClock(link.state !== 'closed')
}

let started = false
/** Begin: a hidden tab stops listening at once, since no frame will come to say so. Idempotent. */
export function startLiveState(): void {
  if (started) return
  started = true
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') sleep(performance.now()) })
  if (typeof window !== 'undefined') window.addEventListener('pagehide', () => sleep(performance.now()))
  useTerrain.subscribe((s, was) => { if (s.active && !was.active) mainAt = performance.now() })
  // Another identity: nothing of the last one's leaves after this moment, frame or no frame.
  useCyberspace.subscribe((s, was) => {
    if (s.identity.pubkey === was.identity.pubkey) {
      if (s.live && !was.live) link?.moment(performance.now())
      return
    }
    link?.leave(performance.now())
    scene.forget()
    for (const pk of [...people.keys()]) show(pk, null)
    people.clear()
    madeFrom = null
  })
}

/** Share live movement, from its row in Settings. */
export function setLiveShare(on: boolean): void {
  liveShare.set(on)
  if (on) link?.moment(performance.now())
}

/** For the DEV handle and tests. */
export const liveNow = (): { link: LiveLink | null; people: ReadonlyMap<string, Shown> } => ({ link, people })
/** For tests: everything forgotten, as a reload does. */
export function resetLiveState(): void {
  keepClock(false)
  stood = null; movedAt = mainAt = -Infinity
  link = null; people.clear(); madeFrom = null; walls = null; worker = null; answers.clear(); watchedMemo = null
  useLiveDrawn.setState({ drawn: {} })
}
