/**
 * spriteFollow.ts - VIEW stays with a sprite, and ROUTE (owner, 2026-12-25: "when you view them, i don't like how the
 * fast sprites immediately run away from your view. When you view them, I'd like it to follow them", and "a button
 * where you could see their route and it would zoom out until you could see their whole route in one screen and it
 * would have the route traced and show their current position"; every sprite, the owner's "drifter" being any).
 *
 * FOLLOW. VIEW SPRITE on a sprite's card opens VIEW on the sprite, and from then on the view's cursor is kept on it
 * (useCyberspace aimView) every FOLLOW_STEP_MS, aimed FOLLOW_LEAD_MS ahead, while the camera's own follow of the cursor
 * stays crisp (scene/Scene.tsx, lib/cameraFollow.ts followTau), so the sprite stays in the middle of the screen however
 * fast it goes. It ends when you take
 * the view somewhere else: the pad or a tap moves the cursor, a pan or a fly starts, VIEW ends, or anything else is
 * looked at (the focus is no longer this one). Turning the camera about it, or zooming, keeps it.
 *
 * ROUTE. The card's ROUTE opens VIEW on the middle of the sprite's route and where it is now, at the zoom that fits all
 * of it on the screen (lib/sprites/route.ts), and the scene draws the route and marks where the sprite is
 * (scene/SpriteRoute.tsx). The view follows the sprite from there, the route's framing kept (the cursor stays as far
 * from the sprite as it began), and the route grows as it passes each turn. The route stays drawn while that VIEW
 * does, followed or not; it goes when the view looks at anything else.
 *
 * Nothing here is published or kept: it lasts as long as the look does.
 */

import { create } from 'zustand'
import { spritePlaceNow, pageBlocks } from '../lib/sprites'
import { gibsonOf } from '../lib/sprites/detail'
import { trailFollowerById, trailPointAt, trailRoutePoints } from '../lib/sprites/trailFollower'
import { MtpBook, type Units } from '../lib/sprites/motion'
import type { Sprite } from '../lib/sprites/resident'
import { routeFrame, routeOf, routeScale } from '../lib/sprites/route'
import { sceneFov } from './portraitFov'
import { FOLLOW_TAU } from '../lib/cameraFollow'
import { isMissing, pathNow, type PathCtx } from '../lib/sprites/watch'
import type { Plane } from 'cyberspace-core'
import type { Position } from '../lib/space'
import { worldNow } from '../lib/worldClock'
import { panGesture, viewOffset, viewRig } from '../scene/ViewFly'
import { useCyberspace } from './useCyberspace'
import { useSpriteWatch } from './spriteWatch'

const AXIS = { x: 0, y: 1, z: 2 } as const

/** How often the view is brought to the sprite, ms. The camera eases between, so the steps never show. */
export const FOLLOW_STEP_MS = 50
/**
 * How far ahead of now the cursor is set on the sprite, ms: the camera's crisp ease (lib/cameraFollow.ts FOLLOW_TAU,
 * which an ease of a steady motion lags by) and half a step (the cursor holds each place for a step). The camera's
 * middle then sits on the sprite, not behind it.
 */
export const FOLLOW_LEAD_MS = FOLLOW_TAU * 1000 + FOLLOW_STEP_MS / 2
/** How often a shown route is worked out again, in steps: about once a second, to take in a turn just passed. */
export const ROUTE_REFRESH_STEPS = 20

/** A sprite the view follows: its id, the view's plane and label, and how far from it the cursor is kept. */
export interface SpriteFollow {
  id: string
  plane: Plane
  label: string
  offset: readonly [bigint, bigint, bigint]
  /** Where the cursor was last put, or null before the first step. */
  aimed: Position | null
}

/** A route on screen: the sprite, its points (sprite units from its home's base, oldest first) and its last turn. */
export interface SpriteRouteShown {
  id: string
  plane: Plane
  label: string
  sprite: Sprite
  points: Float64Array
  last: number
}

interface SpriteFollowState {
  follow: SpriteFollow | null
  route: SpriteRouteShown | null
}

export const useSpriteFollow = create<SpriteFollowState>(() => ({ follow: null, route: null }))

/** What following reads, all of it replaceable in a test. */
export const spriteFollowDeps = {
  /** Where the sprite is at a wall time. */
  place: (id: string, wallMs: number): { sprite: Sprite; P: Units; at: Position } | null => trailPlaceNow(id, wallMs) ?? spritePlaceNow(id, wallMs),
  /** The route ROUTE shows, worked out now: its points and last turn; null while the headers it needs are asked for. */
  route: (id: string): { sprite: Sprite; P: Units; points: Float64Array; last: number } | null => trailRouteNow(id) ?? routeNow(id),
  /** The screen's width over its height. */
  aspect: (): number => (typeof window === 'undefined' || !(window.innerHeight > 0) ? 1 : window.innerWidth / window.innerHeight),
  /** The main view camera's vertical angle in degrees (the portrait lens widens it on a phone held upright). */
  fov: (): number => sceneFov(),
  /** A pan or a fly of the view is under way (scene/ViewFly.ts). */
  steering: (): boolean => panGesture.panning || viewRig.flying || viewOffset.flown,
  now: (): number => Math.floor(worldNow() * 1000),
}

let timer: ReturnType<typeof setInterval> | null = null
let steps = 0
/** The zoom ROUTE last fitted the view to: a route that comes later is fitted again only while the zoom is still that. */
let fittedScale: number | null = null

function run(): void {
  if (timer === null) timer = setInterval(followStep, FOLLOW_STEP_MS)
}

function halt(): void {
  if (timer !== null) clearInterval(timer)
  timer = null
}

const same = (a: Position, b: Position): boolean => a.x === b.x && a.y === b.y && a.z === b.z

/** Keep the view on the sprite `id` from now: VIEW is already on it, under `label`. `offset`: how far from it the cursor stays. */
export function followSprite(id: string, plane: Plane, label: string, offset: readonly [bigint, bigint, bigint] = [0n, 0n, 0n]): void {
  useSpriteFollow.setState({ follow: { id, plane, label, offset, aimed: null } })
  run()
}

/** Stop following and take any route off: before something else is looked at. */
export function endSpriteFollow(): void {
  useSpriteFollow.setState({ follow: null, route: null })
  halt()
}

/**
 * ROUTE: VIEW on the sprite's route, fitted to the screen, the route drawn, the view following the sprite. False, and
 * nothing done, while it is not known where it is.
 */
export function showSpriteRoute(id: string, label: string): boolean {
  const r = spriteFollowDeps.route(id)
  const here = r ?? spriteFollowDeps.place(id, spriteFollowDeps.now())
  if (!here) return false
  endSpriteFollow()
  fitRoute(id, label, here.sprite, r ? r.points : new Float64Array(here.P), r ? r.last : -1, here.P)
  return true
}

/**
 * VIEW on a route fitted to the screen, the route shown, the sprite followed with the framing kept. `last` -1: only
 * where it is now is known yet (its headers are being asked for); the route is fitted again when it comes.
 */
function fitRoute(id: string, label: string, s: Sprite, points: Float64Array, last: number, P: Units): void {
  const axes = useCyberspace.getState().axes()
  const frame = routeFrame([s.bx, s.by, s.bz], points, P, [AXIS[axes.right.axis], AXIS[axes.up.axis]])
  // A Stirring's run is a few hundred gibsons at most, drawn close up: fitted from the closest zoom, as a traveller is.
  const floor = s.kind === 'traveller' || s.kind === 'trail' ? 0 : Math.max(0, s.n - 3)
  fittedScale = routeScale(frame.radius, spriteFollowDeps.aspect(), floor, spriteFollowDeps.fov())
  useCyberspace.getState().viewAt(frame.centre, s.plane, label, fittedScale)
  steps = 0
  const atPos = spriteFollowDeps.place(id, spriteFollowDeps.now() + FOLLOW_LEAD_MS)?.at ?? frame.centre
  useSpriteFollow.setState({ route: { id, plane: s.plane, label, sprite: s, points, last } })
  followSprite(id, s.plane, label, [frame.centre.x - atPos.x, frame.centre.y - atPos.y, frame.centre.z - atPos.z])
}

/** One step: end what the view has left, bring the cursor to the sprite, and take in a new turn of a shown route. */
export function followStep(): void {
  const { follow, route } = useSpriteFollow.getState()
  const label = follow?.label ?? route?.label
  if (label === undefined) { halt(); return }
  const s = useCyberspace.getState()
  // The look is over, or another thing is looked at: nothing to follow and no route to show.
  if (!s.focus || s.focus.view !== true || s.focus.label !== label || s.exploreIndex !== null) { endSpriteFollow(); return }
  if (route && ++steps % ROUTE_REFRESH_STEPS === 0) {
    const r = spriteFollowDeps.route(route.id)
    // The route itself has come, where only the sprite's place was known at the press: fitted again, unless the
    // view was already taken somewhere else or zoomed to the player's own choice.
    if (r && route.last === -1 && r.last !== -1 && follow && s.scaleExp === fittedScale) { fitRoute(route.id, route.label, route.sprite, r.points, r.last, r.P); return }
    if (r && r.last !== route.last) useSpriteFollow.setState({ route: { ...route, points: r.points, last: r.last } })
  }
  if (!follow) return
  // The view was taken somewhere else: the cursor moved by something else, or a pan or a fly began.
  if ((follow.aimed && !same(s.cursor, follow.aimed)) || spriteFollowDeps.steering()) {
    useSpriteFollow.setState({ follow: null })
    if (!route) halt()
    return
  }
  const p = spriteFollowDeps.place(follow.id, spriteFollowDeps.now() + FOLLOW_LEAD_MS)
  if (!p) return
  const aim = { x: p.at.x + follow.offset[0], y: p.at.y + follow.offset[1], z: p.at.z + follow.offset[2] }
  if (follow.aimed && same(aim, follow.aimed)) return
  s.aimView(aim, follow.plane)
  const now = useCyberspace.getState().cursor
  // A view that cannot be driven took nothing: there is no following it.
  if (!same(now, aim)) { useSpriteFollow.setState({ follow: null }); if (!route) halt(); return }
  useSpriteFollow.setState({ follow: { ...follow, aimed: { ...aim } } })
}

/** The page's median times for routes, read again when the header book changes. */
let routeMtp: { book: MtpBook; version: number } | null = null
/** When headers a route needs were last asked for, ms: not more than once in WANT_GAP_MS. */
let wantedAt = -Infinity
const WANT_GAP_MS = 15_000

/** A Stirring's place (lib/sprites/trailFollower.ts): its crawl's head by the wall clock; null for any other id. */
function trailPlaceNow(id: string, wallMs: number): { sprite: Sprite; P: Units; at: Position } | null {
  const f = trailFollowerById(id)
  if (!f) return null
  const P = trailPointAt(f, wallMs)
  return { sprite: f, P, at: gibsonOf(f, P) }
}

/** A Stirring's route: the run it crawls along and back, known at once (no block moves it); null for any other id. */
function trailRouteNow(id: string): { sprite: Sprite; P: Units; points: Float64Array; last: number } | null {
  const f = trailFollowerById(id)
  if (!f) return null
  return { sprite: f, P: trailPointAt(f, Math.floor(worldNow() * 1000)), points: trailRoutePoints(f), last: 1 }
}

/** The route of `id` now, from the page's block data; the headers it needs asked for when they are not here. */
function routeNow(id: string): { sprite: Sprite; P: Units; points: Float64Array; last: number } | null {
  const place = spritePlaceNow(id)
  if (!place) return null
  const b = pageBlocks()
  const clock = b.clock()
  if (clock === null) return null
  const v = b.version()
  if (!routeMtp || routeMtp.version !== v) routeMtp = { book: new MtpBook(b.time), version: v }
  const ctx: PathCtx = { clock, time: b.time, hash: b.hash, mtp: routeMtp.book }
  const now = pathNow(place.sprite, Math.floor(worldNow() * 1000), ctx)
  const me = useCyberspace.getState().identity.pubkey
  const w = useSpriteWatch.getState()
  const mark = me !== '' && w.owner === me ? w.record.watched[id] ?? null : null
  const r = now && !isMissing(now) ? routeOf(place.sprite, mark, now, ctx) : now
  if (r && isMissing(r)) {
    const t = Date.now()
    if (t - wantedAt > WANT_GAP_MS) {
      wantedAt = t
      const heights: number[] = []
      for (let h = Math.max(0, r.missing - 23); h <= Math.min(clock, r.missing + 96); h++) if (b.time(h) === undefined || b.hash(h) === undefined) heights.push(h)
      if (heights.length > 0) b.want(heights)
    }
    return null
  }
  if (!r) return { sprite: place.sprite, P: place.P, points: new Float64Array(place.P), last: -1 }
  return { sprite: place.sprite, P: place.P, points: r.points, last: r.last }
}

/** For tests. */
export function resetSpriteFollowForTest(): void {
  halt()
  steps = 0
  useSpriteFollow.setState({ follow: null, route: null })
}
