/**
 * RideDock.tsx - the ride screen past the tour (store/rideScreen.ts; owner, 2026-12-18): MAIN's shell, with the ride
 * where MAIN says what is under way.
 *
 * - RidePlate: the ride's plate in the hotbar's band, the row's nine columns wide: the HOSAKA mark (a ride via HOSAKA)
 *   or hyperspace's bolt, what the ride is doing, its progress as a hairline along the plate's foot, and CANCEL (EXIT
 *   while only boarded) in its last two columns, over the row's mode button. On the ride screen and in VIEW over the
 *   ride alike; in VIEW the hotbar and NUDGE's bar stand on top of it (styles.css "The ride screen").
 * - CANCEL takes two presses (owner: "maybe cancel should be 2 presses"): the first lights it as CANCEL? for
 *   CONFIRM_MS, the second within that time cancels; otherwise it goes back as it was. No words beside it.
 * - RideRow (the ride screen only): MAIN's bottom row on its nine columns, MENU, CHAT, the star (SAVED, T), the pinned
 *   blueprint, BAG and VIEW where MAIN has them; STOP's column is held empty, so nothing moves when the ride lands and
 *   MAIN's row comes back. VIEW (V) opens VIEW over the ride; I opens the bag.
 * - RideHotbar (the ride screen only): the hotbar, its nine slots over the plate exactly where VIEW over the ride has
 *   them, so the ride screen is every mode's HUD (owner, 2026-12-19: "old controls instead of new ones") and VIEW opened
 *   from it moves nothing. A slot is chosen (1 to 9) and an empty one opens the bag, as in VIEW; nothing places from
 *   here, so there is no PLACE HERE: VIEW over the ride places. MAIN's SMASH, SURVEY, PLACE, JUMP and DOWN wait for the
 *   landing, as MAIN does: each one would move or extend the chain the ride's proof is bound to.
 *
 * The words are the ride bar's as they were (hud/HyperspaceBar.tsx), but boarded with no ride yet, which says BOARDED
 * and no instruction line.
 */

import { useEffect } from 'react'
import { Backpack, Eye, Octagon, Zap } from 'lucide-react'
import { formatMs } from '../lib/space'
import { rideFraction } from '../lib/hyperspace/ridePool'
import { useCyberspace } from '../store/useCyberspace'
import { hosakaRideUnderWay, useRideRun } from '../store/rideRun'
import { useRideScreen } from '../store/rideScreen'
import { pressView } from '../store/viewToggle'
import { useTerrain } from '../store/useTerrain'
import { useWorkshop } from '../store/useWorkshop'
import { abortRide } from './HyperspacePanel'
import { DockPinned, DockStar } from '../terrain/TerrainDock'
import { HotbarSlots, tapSlot } from '../terrain/Hotbar'
import { slotKey } from '../terrain/terrainInput'
import { closeBagByHand } from '../terrain/openBag'
import { modalUp } from '../hooks/useEscape'
import { noCallout } from '../hooks/useRepeatable'
import { Key } from '../terrain/TerrainKey'
import { useTwoPress } from './twoPress'

export { CONFIRM_MS, SETTLE_MS, useTwoPress } from './twoPress'

/** The ride's words, its fraction done, whose ride it is, and its way out. */
export interface RideLine {
  label: string
  meta: string
  fraction: number | null
  hosaka: boolean
  end: 'CANCEL' | 'EXIT'
}

/** What the plate says, from the identity's cloud state, the ride proved here and the boarding. Pure. */
export function rideLineOf(
  cs: { transit: unknown | null; cloud: { status: string; progress: number | null; job: { action: string } | null } },
  progress: ReturnType<typeof useRideRun.getState>['progress'],
): RideLine {
  if (hosakaRideUnderWay(cs)) {
    const status = cs.cloud.status
    const meta = status === 'awaiting_payment' ? 'AWAITING PAYMENT'
      : status === 'verifying' ? 'CHECKING THE PROOF HERE'
        : status === 'computing' ? 'HOSAKA IS COMPUTING THE PROOF'
          : 'STARTING'
    const fraction = status === 'computing' && cs.cloud.progress !== null ? cs.cloud.progress : null
    return { label: `RIDING VIA HOSAKA${fraction !== null ? ` ${Math.round(fraction * 100)}%` : ''}`, meta, fraction, hosaka: true, end: 'CANCEL' }
  }
  if (progress !== null) {
    const fraction = rideFraction(progress)
    const eta = progress.etaMs != null ? ` · ETA ${formatMs(progress.etaMs)}` : ''
    const meta = progress.price === null ? `BLOCK ${progress.done}/${progress.total}${eta}` : `PRICE ${progress.price.attempts}/~${progress.price.expected}${eta}`
    return { label: `RIDING ${Math.round(fraction * 100)}%`, meta, fraction, hosaka: false, end: 'CANCEL' }
  }
  return { label: cs.transit !== null ? 'BOARDED' : 'HYPERSPACE', meta: '', fraction: null, hosaka: false, end: 'EXIT' }
}

/**
 * The ride's way out, as the ride bar had it: HOSAKA's job let go (unpaid, nothing is charged; paid, the job is kept
 * for RESUME in the Cloud compute panel), a ride proved here stopped, and the boarding forgotten, so MAIN opens where
 * you stand (store/mainOrView.ts). The wire needs nothing: the next ordinary hop cancels a boarding there (§3.3).
 */
export function endRide(): void {
  const cs = useCyberspace.getState()
  if (hosakaRideUnderWay(cs)) cs.cancelCloud()
  abortRide()
  useCyberspace.getState().cancelTransit()
}

function RideEnd({ end }: { end: RideLine['end'] }): JSX.Element {
  const { armed, press } = useTwoPress(endRide)
  return (
    <button
      type="button"
      className={`rideplate__end chamfered${armed ? ' is-armed' : ''}`}
      aria-pressed={armed}
      title={end === 'CANCEL' ? 'Cancel the ride: press twice' : 'Leave the line: press twice'}
      {...noCallout}
      onClick={(e) => { e.currentTarget.blur(); press() }}
    >
      <Octagon size={14} strokeWidth={2.25} aria-hidden />
      <span className="rideplate__word">{armed ? `${end}?` : end}</span>
    </button>
  )
}

/** The ride's plate (see the file's head). */
export function RidePlate(): JSX.Element {
  const transit = useCyberspace((s) => s.transit)
  const status = useCyberspace((s) => s.cloud.status)
  const cloudProgress = useCyberspace((s) => s.cloud.progress)
  const action = useCyberspace((s) => s.cloud.job?.action ?? null)
  const logo = useCyberspace((s) => s.cloud.provider?.logo ?? null)
  const progress = useRideRun((s) => s.progress)
  // A ride that failed leaves you boarded: its reason under BOARDED, in the words the ride bar and the panel use.
  const runError = useRideRun((s) => s.error)
  const cloudError = useCyberspace((s) => s.cloud.rideError)
  const failed = runError ?? cloudError
  const line = rideLineOf({ transit, cloud: { status, progress: cloudProgress, job: action ? { action } : null } }, progress)
  if (line.end === 'EXIT' && failed) line.meta = failed
  return (
    <div className={`rideplate chamfered${line.hosaka ? ' rideplate--hosaka' : ''}`} role="status" aria-label={`${line.label}${line.meta ? `. ${line.meta}` : ''}`}>
      <span className="rideplate__glyph" aria-hidden>
        {line.hosaka
          ? <img src={logo ?? '/hosaka-mark.png'} alt="" width={22} height={24} decoding="async" />
          : <Zap size={18} strokeWidth={2} />}
      </span>
      <span className="rideplate__text" aria-hidden>
        <span className="rideplate__label">{line.label}</span>
        <span className="rideplate__meta">{line.meta || ' '}</span>
      </span>
      {/* Keyed by its word, so CANCEL and EXIT never share an armed press. */}
      <RideEnd key={line.end} end={line.end} />
      <span className="rideplate__bar" aria-hidden style={{ ['--ride-f' as string]: String(line.fraction ?? 0) }} />
    </div>
  )
}

/** BAG on the ride screen: MAIN's BAG (I), opening the bag in its own room (App bagAlone). */
function RideBag(): JSX.Element {
  const open = useTerrain((s) => s.sheet)
  return (
    <button
      type="button"
      className={`terraindock__btn terraindock__btn--bag chamfered${open ? ' is-on' : ''}`}
      aria-pressed={open}
      title="Inventory (I)"
      aria-label="Open the inventory (I)"
      onClick={(e) => { e.currentTarget.blur(); if (open) closeBagByHand(); else useTerrain.getState().setSheet(true) }}
    >
      <Backpack size={18} strokeWidth={2} aria-hidden />
      <Key desktop>I</Key>
    </button>
  )
}

/** VIEW over the ride, in MAIN's GO column: not lit (the ride is the mode you are in), a press opens it (V). */
function RideView(): JSX.Element {
  return (
    <button
      type="button"
      className="terraindock__btn ridedock__view chamfered"
      aria-pressed={false}
      title="VIEW (V)"
      aria-label="VIEW (V)"
      aria-keyshortcuts="V"
      {...noCallout}
      onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); pressView() }}
    >
      <Eye size={16} strokeWidth={2} aria-hidden />
      <span className="terraindock__word">VIEW</span>
      <Key desktop>V</Key>
    </button>
  )
}

/** I opens and shuts the bag on the ride screen, and 1 to 9 choose a slot, as in MAIN and VIEW (terrain/Hotbar.tsx). */
function useBagKey(): void {
  useEffect(() => {
    const down = (ev: KeyboardEvent): void => {
      if (ev.metaKey || ev.ctrlKey || ev.altKey || useWorkshop.getState().open) return
      const t = ev.target as HTMLElement | null
      if (t?.closest?.('input, textarea, select, [contenteditable="true"]')) return
      const slot = slotKey(ev.code)
      if (slot !== null) {
        if (document.querySelector('[aria-modal="true"]')) return
        ev.preventDefault(); ev.stopImmediatePropagation()
        if (!ev.repeat) tapSlot(slot, true)
        return
      }
      if (ev.code !== 'KeyI') return
      const sheet = useTerrain.getState().sheet
      if (!sheet && (modalUp() || document.querySelector('[aria-modal="true"]'))) return
      ev.preventDefault(); ev.stopImmediatePropagation()
      if (!ev.repeat) { if (sheet) closeBagByHand(); else useTerrain.getState().setSheet(true) }
    }
    window.addEventListener('keydown', down, true)
    return () => window.removeEventListener('keydown', down, true)
  }, [])
}

/** The ride screen's hotbar, over the plate where VIEW over the ride has it (see the file's head). */
function RideHotbar(): JSX.Element {
  return (
    <div className="terrain-viewbar ridebar">
      <div className="terrain-viewline" aria-hidden />
      <HotbarSlots view />
    </div>
  )
}

/** The ride screen's bottom row (see the file's head). */
function RideRow(): JSX.Element {
  useBagKey()
  return (
    <div className="terraindock ridedock" role="toolbar" aria-label="Menu, chat, saved, bag and view">
      <span className="terraindock__plate terraindock__plate--menu chamfered" aria-hidden />
      <span className="terraindock__plate terraindock__plate--chat chamfered" aria-hidden />
      <DockStar />
      <DockPinned />
      <RideBag />
      <RideView />
    </div>
  )
}

/** The ride screen's parts for App: the plate on the ride screen and in VIEW over it, the row on the ride screen. */
export function RideDock({ covered = false }: { covered?: boolean }): JSX.Element | null {
  const screen = useRideScreen()
  if (screen === 'off' || covered) return null
  return (
    <>
      <RidePlate />
      {screen === 'home' && <RideHotbar />}
      {screen === 'home' && <RideRow />}
    </>
  )
}
