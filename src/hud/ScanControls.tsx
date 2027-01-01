/**
 * ScanControls.tsx - SCAN mode's height and its SCAN button (arkinox,
 * 2026-11-14): "The height controls for scan can go on the left side where
 * the fly forward and backward buttons are for VIEW mode. I imagine the
 * height buttons would be much like the floor up and down buttons in the
 * workshop. Except I think it should say scan height x." and "some sort of
 * button that lets you initiate the scan once you've chosen the height.
 * Maybe that button is to the right of the height up and down buttons that
 * are styled like the view fly buttons and it says scan."
 *
 * They stood first where VIEW's fly buttons stood: the workshop rail's up,
 * value and down, reading SCAN HEIGHT and the height, and a SCAN button
 * beside them. Under the height (arkinox, 2026-11-15: "Can you make
 * them say a time estimate in white text for how long that height will take
 * to scan?", then: never FREE or HELD): UNKNOWN and how long this device
 * takes, from its benchmark (store/useScan.ts scanSeconds); COMPLETE for a
 * cube already held, which SCAN only asks the relays about again; HOSAKA
 * above the device max, the price on the SCAN button. At the top of the
 * range, DEVICE MAX or HOSAKA MAX on a line of its own, pinned to the
 * plate's bottom edge out of the flow, so it coming never moves the two
 * lines above it (they stay centred). The words are white with a
 * dark edge, readable over the brightest scene. Every key is printed on
 * its button (arkinox, 2026-11-15: "the scan keyboard hints - i wanted them
 * like the keyboard hints in the Controls pad"): , on down, . on up, SPACE
 * on SCAN, and none while the key does nothing. While a scan runs the button
 * is CANCEL and the status line says how far along it is;
 * then what it found. That line has its room kept in every state, as tall as
 * its longest (three lines), so it showing or going never moves a button
 * (arkinox, 2026-11-15: "I don't like the layout jump here. 'press again to
 * pay' text shifts the buttons up."). A HOSAKA height the Cloud compute mode
 * asks about (ASK, or AUTO over its cap) takes two taps, and always two
 * presses of Space: the first arms CONFIRM with the price, the second pays
 * (store/useScan.ts scanSpace); the line says only PRESS AGAIN TO PAY, the
 * price being on the button already. A HOSAKA scan paid for has no CANCEL:
 * it finishes, and the key is held as bought.
 *
 * Where they stand now (owner, 2026-12-05: "scan height adjustment buttons
 * are missing..."): on VIEW's row, in the hotbar's place. #1109 put VIEW on
 * MAIN's frame and moved the fly buttons' dock (.flyorbs, which these wore)
 * onto NUDGE's row, hidden on a touch screen and under 700px wide, so on a
 * phone or a foldable SCAN had no height and no SCAN button at all, and with
 * a mouse the old column stood over the row. The hotbar stands down while
 * SCAN is on (terrain/Hotbar.tsx ViewHotbar), so its band is free and the
 * same size at every width: down, the height, up, and the SCAN button under
 * the SCAN visor, on the row's own nine columns, so turning SCAN on or off
 * moves nothing. SCAN itself is lit, solid purple with dark words like the
 * lit VIEW under it, so it never reads as the visor's switched-off twin.
 * The status line stands on NUDGE's row between GOAL and the visor (the fly
 * buttons are not shown in SCAN), the pay terms over the visor. NUDGE's row
 * keeps the hotbar's own gap over the controls (owner, 2026-12-05: "bring
 * the nudge row of buttons down"). The house chamfer; the keys printed as
 * the row prints them (boxed, in the corner, with a mouse only); , and . only while the key does
 * something, SPACE kept in its corner unseen, so SCAN's word never moves.
 */

import { useEffect, useState } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'
import { PayTerms } from './ui/PayTerms'
import { Key } from '../terrain/TerrainKey'
import { useCyberspace } from '../store/useCyberspace'
import { useBuilder } from '../store/useBuilder'
import { useSecrets } from '../store/useSecrets'
import { scanCancellable, scanPrice, scanSeconds, scanSpace, useScan, type ScanJob, type ScanResult } from '../store/useScan'
import { useCalibration } from '../lib/calibration'
import { ratioOf, useExperience } from '../lib/experience'
import { localKeyCeiling } from '../lib/deployPlan'
import { heldCube, scanRange, SCAN_MIN_HEIGHT, type ScanRange } from '../lib/scanCube'
import { noCallout, useRepeatable } from '../hooks/useRepeatable'
import type { CloudStatus } from '../store/useCyberspace'

/**
 * A wait in plain words, rounded the way a person would say it: under a
 * second, seconds to 10 then fives, minutes to 10 then fives, hours to 10
 * then fives, days.
 */
export function scanTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return 'TIME UNKNOWN'
  if (seconds < 1) return 'UNDER 1 SEC'
  const say = (n: number, unit: string): string => `ABOUT ${n} ${unit}`
  // Fives past 10, and a count that would round up to the next unit says that unit.
  const round = (n: number): number => (n < 9.5 ? Math.max(1, Math.round(n)) : Math.round(n / 5) * 5)
  if (seconds < 57.5) return say(round(seconds), 'SEC')
  const minutes = seconds / 60
  if (minutes < 57.5) return say(round(minutes), 'MIN')
  const hours = minutes / 60
  if (hours < 22.5) return say(round(hours), 'HR')
  const days = Math.round(hours / 24)
  return days > 99 ? 'OVER 99 DAYS' : say(days, days === 1 ? 'DAY' : 'DAYS')
}

/**
 * The words under the height, a line each (arkinox, 2026-11-15): never FREE
 * or HELD. A cube not held yet is UNKNOWN and how long this device takes to
 * scan it; a cube already held is COMPLETE (SCAN only asks the relays again);
 * a HOSAKA height says HOSAKA, and the SCAN button carries its price.
 */
export function scanTagLines(height: number, range: ScanRange, held: boolean, seconds: number | null): string[] {
  if (held) return ['COMPLETE']
  if (height > range.localMax) return ['HOSAKA']
  return ['UNKNOWN', seconds === null ? 'TIME UNKNOWN' : scanTime(seconds)]
}

/** The same words on one line: the tooltip, and what the tests read. */
export function scanTag(height: number, range: ScanRange, held: boolean, seconds: number | null): string {
  return scanTagLines(height, range, held, seconds).join(' · ')
}

/** What the SCAN button says under its word: a HOSAKA height's price, always, or that there is none yet. */
export function scanOrbSats(cloud: boolean, busy: boolean, price: number | null): string | null {
  if (!cloud || busy) return null
  return price === null ? 'NO PRICE' : `${price} SATS`
}

/**
 * The line under the controls while a scan runs, or after it. Armed, only
 * what to do: the price is on the CONFIRM button above it.
 */
export function scanLine(job: ScanJob | null, result: ScanResult | null, percent: number | null, elapsed: number, cloudStatus: CloudStatus, buyingStatus: 'submitting' | 'computing' | null, armed = false): string | null {
  if (!job && armed) return 'PRESS AGAIN TO PAY'
  if (job) {
    if (job.asking) return 'ASKING RELAYS'
    if (job.route === 'cloud') {
      if (cloudStatus === 'awaiting_payment') return 'PAY THE INVOICE'
      if (buyingStatus === 'submitting' || cloudStatus === 'quoting') return 'ASKING HOSAKA'
      return `HOSAKA SCANNING 2^${job.height}`
    }
    return `SCANNING 2^${job.height} · ${percent !== null ? `${percent}%` : `${elapsed} S`}`
  }
  if (!result) return null
  if (result.kind === 'cancelled') return 'CANCELED'
  if (result.kind === 'failed') return result.message
  // Said with its height: a scan at 2^H opens what was hidden at H, not below it.
  return result.count > 0 ? `FOUND ${result.count} AT 2^${result.height}` : `NOTHING AT 2^${result.height}`
}

/** A local scan's progress from the benchmark's estimate: never 100 until it is done. */
export function scanPercent(job: ScanJob | null, now: number): number | null {
  if (!job || job.route !== 'local' || job.asking || job.estSeconds === null || job.estSeconds <= 0) return null
  return Math.min(99, Math.floor(((now - job.startedAt) / 1000 / job.estSeconds) * 100))
}

/**
 * Only in SCAN: a thin gate, so the controls' subscriptions (the cursor, the
 * keys, the cloud) cost nothing in the other modes.
 */
export function ScanControls(): JSX.Element | null {
  const active = useScan((s) => s.active)
  const viewing = useCyberspace((s) => s.viewing())
  const building = useBuilder((s) => s.active)
  return active && viewing && !building ? <ScanDock /> : null
}

function ScanDock(): JSX.Element {
  const height = useScan((s) => s.height)
  const job = useScan((s) => s.job)
  const result = useScan((s) => s.result)
  const confirm = useScan((s) => s.confirm)
  const cloudOff = useCyberspace((s) => s.cloudPrefs.mode === 'off')
  const cloudCap = useCyberspace((s) => s.cloud.limits?.max_hop_height ?? null)
  const limitsKnown = useCyberspace((s) => s.cloud.limits !== null)
  const cloudStatus = useCyberspace((s) => s.cloud.status)
  const cloudJob = useCyberspace((s) => s.cloud.job)
  // A purchase refused for HOSAKA asking more puts its price on the button (ScanState.repriced).
  const repriced = useScan((s) => s.repriced)
  const ladderOrAsked = useCyberspace((s) => scanPrice(height, s))
  const price = repriced ? scanPrice(height) : ladderOrAsked
  // The benchmark landing moves the local max (localKeyCeiling reads it) and the time.
  const hopHeight = useCalibration((s) => s.hopHeight)
  const cantorMsByHeight = useCalibration((s) => s.cantorMsByHeight)
  const provider = useCyberspace((s) => s.cloud.provider)
  const experience = useExperience((s) => ratioOf(s.samples))
  const range = scanRange(localKeyCeiling(), !cloudOff, cloudCap)
  const cursor = useCyberspace((s) => s.cursor)
  const plane = useCyberspace((s) => s.anchorPlane)
  const keys = useSecrets((s) => s.keys)
  const held = heldCube(keys, cursor, plane, height) !== null
  const buying = useSecrets((s) => s.buying)
  const bind = useRepeatable()

  // HOSAKA's caps and prices, and only those (never a kept job resumed).
  useEffect(() => {
    if (!limitsKnown && !cloudOff) void useCyberspace.getState().fetchCloudLimits()
  }, [limitsKnown, cloudOff])

  // A height past the range now (HOSAKA switched off): back to the top of it.
  useEffect(() => {
    if (!job && height > range.top) useScan.getState().setHeight(range.top)
  }, [job, height, range.top])

  // A local scan's clock, while it computes.
  const [now, setNow] = useState(() => Date.now())
  const ticking = job !== null && job.route === 'local' && !job.asking
  useEffect(() => {
    if (!ticking) return
    const t = window.setInterval(() => setNow(Date.now()), 250)
    return () => window.clearInterval(t)
  }, [ticking])

  const cloud = !held && height > range.localMax
  const route = held ? 'held' : cloud ? 'cloud' : 'local'
  const armed = !job && confirm !== null && cloud && confirm.height === height && confirm.sats === price
  const cancellable = scanCancellable(job, { status: cloudStatus, job: cloudJob })
  const percent = scanPercent(job, now)
  const elapsed = job ? Math.max(0, Math.floor((now - job.startedAt) / 1000)) : 0
  const seconds = scanSeconds(height, route, { cantorMsByHeight, hopHeight, provider, experience })
  const line = scanLine(job, result, percent, elapsed, cloudStatus, buying?.status ?? null, armed)
  const goDisabled = job ? !cancellable : cloud && (price === null || buying !== null)
  const word = job ? (cancellable ? 'CANCEL' : cloudStatus === 'quoting' || buying?.status === 'submitting' ? 'ASKING' : 'PAID') : armed ? 'CONFIRM' : 'SCAN'
  const orbSats = scanOrbSats(cloud, job !== null, price)
  const s = useScan.getState

  const downOff = job !== null || height <= SCAN_MIN_HEIGHT
  const upOff = job !== null || height >= range.top

  return (
    <div className="scanorbs" role="group" aria-label="Scan">
      {/* Down, the height, up: , and . in that order, as on the keyboard. */}
      <button className="scanorbs__step scanorbs__step--down chamfered" {...bind(() => s().stepHeight(-1))} disabled={downOff} title="Lower the scan height (,)" aria-label="Lower the scan height">
        <ChevronDown size={18} strokeWidth={2.25} aria-hidden />
        {!downOff && <Key desktop>,</Key>}
      </button>
      <span className="scanorbs__value chamfered" title={scanTag(height, range, held, seconds)}>
        <b>SCAN HEIGHT {height}</b>
        {/* One line under the height: UNKNOWN and the time, COMPLETE, or HOSAKA. */}
        <span className="scanorbs__tags">
          {scanTagLines(height, range, held, seconds).map((words) => (
            <span key={words} className="scanorbs__tag">{words}</span>
          ))}
        </span>
        {/* At the top, why up stops: pinned to the plate's bottom edge (styles.css), so it coming never moves the lines above. */}
        <span className="scanorbs__max">{height >= range.top && !job ? (range.cloud ? 'HOSAKA MAX' : 'DEVICE MAX') : ''}</span>
      </span>
      <button className="scanorbs__step scanorbs__step--up chamfered" {...bind(() => s().stepHeight(1))} disabled={upOff} title={height < range.top ? 'Raise the scan height (.)' : range.cloud ? 'The highest height HOSAKA scans' : 'This device\'s max. Turn HOSAKA on to scan higher'} aria-label="Raise the scan height">
        <ChevronUp size={18} strokeWidth={2.25} aria-hidden />
        {!upOff && <Key desktop>.</Key>}
      </button>
      {/* A click, not a press: a touch that only starts on it never pays. */}
      <button
        className={`scanorb chamfered${job ? ' is-busy' : ''}${cloud && !job ? ' is-hosaka' : ''}${armed ? ' is-armed' : ''}`}
        disabled={goDisabled}
        title={job ? (cancellable ? 'Cancel the scan (X)' : 'HOSAKA is on it. The key lands in your keyring when it is done')
          : armed ? `Press again to pay ${confirm.sats} sats to HOSAKA for this cube (Space)`
          : cloud ? (price === null ? 'HOSAKA has not given a price for this height yet' : `Scan the purple cube. HOSAKA computes it for ${price} sats${seconds === null ? '' : `, in ${scanTime(seconds).toLowerCase()}`}. With Space, press twice to pay`)
          : 'Scan the purple cube for hidden things (Space)'}
        aria-label={job ? (cancellable ? 'Cancel the scan' : 'HOSAKA is scanning') : armed ? `Confirm: pay ${confirm.sats} sats` : cloud && price !== null ? `Scan for ${price} sats` : 'Scan'}
        {...noCallout}
        onPointerDown={(e) => e.stopPropagation()}
        // Space or Enter on the focused button are Space in SCAN: never one press to pay,
        // never again while held (store/useScan.ts scanSpace), and no click after.
        onKeyDown={(e) => {
          if (e.key !== ' ' && e.key !== 'Enter') return
          e.preventDefault()
          e.stopPropagation()
          if (job) { if (!e.repeat) s().cancel() } else scanSpace(e.repeat)
        }}
        onKeyUp={(e) => { if (e.key === ' ') e.preventDefault() }}
        onClick={(e) => {
          e.stopPropagation()
          if (job) s().cancel()
          // A click with no pointer (a screen reader's) asks twice too, as Space does.
          else if (!goDisabled) void s().start({ route, sats: cloud ? price : undefined, confirmFirst: e.detail === 0 })
        }}
      >
        <span className="scanorb__word">{word}</span>
        {orbSats && <span className="scanorb__sats">{orbSats}</span>}
        {/* Space does nothing while a scan runs (X cancels) or where the button is disabled: SPACE keeps its corner
            then, unseen, so the word never moves. */}
        <span className={`scanorb__key${job || goDisabled ? ' is-off' : ''}`}><Key desktop>SPACE</Key></span>
      </button>
      {/* On NUDGE's row between GOAL and SCAN, always there at one height, empty or not: nothing moves. */}
      <div className={`scanorbs__line${line && result?.kind === 'failed' && !job && !armed ? ' is-error' : ''}${line && percent !== null ? ' has-bar' : ''}`} role="status" title={line ?? undefined}>
        {line && <span>{line}</span>}
        {line && percent !== null && <span className="scanorbs__bar" aria-hidden><span style={{ width: `${percent}%` }} /></span>}
      </div>
      {/* The pay terms while the button sells a HOSAKA scan, over the controls. Its room is there whenever HOSAKA
          scans at all, empty or not, so stepping across the device max moves nothing. */}
      {range.cloud && <div className="scanorbs__terms">{cloud && <PayTerms scene />}</div>}
    </div>
  )
}
