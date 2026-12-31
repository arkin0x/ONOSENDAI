/**
 * useCoordRoute.ts: what onosendai.tech/C/<hex> opens on (lib/coordRoute.ts).
 *
 * Read once, when the app starts. A full coordinate becomes a free view of
 * that place, the same focus the View panel's VIEW makes, so the pad can
 * look around from there and the discovery scan, which follows the anchor
 * wherever it goes (hooks/useDiscovery.ts), runs there exactly as after a
 * hop. Nothing is signed and your own avatar does not move.
 *
 * A prefix becomes a region: the yellow box (scene/PrefixRegionBox.tsx) and
 * a free view of its middle, framed so the whole box is in view, which also
 * scans the middle, as any view does. Fewer than 64 characters never reach
 * the plane bit, so the region is the same box in both planes
 * (CYBERSPACE_V2.md §2.5): the view opens in dataspace, Earth's plane, where
 * most speakeasies sit (arkinox, 2026-11-12), and switching planes keeps the
 * region and its box, which is drawn in whichever plane the view shows.
 *
 * A Bitcoin block's merkle root or block hash, as an explorer shows it, is
 * looked up among the loaded anchors as they arrive. A port's root is its
 * own stop coordinate, so the view is already there and only gains the
 * block's name; a landfall's root or any block's hash is not where the stop
 * is, so the view moves to the stop and a toast says why. Block 500,000 is
 * the Cyber City, whole, as the tutorial frames it (store/cityView.ts).
 *
 * When the view the link opened ends (RETURN, another place, a spectation),
 * the address goes back to the site's root, so a reload does not reopen it.
 *
 * The View panel's box opens a /C/ link typed into it the same way, without a
 * reload (openCoordLink): the link gets a history entry of its own, marked as
 * the tour's and TV's are, so ending the view steps Back off it rather than
 * leaving a dead entry, and Back and Forward close and reopen links
 * (watchCoordRouteHistory).
 */

import { create } from 'zustand'
import { coordToXyz, type Plane } from 'cyberspace-core'
import { coordPlace, frameScale, parseCoordRoute, prefixRegion, type PrefixRegion } from '../lib/coordRoute'
import { rowByLandfallCoord, rowByRootOrHash, stopAt } from '../lib/hyperspace/compactIndex'
import { CITY_COORD, CITY_HEIGHT, CITY_LABEL, isCityLook, isCityPort } from '../lib/hyperspace/city'
import { stopCoordExact, type Stop } from '../lib/hyperspace/stops'
import { hexToBytes } from '../lib/events'
import { MAX_SCALE_EXP, type Position } from '../lib/space'
import { viewCity } from './cityView'
import { useCyberspace } from './useCyberspace'
import { getStopIndex, stopScale, useHyperspace, viewHyperspace } from './useHyperspace'
import { BRIEF_TOAST_MS, useToast } from './useToast'
import { armLandfallTurn, turnForLandfall } from './landfallTurn'

/** A prefix link's region. It has no plane: the box is the same in both. */
export interface RouteRegion extends PrefixRegion {
  prefix: string
}

interface CoordRouteState {
  /** The region a prefix link named, drawn while its view lasts. */
  region: RouteRegion | null
  /** The focus label the link's view carries; null once it has ended. */
  label: string | null
}

export const useCoordRoute = create<CoordRouteState>(() => ({ region: null, label: null }))

/** Undoes the watching of the route open now, so a link opened over it does not leave it running. */
let live: (() => void) | null = null

/** Marks a history entry openCoordLink pushed, so ending its view steps Back off it. */
const PUSHED = 'onosendaiCoord'

type RouteHistory = Pick<History, 'replaceState'> & Partial<Pick<History, 'back' | 'state'>>

/** How often, at most, the loaded anchors are searched for the link's block while they load. */
const BLOCK_LOOKUP_MS = 2_000

function stopPlace(stop: Stop): { position: Position; plane: Plane } {
  const { x, y, z } = coordToXyz(stopCoordExact(stop))
  return { position: { x, y, z }, plane: coordToXyz(stop.coordApprox).plane }
}

/**
 * The prefix of the /C/ region link whose view is up now, for region mode to
 * start on (store/useRegion.ts toggleRegion, store/arrivalMode.ts): the
 * link's view still the one up (its focus label; a search, a block, a star,
 * RETURN or another link all end it) and the cursor still inside the link's
 * box, so a look around inside the region keeps it and panning out of it
 * counts as looking at something else (owner, 2026-11-13). Undefined
 * otherwise, and for a full coordinate's link, which names a place, not a
 * region.
 */
export function linkRegionSeed(): string | undefined {
  const { region, label } = useCoordRoute.getState()
  const cs = useCyberspace.getState()
  if (!region || label === null || cs.focus?.label !== label) return undefined
  const inside = (axis: 'x' | 'y' | 'z'): boolean => {
    const v = cs.cursor[axis] - region.base[axis]
    return v >= 0n && v < 1n << BigInt(region.heights[axis])
  }
  return inside('x') && inside('y') && inside('z') ? region.prefix : undefined
}

/**
 * Open the route in the current address, if there is one. Returns what
 * undoes the watching it set up (tests, and a remount in development).
 */
export function startCoordRoute(loc: Pick<Location, 'pathname' | 'search' | 'hash'> = window.location, history: RouteHistory = window.history, keepZoom = false): () => void {
  const route = parseCoordRoute(loc.pathname)
  if (!route) return () => {}
  const home = (): void => {
    try {
      // An entry openCoordLink pushed is stepped Back off, so no dead entry
      // is left; the address the page loaded on is put back to the root.
      if ((history.state as Record<string, unknown> | null | undefined)?.[PUSHED] && history.back) history.back()
      else history.replaceState(null, '', `/${loc.search}${loc.hash}`)
    } catch { /* no history here */ }
  }

  if (route.kind === 'invalid') {
    useToast.getState().show({ label: 'Not a coordinate', meta: 'A /C/ link is 1 to 64 hex characters.', mark: 'place', ms: BRIEF_TOAST_MS })
    home()
    return () => {}
  }

  // A link opened over another (the View panel's box) takes over from it:
  // the old one's watching stops here, before the new view replaces its
  // focus, so it does not see that as its end and send the address home.
  live?.()
  const cs = useCyberspace.getState()
  const stops: Array<() => void> = []
  const end = (): void => {
    for (const s of stops.splice(0)) s()
    useCoordRoute.setState({ region: null, label: null })
    // Only while the address is still this link's: after Back or Forward
    // (watchCoordRouteHistory) it is already somewhere else.
    const at = parseCoordRoute(loc.pathname)
    if (at?.kind === route.kind && at.hex === route.hex) home()
  }

  if (route.kind === 'prefix') {
    const region = prefixRegion(route.hex)
    // Only all 64 characters fix the plane bit, so a region opens in
    // dataspace, Earth's plane (arkinox, 2026-11-12). A plane switch from
    // there keeps the focus label (useCyberspace setPlane), so the link and
    // its box last through it, and the name is given for both planes, so
    // VIEWING keeps saying it on either.
    const label = `C/${route.hex}`
    useCoordRoute.setState({ region: { ...region, prefix: route.hex }, label })
    cs.viewAt(region.center, 0, label, frameScale(region.maxHeight, MAX_SCALE_EXP), { named: { position: { ...region.center }, plane: null } })
  } else {
    const { position, plane } = coordPlace(route.hex)
    // The Cyber City's own link: the city, whole, at once. Its place is known, so it never waits for the block list, and
    // the list coming in only brings the block's toast (landOnCity). The spot its view looks at, copied off it, is the city too.
    const city = !keepZoom && (isCityPort(position, plane) || isCityLook(position, plane))
    const label = city ? CITY_LABEL : `C/${route.hex.slice(0, 8)}…${route.hex.slice(-4)}`
    useCoordRoute.setState({ region: null, label })
    if (city) viewCity()
    else cs.viewAt(position, plane, label)
    stops.push(watchForBlock(city ? CITY_COORD : route.hex, keepZoom, useCyberspace.getState().scaleExp))
  }

  // The link's view ended: anything that replaced its focus, or cleared it.
  stops.push(useCyberspace.subscribe((s) => {
    const label = useCoordRoute.getState().label
    if (label !== null && s.focus?.label !== label) end()
  }))
  const stop = (): void => {
    for (const s of stops.splice(0)) s()
    if (live === stop) live = null
  }
  live = stop
  return stop
}

/**
 * Open /C/<hex> from inside the app, as the View panel's box does with a link
 * typed into it: the address becomes the link (pushState, no reload) and the
 * route opens on it exactly as when the page loads there.
 */
export function openCoordLink(hex: string, loc: Pick<Location, 'pathname' | 'search' | 'hash'> = window.location, history: RouteHistory & Pick<History, 'pushState'> = window.history): void {
  const path = `/C/${hex}`
  try {
    // A link typed over a link (the same one, or another) takes its entry,
    // marked or not as it was: one /C/ entry stands above where you came
    // from, so ending the view never steps Back onto an older link, and an
    // address the page loaded on is still put back to the root, not left.
    if (parseCoordRoute(loc.pathname)) history.replaceState(history.state ?? null, '', `${path}${loc.search}${loc.hash}`)
    else history.pushState({ [PUSHED]: 1 }, '', `${path}${loc.search}${loc.hash}`)
  } catch {
    // No history here: open it anyway, on the path itself.
    startCoordRoute({ pathname: path, search: loc.search, hash: loc.hash }, history)
    return
  }
  startCoordRoute(loc, history)
}

/**
 * Back and Forward over /C/ links, as App does for /demo and /tv: leaving the
 * open link's address closes its view, and arriving on a /C/ address opens it,
 * as loading it would. Returns what stops the watching.
 */
export function watchCoordRouteHistory(events: Pick<Window, 'addEventListener' | 'removeEventListener'> = window, loc: Pick<Location, 'pathname' | 'search' | 'hash'> = window.location, history: RouteHistory = window.history): () => void {
  const onPop = (): void => {
    const at = parseCoordRoute(loc.pathname)
    const { label } = useCoordRoute.getState()
    const cs = useCyberspace.getState()
    if (at) { startCoordRoute(loc, history); return }
    if (label !== null && cs.focus?.label === label) cs.clearFocus()
  }
  events.addEventListener('popstate', onPop)
  return () => events.removeEventListener('popstate', onPop)
}

/**
 * Look for a block whose merkle root or hash is `hex` among the anchors, now
 * and as more load, until one matches or the link's view ends. `openedAt` is
 * the zoom the link opened at, so a zoom made by hand since is known.
 */
function watchForBlock(hex: string, keepZoom: boolean, openedAt: number): () => void {
  const bytes = hexToBytes(hex)
  let timer: ReturnType<typeof setTimeout> | null = null
  let last = 0
  let done = false
  const look = (): void => {
    timer = null
    if (done) return
    last = Date.now()
    const index = getStopIndex()
    // A merkle root or block hash first (a port's root is its own stop);
    // then a landfall's own stop coordinate, its anchor's C tag.
    let row = rowByRootOrHash(index, bytes)
    if (row === -1) row = rowByLandfallCoord(index, bytes)
    if (row === -1) return
    done = true
    unsub()
    const stop = stopAt(index, row)
    if (stop.height === CITY_HEIGHT && !keepZoom) landOnCity(stop, openedAt)
    else landOnStop(stop, keepZoom)
  }
  const schedule = (): void => {
    if (done || timer !== null) return
    timer = setTimeout(look, Math.max(0, BLOCK_LOOKUP_MS - (Date.now() - last)))
  }
  const unsub = useHyperspace.subscribe((s, prev) => { if (s.indexVersion !== prev.indexVersion) schedule() })
  look()
  return () => { done = true; unsub(); if (timer !== null) clearTimeout(timer) }
}

/** The link named a block: show its stop, under the block's name, framed at stopScale unless `keepZoom` (a /demo step's own zoom). */
function landOnStop(stop: Stop, keepZoom: boolean): void {
  const cs = useCyberspace.getState()
  const linkLabel = useCoordRoute.getState().label
  if (linkLabel === null || cs.focus?.label !== linkLabel) return
  const at = stopPlace(stop)
  const label = `BLOCK ${stop.height} · ${stop.kind === 'port' ? 'PORT' : 'LANDFALL'}`
  // The view is the stop's now, as a block picked in the scene is
  // (HyperspacePanel selectStopInScene); RETURN goes home, not back to the
  // raw coordinate the link held.
  // A landfall on Earth's far southern side is seen with the sky up only from
  // a turned view: the link turns it once, before it frames the landfall, and
  // leaving the landfall puts it back (store/landfallTurn.ts). Not for a
  // /demo step, which brings its own camera. Turned while the link's own
  // label still names the view, so the turn is not read as the view ending.
  const turned = stop.kind === 'landfall' && !keepZoom && turnForLandfall(at.position, at.plane)
  useCoordRoute.setState({ label })
  viewHyperspace(at.position, at.plane, label, keepZoom ? undefined : stopScale(stop), stop.height)
  if (turned) armLandfallTurn(label)
  // arkinox's words (2026-10-14). The title names the kind of stop, which
  // also says where the view is, whether or not it had to move there.
  useToast.getState().show(blockToast(stop))
}

/**
 * The link named block 500,000. By its port the city is in view already and
 * stays exactly as the player has it; by its hash the view goes there now, at
 * a zoom made by hand since the link opened if there was one.
 */
function landOnCity(stop: Stop, openedAt: number): void {
  const cs = useCyberspace.getState()
  const linkLabel = useCoordRoute.getState().label
  if (linkLabel === null || cs.focus?.label !== linkLabel) return
  if (linkLabel !== CITY_LABEL) {
    useCoordRoute.setState({ label: CITY_LABEL })
    if (cs.scaleExp === openedAt) viewCity()
    else { const at = stopPlace(stop); viewHyperspace(at.position, at.plane, CITY_LABEL, cs.scaleExp, stop.height) }
  }
  useToast.getState().show(blockToast(stop))
}

/** What the toast for a block a /C/ link named says. */
export function blockToast(stop: Pick<Stop, 'height' | 'kind'>): { label: string; meta: string; mark: 'place'; sticky: true } {
  const height = stop.height.toLocaleString('en-US')
  return stop.kind === 'port'
    ? { label: `Block ${height} · port`, meta: "A hyperspace port is a bitcoin block's merkle root read as a cyberspace coordinate.", mark: 'place', sticky: true }
    : { label: `Block ${height} · landfall`, meta: "A hyperspace landfall is a bitcoin block's hash read as a point on Earth's surface.", mark: 'place', sticky: true }
}
