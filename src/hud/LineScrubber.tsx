/**
 * LineScrubber.tsx - scrub the Bitcoin block line as a place.
 *
 * ChainExplorer's mechanics pointed at a different one-dimensional thing:
 * block heights 0..tip instead of chain actions. Scrubbing flies the camera
 * to the stop under the mark (a focus, so nothing about your chain changes)
 * and SET DESTINATION hands the height to the Hyperspace panel.
 *
 * Open state IS scrubHeight in the store, so the H key and the chip drive
 * one mechanism and cannot disagree. No per-height ticks: the line is
 * hundreds of thousands of blocks, only the fill and the mark are drawn.
 *
 * While spectating, the station is the spectated avatar's, measured from the
 * head of their chain, with SET DESTINATION beside it so you can ride to where
 * they are; TO BLOCK is hidden, since the rail belongs to your own trip
 * (arkinox, 2026-10-01).
 *
 * # beside the rail takes a block number typed in and goes straight to it
 * (arkinox, 2026-09-28): at this length, scrubbing to one exact block is
 * guesswork.
 *
 * BOARD and the ride buttons sit at its foot (ChipRide.tsx; arkinox,
 * 2026-11-30), so a ride is picked, boarded and started from the chip.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import { Hash, X, Zap } from 'lucide-react'
import { setNotice } from './NoticeLine'
import { xyzToCoord } from 'cyberspace-core'
import { noCallout, useRepeatable } from '../hooks/useRepeatable'
import { samePosition, useCyberspace, type CyberFocus } from '../store/useCyberspace'
import type { Position } from '../lib/space'
import { closeScrubber, getStopByHeight, getStopIndex, useHyperspace } from '../store/useHyperspace'
import { CITY_HEIGHT } from '../lib/hyperspace/city'
import { cityViewUp } from '../store/cityView'
import { findStation } from '../lib/hyperspace/station'
import { formatLatLon, lastTappedView, viewStation, viewStop } from './HyperspacePanel'
import { useEscape } from '../hooks/useEscape'
import { usePanelTop } from './statusPanels'
import { clearRideDestination, setRideDestination } from '../store/destination'
import { ChipRide } from './ChipRide'
import { useShardOffer } from './shardOffer'

/**
 * The whole percent the chip shows, floored and held at 99. Multiplied before
 * dividing: (29 / 100) * 100 is 28.999999999999996 in floating point, which
 * floored to 28, so the chip skipped from 56% to 58% and showed 28% at 29%.
 */
export function syncPercentOf(loaded: number, total: number): number {
  return total > 0 ? Math.min(99, Math.floor((loaded * 100) / total)) : 0
}

/**
 * The chip's words for the sync (2026-10-15). A whole percent is floored
 * and held at 99 until the line is ready: rounded, it read 100% from 99.5%
 * on, so a sync with its last few hundred heights still to come (or one
 * stalled there) looked finished and stuck. An error was also worded as
 * SYNCING with its last percentage, frozen while the pipeline waits 30 s
 * to retry; it says RETRYING now.
 */
export function syncChipLabel(status: string, loaded: number, total: number, ready: boolean, destination: number | null): string {
  if (ready) return destination !== null ? `HYPERSPACE ${destination}` : 'HYPERSPACE READY'
  if (status === 'error') return 'HYPERSPACE RETRYING'
  const pct = syncPercentOf(loaded, total)
  return status === 'loading-cache' ? `HYPERSPACE LOADING ${pct}%` : `HYPERSPACE SYNCING ${pct}%`
}

/** How long HYPERSPACE READY stays as a notice after the line turns ready (owner, 2026-12-03: "for a few seconds"). */
export const READY_NOTICE_MS = 6000

/**
 * Whether the scrubber's own chip shows (owner, 2026-12-03: the decluttered
 * status row, where steady states stay quiet): while the scrubber is open,
 * and while a destination is set (HYPERSPACE 105 is a choice the player
 * made). HYPERSPACE READY and RETRYING are notices on the notice line
 * (hud/NoticeLine.tsx); the scrubber opens from the compass's view menu
 * (HYPERSPACE) at any time.
 */
export function scrubChipShown(open: boolean, destination: number | null): boolean {
  return open || destination !== null
}

/**
 * The block a tap in the scene has selected (owner, 2026-12-10: "when you tap a block, it should enable the
 * hyperspace chip while it is selected"), or null: a block hyperspace is showing (viewOwned, viewedStop) with the
 * cursor still on it. A tap elsewhere in VIEW or NUDGE takes the cursor off the block and so deselects it, as it
 * does the view's name (FocusBar viewingLabel); RECALL, leaving VIEW and another view end the view itself
 * (useHyperspace). Pure.
 */
export function selectedBlockOf(
  viewOwned: boolean, viewedStop: number | null,
  focus: Pick<CyberFocus, 'view' | 'named'> | null, cursor: Position, plane: number,
): number | null {
  if (!viewOwned || viewedStop === null || focus === null || focus.view !== true) return null
  const at = focus.named
  if (at === undefined || !samePosition(at.position, cursor) || (at.plane !== null && at.plane !== plane)) return null
  return viewedStop
}

/**
 * Whether the view a tap in the scene left on block `height` still holds (LineScrubber's fly): the block is the
 * selected one, the cursor still on it (no NUDGE since), at the zoom the tap kept (`tapped`, selectStopInScene). Pure.
 */
export function tappedViewHolds(
  height: number, tapped: { height: number; scaleExp: number } | null,
  viewOwned: boolean, viewedStop: number | null,
  focus: Pick<CyberFocus, 'view' | 'named'> | null, cursor: Position, plane: number, scaleExp: number,
): boolean {
  if (tapped === null || tapped.height !== height || tapped.scaleExp !== scaleExp) return false
  return selectedBlockOf(viewOwned, viewedStop, focus, cursor, plane) === height
}

/**
 * Whether the selected block's chip shows at the foot of the stack: a block is selected and the scrubber's own chip
 * is not up (it shows while the scrubber is open and while a destination is set, and opens on the selected block
 * then too: toggleScrubber), and no shard's OPEN chip is (`offered`: it alone, so nothing moves up when it goes). Pure.
 */
export function blockChipShown(open: boolean, destination: number | null, selected: number | null, offered = false): boolean {
  return selected !== null && !offered && !scrubChipShown(open, destination)
}

/** The selected block's chip's words: the block once the line is ready, the line's sync until then. Pure. */
export function blockChipLabel(status: string, loaded: number, total: number, ready: boolean, height: number): string {
  return ready ? `HYPERSPACE · BLOCK ${height}` : syncChipLabel(status, loaded, total, false, null)
}

/** The line's last state seen on this page, and when it last turned ready: kept here, so a remount neither forgets nor repeats it. */
let lineWasReady = false
let lineReadyAt: number | null = null

/**
 * Hear the line's state; when it last turned ready (ms), or null while it is
 * not. HYPERSPACE READY shows for READY_NOTICE_MS from then, once per turn
 * to ready, however often the chip's part of the page mounts.
 */
export function noteLineReady(ready: boolean, now: number): number | null {
  if (ready && !lineWasReady) lineReadyAt = now
  if (!ready) lineReadyAt = null
  lineWasReady = ready
  return lineReadyAt
}

/** For the tests: as on a fresh page. */
export function resetLineReady(): void {
  lineWasReady = false
  lineReadyAt = null
}

/** Open the scrubber, or close it: the chip, the view menu's HYPERSPACE. Only once the line is ready. */
export function toggleScrubber(): void {
  const hs = useHyperspace.getState()
  if (hs.sync.status !== 'ready' || hs.tipHeight === null) return
  if (hs.scrubHeight === null) hs.setScrubHeight(hs.viewedStop ?? hs.destination ?? hs.tipHeight ?? 0)
  else closeScrubber()
}

/** The block openScrubberAt opened the chip on: shown there, and not flown to (LineScrubber's fly). */
let openedOn: number | null = null

/** The chip opened on block `height` with the view left where it is, as opening it always leaves it. False while the line is not ready. */
export function openScrubberAt(height: number): boolean {
  const hs = useHyperspace.getState()
  if (hs.sync.status !== 'ready' || hs.tipHeight === null) return false
  openedOn = height
  hs.setScrubHeight(height)
  return true
}

/** The coarse step (« and »): a hundred blocks, with # for going anywhere at once (arkinox, 2026-09-28). */
const JUMP = 100

export function LineScrubber(): JSX.Element {
  // Only what is shown: the status and a whole percent, so a progress
  // report that moves neither does not re-render the scrubber.
  const syncStatus = useHyperspace((s) => s.sync.status)
  const syncPercent = useHyperspace((s) => syncPercentOf(s.sync.loaded, s.sync.total))
  const tipHeight = useHyperspace((s) => s.tipHeight)
  const scrubHeight = useHyperspace((s) => s.scrubHeight)
  const destination = useHyperspace((s) => s.destination)
  const indexVersion = useHyperspace((s) => s.indexVersion)
  const bind = useRepeatable()
  // The typed block number, open while # is pressed.
  const [typing, setTyping] = useState<string | null>(null)
  const ownPosition = useCyberspace((s) => s.position)
  const ownPlane = useCyberspace((s) => s.plane)
  // Spectating: the station is theirs, from the head of their chain.
  const spectateHead = useCyberspace((s) => {
    const a = s.spectate?.actions
    return a && a.length ? a[a.length - 1] : null
  })
  const spectating = useCyberspace((s) => s.spectate !== null)
  const position = spectateHead?.position ?? ownPosition
  const plane = spectateHead?.plane ?? ownPlane

  // Your station: the block boarding sets you down at, recomputed as blocks
  // sync in. findStation, not a plain nearest query: §4.2 breaks distance
  // ties to the lowest height, and at void distances the shells are coarse
  // enough that ties are the normal case, so a sort-order nearest can name
  // a different block than the one the ride actually departs from.
  const station = useMemo(() => {
    void indexVersion
    const index = getStopIndex()
    if (index.permCount === 0) return undefined
    const here = xyzToCoord(position.x, position.y, position.z, plane)
    return findStation(index, here, tipHeight ?? Number.MAX_SAFE_INTEGER)?.stop
  }, [position, plane, indexVersion, tipHeight])


  const ready = syncStatus === 'ready' && tipHeight !== null
  const open = scrubHeight !== null
  const panelTop = usePanelTop()
  // Open, the scrubber is a chip on the Escape stack, closed the way H and
  // the chip close it (arkinox, 2026-10-01). The # box's own Escape, in the
  // field, still only closes the box.
  useEscape('chip', open, closeScrubber)

  // The focus side effect lives here rather than in the keyboard hook, so the
  // chip, the rail, the buttons and the H key all pass through one place.
  // Only a non-null to null transition clears the focus: clearing on every
  // null would stomp a focus someone else set (a shard, the EARTH button).
  // indexVersion re-runs it so a stop that syncs in late still gets flown to.
  const prev = useRef<number | null>(null)
  // Opening the scrubber must not steal the view: the mark parks on the
  // chosen destination (or the tip) and the first fly happens only once the
  // user actually moves it. Armed flips on the first height change and stays
  // set, so the indexVersion re-run can still fly to a stop that synced in
  // late, without un-parking a freshly opened scrubber.
  const armed = useRef(false)
  useEffect(() => {
    const was = prev.current
    prev.current = scrubHeight
    const opened = openedOn !== null && openedOn === scrubHeight
    openedOn = null
    if (scrubHeight === null) {
      // Closing the chip leaves the view alone: a block on screen stays until
      // RETURN on the viewing bar (closeScrubber, arkinox 2026-10-15).
      armed.current = false
      return
    }
    if (was === null) return
    // Open already, on another block: moved to the one asked for, as if it had opened there.
    if (opened) { armed.current = false; return }
    if (was !== scrubHeight) armed.current = true
    if (!armed.current) return
    // A block a tap in the scene has just put in view (HyperspacePanel selectStopInScene) is not flown to again: the
    // tap keeps the player's zoom, and a fly here would put it back to stopScale. Only while that view still holds: a
    // NUDGE or a zoom since then and the scrubber frames the block as it always has.
    const hs = useHyperspace.getState()
    const cs = useCyberspace.getState()
    if (tappedViewHolds(scrubHeight, lastTappedView(), hs.viewOwned, hs.viewedStop, cs.focus, cs.cursor, cs.anchorPlane, cs.scaleExp)) return
    // The Cyber City is in view already and only the line changed (a new block came in): the zoom is the player's now.
    if (was === scrubHeight && scrubHeight === CITY_HEIGHT && cityViewUp()) return
    // A landfall is a place on Earth: the globe with the landfall's side
    // toward the camera instead of standing on the surface grid (stopScale).
    const stop = getStopByHeight(scrubHeight)
    if (stop) viewStop(stop)
  }, [scrubHeight, indexVersion])

  const toggle = toggleScrubber

  // HYPERSPACE READY: a notice for a few seconds once per turn of the line to ready (readyNoticeAt), not again when this
  // remounts (an unfold, BUILD's end, the tour's end); HYPERSPACE RETRYING while the line's sync is retrying.
  const [, tick] = useState(0)
  const readyAt = noteLineReady(ready, Date.now())
  const readyShown = readyAt !== null && Date.now() - readyAt < READY_NOTICE_MS
  useEffect(() => {
    if (!readyShown || readyAt === null) return
    const t = window.setTimeout(() => tick((n) => n + 1), readyAt + READY_NOTICE_MS + 50 - Date.now())
    return () => window.clearTimeout(t)
  }, [readyShown, readyAt])
  const retrying = syncStatus === 'error'
  const [retryHidden, setRetryHidden] = useState(false)
  useEffect(() => { if (!retrying) setRetryHidden(false) }, [retrying])
  useEffect(() => {
    setNotice('hyperspace', readyShown && !open && destination === null
      ? { words: 'HYPERSPACE READY', label: 'The hyperspace line is ready. Tap to open the line scrubber.', tone: 'info', Icon: Zap, press: toggleScrubber, rank: 21, kind: 'line-ready' }
      : retrying && !retryHidden
        ? { words: 'HYPERSPACE RETRYING', label: 'The hyperspace line could not be read and is trying again. Tap to hide this.', tone: 'warn', Icon: Zap, press: () => setRetryHidden(true), rank: 15, kind: 'line-retry' }
        : null)
  }, [readyShown, open, destination, retrying, retryHidden])
  useEffect(() => () => setNotice('hyperspace', null), [])
  const chipShown = scrubChipShown(open, destination)

  const step = (d: number) => (): void => {
    const hs = useHyperspace.getState()
    if (hs.scrubHeight === null || hs.tipHeight === null) return
    hs.setScrubHeight(Math.max(0, Math.min(hs.tipHeight, hs.scrubHeight + d)))
  }

  // The rail: press or drag anywhere on it to land on the nearest height.
  const rail = useRef<HTMLDivElement>(null)
  const dragging = useRef(false)
  const scrubTo = (clientX: number): void => {
    const r = rail.current?.getBoundingClientRect()
    const tip = useHyperspace.getState().tipHeight
    if (!r || r.width === 0 || tip === null || tip <= 0) return
    const t = Math.min(1, Math.max(0, (clientX - r.left) / r.width))
    useHyperspace.getState().setScrubHeight(Math.round(t * tip))
  }

  const tip = tipHeight ?? 0
  const typedHeight = typing !== null && /^\d+$/.test(typing.trim()) ? Number(typing.trim()) : null
  const typedOk = typedHeight !== null && typedHeight <= tip
  const goTyped = (): void => {
    if (!typedOk || typedHeight === null) return
    // The mark is on it already, so nothing moves to bring the view there: viewed now.
    const parked = typedHeight === scrubHeight ? getStopByHeight(typedHeight) : undefined
    if (parked) viewStop(parked)
    else useHyperspace.getState().setScrubHeight(typedHeight)
    setTyping(null)
  }
  const fraction = tip <= 0 ? 0 : (scrubHeight ?? tip) / tip
  const stop = scrubHeight !== null ? getStopByHeight(scrubHeight) : undefined

  return (
    <div className={`explorer linescrub${chipShown ? '' : ' is-quiet'}`}>
      {chipShown && (
        <button
          className="hudnotice hudnotice--info chamfered linescrub__chip"
          {...noCallout}
          disabled={!ready}
          onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); if (ready) toggle() }}
          aria-label={open ? 'Hide line scrubber' : 'Show line scrubber'}
          aria-pressed={open}
        >
          <Zap className="hudnotice__icon" size={12} strokeWidth={2.25} aria-hidden />
          {syncChipLabel(syncStatus, syncPercent, 100, ready, destination)}
        </button>
      )}

      {/* Laid over what is under it (styles.css .hudpanel), capped above the bottom controls: nothing moves as it opens. */}
      {open && ready && (
        <div ref={panelTop} className="explorer__body hudplate hudpanel chamfered">
          <span className="linescrub__headline">{spectating ? 'THEIR STATION' : 'FROM YOUR STATION'}</span>
          <div className="linescrub__fromrow">
            <span className="explorer__type">{station ? `BLOCK ${station.height}` : 'NO BLOCKS YET'}</span>
            {station && (
              <span className={`linescrub__kind linescrub__kind--${station.kind}`}>
                {station.kind === 'port' ? 'PORT' : 'LANDFALL'}
              </span>
            )}
            <button
              className="linescrub__view"
              disabled={!station}
              {...noCallout}
              onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); if (station) viewStation(station) }}
            >VIEW</button>
            {/* Ride to where the spectated avatar boards: their station as your destination. */}
            {spectating && station && (
              <DestinationButton destination={destination} height={station.height} />
            )}
          </div>

          {!spectating && (<>
          <hr className="linescrub__hr" />
          <span className="linescrub__headline linescrub__headline--to">TO BLOCK</span>
          <div className="explorer__row">
            <button className="explorer__btn" title={`Back ${JUMP} blocks (hold to repeat)`} aria-label={`Back ${JUMP} blocks`} disabled={scrubHeight === 0} {...bind(step(-JUMP))}>«</button>
            <button className="explorer__btn" title="Back one block (hold to repeat)" aria-label="Back one block" disabled={scrubHeight === 0} {...bind(step(-1))}>◀</button>

            <div
              className="explorer__rail"
              ref={rail}
              role="slider"
              aria-label="Line position"
              aria-valuemin={0}
              aria-valuemax={tip}
              aria-valuenow={scrubHeight ?? tip}
              {...noCallout}
              onPointerDown={(e) => {
                e.preventDefault(); e.stopPropagation()
                dragging.current = true
                ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
                scrubTo(e.clientX)
              }}
              onPointerMove={(e) => { if (dragging.current) scrubTo(e.clientX) }}
              onPointerUp={() => { dragging.current = false }}
              onPointerCancel={() => { dragging.current = false }}
            >
              <span className="explorer__line" />
              <span className="explorer__walked" style={{ width: `${fraction * 100}%` }} />
              <span className="explorer__mark" style={{ left: `${fraction * 100}%` }} />
            </div>

            <button className="explorer__btn" title="Forward one block (hold to repeat)" aria-label="Forward one block" disabled={scrubHeight === tip} {...bind(step(1))}>▶</button>
            <button className="explorer__btn" title={`Forward ${JUMP} blocks (hold to repeat)`} aria-label={`Forward ${JUMP} blocks`} disabled={scrubHeight === tip} {...bind(step(JUMP))}>»</button>
            <button
              className={`explorer__btn linescrub__hash ${typing !== null ? 'is-on' : ''}`}
              title="Go to a block number"
              aria-label="Type a block number to go to"
              aria-expanded={typing !== null}
              {...noCallout}
              onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); setTyping((t) => (t === null ? '' : null)) }}
            ><Hash size={12} strokeWidth={2.5} aria-hidden /></button>
          </div>

          {typing !== null && (
            <form className="linescrub__goto" onSubmit={(e) => { e.preventDefault(); goTyped() }}>
              <input
                className="linescrub__goto-input"
                inputMode="numeric"
                pattern="[0-9]*"
                autoFocus
                placeholder={`block 0 to ${tip}`}
                aria-label="Block number"
                value={typing}
                onChange={(e) => setTyping(e.target.value.replace(/[^\d]/g, ''))}
                onKeyDown={(e) => { if (e.key === 'Escape') setTyping(null) }}
              />
              <button className="linescrub__set" type="submit" disabled={!typedOk}>GO</button>
              {typedHeight !== null && !typedOk && <span className="linescrub__goto-note">The newest block is {tip}.</span>}
            </form>
          )}

          <div className="explorer__meta linescrub__meta">
            <div className="linescrub__info">
              <span className="explorer__type">BLOCK {scrubHeight}</span>
              {stop ? (
                <>
                  <span className={`linescrub__kind linescrub__kind--${stop.kind}`}>
                    {stop.kind === 'port' ? 'PORT · IDEASPACE' : "LANDFALL · DATASPACE · EARTH'S SURFACE"}
                  </span>
                  {stop.kind === 'landfall' && <span className="explorer__when">{formatLatLon(stop)}</span>}
                </>
              ) : (
                <span className="explorer__when">NO BLOCK DATA</span>
              )}
            </div>
            <div className="linescrub__actions">
            <DestinationButton destination={destination} height={stop ? scrubHeight : null} />
            </div>
          </div>
          {/* BOARD and the ride buttons, under SET DESTINATION, so the menu need not open to ride (arkinox, 2026-11-30). */}
          <ChipRide />
          </>)}
        </div>
      )}
    </div>
  )
}

/**
 * SET DESTINATION, or the destination that is set (arkinox, 2026-10-15). With
 * none set, it sets `height`. With one set, it is a dead label naming that
 * block, whatever block is scrubbed or viewed, and CLEAR DESTINATION stands
 * beside it as its own button: a destination changes only by clearing it.
 */
export function DestinationButton({ destination, height }: { destination: number | null; height: number | null }): JSX.Element {
  if (destination !== null) {
    return (
      <span className="linescrub__dest">
        <button className="linescrub__set linescrub__set--attached" disabled title={`Your ride goes to block ${destination}. Clear it to choose another.`}>
          DESTINATION: BLOCK {destination}
        </button>
        <button
          className="linescrub__clear"
          title="Clear the destination"
          {...noCallout}
          onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); clearRideDestination() }}
        ><X size={11} strokeWidth={2.5} aria-hidden /> CLEAR DESTINATION</button>
      </span>
    )
  }
  return (
    <button
      className="linescrub__set"
      disabled={height === null}
      {...noCallout}
      onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); if (height !== null) setRideDestination(height) }}
    >SET DESTINATION</button>
  )
}

/**
 * The HYPERSPACE chip for a block tapped in the scene, at the foot of the top-left stack, under the fold arrow (App.tsx),
 * as a tapped shard's OPEN chip is (hud/ShardOfferChip.tsx): its coming and going moves no other chip, and folding the
 * chips never hides it. Its tap opens the scrubber on that block, where SET DESTINATION, BOARD and the rides are; the
 * open scrubber's chip takes the top of the stack, and closing it brings this one back while the block stays selected.
 */
export function BlockHyperspaceLine(): JSX.Element | null {
  const selected = useHyperspace((s) => s.viewOwned ? s.viewedStop : null)
  const onBlock = useCyberspace((s) => selectedBlockOf(selected !== null, selected, s.focus, s.cursor, s.anchorPlane))
  const open = useHyperspace((s) => s.scrubHeight !== null)
  const destination = useHyperspace((s) => s.destination)
  const syncStatus = useHyperspace((s) => s.sync.status)
  const syncPercent = useHyperspace((s) => syncPercentOf(s.sync.loaded, s.sync.total))
  const ready = useHyperspace((s) => s.sync.status === 'ready' && s.tipHeight !== null)
  // A shard's OPEN chip up too: it alone, so nothing moves up when it goes (ShardOfferLine).
  const offered = useShardOffer((s) => s.offer !== null)
  if (!blockChipShown(open, destination, onBlock, offered) || onBlock === null) return null
  return (
    <div className="blockchip-line">
      <button
        className="hudnotice hudnotice--info chamfered linescrub__chip"
        {...noCallout}
        disabled={!ready}
        onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); if (ready) toggleScrubber() }}
        aria-label={`Show line scrubber at block ${onBlock}`}
        aria-pressed={false}
      >
        <Zap className="hudnotice__icon" size={12} strokeWidth={2.25} aria-hidden />
        {blockChipLabel(syncStatus, syncPercent, 100, ready, onBlock)}
      </button>
    </div>
  )
}
