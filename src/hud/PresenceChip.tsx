/**
 * PresenceChip.tsx — how many people are in this sector, and who.
 *
 * A sector is 2^30 gibsons on a side, so "in this sector" is not "beside
 * you": it is the part of cyberspace you are in, and the chip says so with
 * that word. Tap it for the names; TARGET makes one of them a target, which
 * is the existing path to their chain, their marker at any distance, and the
 * scene following them. Someone you already target is still here, so is
 * still counted and listed, their button reading TARGETED in their color
 * (tap to stop targeting, as everywhere else that button appears). A row's
 * picture opens the person's profile, as every avatar does (ProfileTap);
 * closing it comes back to the list, still open.
 *
 * Each row's eye hides that avatar from view, its body in the scene and its
 * HUD marker, and the eye on the title line hides everyone (owner,
 * 2026-12-09, item #14; store/avatarHide.ts). Someone you target still
 * shows. Hidden is this device's view only: nothing is published or muted.
 * A hidden row stays listed and counted, dimmed, so it can be shown again.
 */

import { setStatusPanel, useDropUnderChip, useStatusPanel, useStatusPanelOpen } from './statusPanels'
import { useEffect, useRef, useState } from 'react'
import { ModalClose } from './ui/ModalClose'
import { Eye, EyeOff, Users } from 'lucide-react'
import { useCyberspace } from '../store/useCyberspace'
import { REFRESH_MS, countedPeople, lookAgain, refreshPresence, sectorKey, usePresence, type Person } from '../store/usePresence'
import { useChat } from '../store/useChat'
import { useProfile } from '../hooks/useProfile'
import { ProfilePic, ProfileTap } from './ProfileBadge'
import { formatDistance } from 'sno-core/scale'
import type { Position } from '../lib/space'
import type { Plane } from 'cyberspace-core'
import { useEscape } from '../hooks/useEscape'
import { useMutes } from '../store/useMutes'
import { targetColor } from '../lib/targets'
import { hiddenIn, toggleAllHidden, toggleAvatarHidden, useHideChoice, type HideChoice } from '../store/avatarHide'

function ageLabel(at: number, now: number): string {
  const s = Math.max(0, now - at)
  if (s < 60) return 'now'
  if (s < 3600) return `${Math.floor(s / 60)}m ago`
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`
  return `${Math.floor(s / 86400)}d ago`
}

/** How far `p` is from `at`: the largest of the three axes, as each row prints it. */
export function farFrom(p: Pick<Person, 'position'>, at: Position): bigint {
  const d = [p.position.x - at.x, p.position.y - at.y, p.position.z - at.z].map((v) => (v < 0n ? -v : v))
  return d.reduce((a, b) => (a > b ? a : b), 0n)
}

/**
 * The open list's order (coordinator ruling, 2026-12-03): nearest first, the
 * most recently active first among equals. Every one counted is listed (the
 * list scrolls inside the panel), so the count and the rows always agree.
 */
export function nearestFirst<T extends Pick<Person, 'position' | 'lastActive'>>(people: readonly T[], at: Position): T[] {
  return [...people].sort((a, b) => {
    const da = farFrom(a, at)
    const db = farFrom(b, at)
    return da < db ? -1 : da > db ? 1 : b.lastActive - a.lastActive
  })
}

/** How often the open list may change its order (unless someone new arrives): rows never jitter as people move. */
export const REORDER_MS = 2000

/** The open list's order as last worked out, and when. */
export interface ListOrder { order: readonly string[]; at: number }

/**
 * The order to draw `people` in: the last one kept while it is younger than
 * REORDER_MS and names everyone listed, else worked out afresh from `here`
 * (nearestFirst). Someone new is sorted in at once; someone gone just drops out.
 */
export function keptOrder<T extends Pick<Person, 'pubkey' | 'position' | 'lastActive'>>(prev: ListOrder | null, people: readonly T[], here: Position, now: number): { list: T[]; kept: ListOrder } {
  if (prev && now - prev.at < REORDER_MS) {
    const known = new Set(prev.order)
    if (people.every((p) => known.has(p.pubkey))) {
      const by = new Map(people.map((p) => [p.pubkey, p]))
      return { list: prev.order.map((k) => by.get(k)).filter((p): p is T => p !== undefined), kept: prev }
    }
  }
  const list = nearestFirst(people, here)
  return { list, kept: { order: list.map((p) => p.pubkey), at: now } }
}

/**
 * The open list in order. Where you stand is read when the order is worked
 * out, never subscribed to, so moving re-renders nothing while the list is
 * closed; open, a tick every REORDER_MS lets the order catch up.
 */
function useListOrder<T extends Pick<Person, 'pubkey' | 'position' | 'lastActive'>>(people: readonly T[], open: boolean): T[] {
  const kept = useRef<ListOrder | null>(null)
  const [, tick] = useState(0)
  useEffect(() => {
    if (!open) { kept.current = null; return }
    const t = window.setInterval(() => tick((n) => n + 1), REORDER_MS)
    return () => window.clearInterval(t)
  }, [open])
  if (!open) return []
  const next = keptOrder(kept.current, people, useCyberspace.getState().position, Date.now())
  kept.current = next.kept
  return next.list
}

/** The eye's icon size: the people icon's, in a 26px box like the ✕ and TARGET beside it. */
const EYE_PX = 13

function Row({ person, now, hide }: { person: Person; now: number; hide: HideChoice }): JSX.Element {
  const profile = useProfile(person.pubkey)
  const me = useCyberspace((s) => s.position)
  const on = useCyberspace((s) => !!s.targets[person.pubkey])
  const name = profile?.name ?? `${person.pubkey.slice(0, 12)}…`
  const far = farFrom(person, me)
  const hidden = hiddenIn(hide, person.pubkey)
  // Out of view only while not a target: a target shows whatever its eye says, so its row is lit and its eye open.
  // The choice is kept, and is back in force once they are no longer a target.
  const out = hidden && !on
  return (
    <li className={`presence__row${out ? ' is-hidden' : ''}`}>
      {/* The picture opens their profile over the list, which is there again when it closes (modalStack; owner, 2026-11-14). */}
      <ProfileTap pubkey={person.pubkey} title={name}><ProfilePic pubkey={person.pubkey} size={20} /></ProfileTap>
      <span className="presence__who">
        <span className="presence__name">{name}</span>
        <span className="presence__meta">{formatDistance(far)} away · {ageLabel(person.lastActive, now)}</span>
      </span>
      <button
        className={`targets__toggle presence__target ${on ? 'is-on' : ''}`}
        style={on ? { color: targetColor(person.pubkey), borderColor: targetColor(person.pubkey) } : undefined}
        aria-pressed={on}
        title={on ? 'Stop targeting' : 'Target'}
        onClick={() => useCyberspace.getState().toggleTarget(person.pubkey, profile?.name ?? null)}
      >{on ? 'TARGETED' : 'TARGET'}</button>
      <button
        type="button"
        className={`targets__toggle targets__toggle--mini presence__eye${out ? ' is-hidden' : ''}`}
        aria-pressed={hidden}
        aria-label={hidden ? `Show ${name}` : `Hide ${name}`}
        title={hidden ? 'Show' : 'Hide'}
        onClick={() => toggleAvatarHidden(person.pubkey)}
      >{out ? <EyeOff size={EYE_PX} strokeWidth={2.25} aria-hidden /> : <Eye size={EYE_PX} strokeWidth={2.25} aria-hidden />}</button>
    </li>
  )
}

/** What decides whether the place on screen is your own sector. */
export interface SectorView {
  spectate: unknown
  /** Where you stand, and in which plane. */
  position: Position
  headPlane: Plane
  /** The scene's origin: what every view (VIEW, /C/, a hyperspace stop, an item, history, a pin) moves. */
  anchor: Position
  anchorPlane: Plane
  /** The cursor and the plane it is lined up in. */
  cursor: Position
  plane: Plane
}

/**
 * Whether the place on screen is somewhere other than your own sector (one
 * rule for every way of looking elsewhere, arkinox, 2026-10-15): spectating
 * someone; the scene anchored in another sector or plane, which is what VIEW,
 * a /C/ link, a hyperspace stop, a focused item, a pin and history all do;
 * or the cursor lined up in another sector or plane. A hyperspace stop view
 * moves the anchor and leaves the cursor at your head, which is how the chip
 * stayed up over a port in ideaspace.
 */
export function awayFromOwnSector(s: SectorView): boolean {
  if (s.spectate !== null) return true
  const home = sectorKey(s.position)
  if (s.anchorPlane !== s.headPlane || sectorKey(s.anchor) !== home) return true
  return s.plane !== s.headPlane || sectorKey(s.cursor) !== home
}

/** How long the chip stays lit after someone arrives. */
const ARRIVAL_MS = 4000

export function PresenceChip(): JSX.Element | null {
  const people = usePresence((s) => s.people)
  // Nobody blocked is counted or listed (store/useMutes).
  const blocked = useMutes((s) => s.muted.pubkeys)
  const loading = usePresence((s) => s.loading)
  // The search gave up without finishing: never NOBODY, which it does not know (usePresence MAX_FAILURES).
  const stopped = usePresence((s) => s.searchStopped)
  const lastArrivalAt = usePresence((s) => s.lastArrivalAt)
  const me = useCyberspace((s) => s.identity.pubkey)
  const muted = useChat((s) => s.muted)
  // "In this sector" means yours, where you stand and are looking (arkinox,
  // 2026-10-11): while spectating someone else, or with the cursor in another
  // sector than your own position, the count is about somewhere you are not,
  // so the chip steps aside.
  const away = useCyberspace(awayFromOwnSector)
  // One status-row panel open at a time (hud/statusPanels.ts): opening this closes the CHAIN explorer, NEARBY or the notices.
  const open = useStatusPanelOpen('people')
  const setOpen = (next: boolean | ((was: boolean) => boolean)): void => {
    setStatusPanel('people', typeof next === 'function' ? next(useStatusPanel.getState().open === 'people') : next)
  }
  useEffect(() => { if (away) setStatusPanel('people', false) }, [away])
  // Unmounted (the chips folded away, the row redrawn), the list is closed, as it was when it lived in the chip.
  useEffect(() => () => setStatusPanel('people', false), [])
  // The open list is a chip on the Escape stack (arkinox, 2026-10-01).
  useEscape('chip', open, () => setOpen(false))
  // Opening searches again (by author too, or the whole search if none finished); open, a quick look at the
  // newest actions every REFRESH_MS, none while the tab is hidden (the live feed carries the rest).
  useEffect(() => {
    if (!open) return
    refreshPresence()
    const t = window.setInterval(() => { if (document.visibilityState !== 'hidden') lookAgain() }, REFRESH_MS)
    return () => window.clearInterval(t)
  }, [open])
  // Lit for a few seconds after an arrival, then back to plain.
  const [lit, setLit] = useState(false)
  useEffect(() => {
    if (lastArrivalAt === null) return
    setLit(true)
    const t = window.setTimeout(() => setLit(false), ARRIVAL_MS)
    return () => window.clearTimeout(t)
  }, [lastArrivalAt])
  // Your targets count and list too: who is nearby is not who you follow (arkinox, 2026-11-14).
  const others = countedPeople(people, me, blocked).sort((a, b) => b.lastActive - a.lastActive)
  // Open, every one counted, nearest first, the order steady for REORDER_MS at a time (coordinator, 2026-12-03).
  const listed = useListOrder(others, open)
  const hide = useHideChoice()
  // The open list right under this chip, wherever the chip sits in the row (statusPanels.ts placeDropUnderChip).
  const dropRef = useDropUnderChip()
  // Gone when there is nothing to say and nobody is reading it. Open, it
  // stays until closed, whatever the scan does meanwhile.
  if (away) return null
  if (others.length === 0 && !loading && !stopped && !open) return null
  const now = Math.floor(Date.now() / 1000)
  const label = others.length > 0 ? `${others.length} IN THIS SECTOR` : loading ? 'SCANNING' : stopped ? 'SEARCH STOPPED' : 'NOBODY IN THIS SECTOR'
  const title = "Tap for what this is doing. An arrival lights this chip"
    + (muted ? "; the sound is off, which is the chat's mute." : " and chimes; the chat's mute silences it.")
  // Compact, in the status row (owner, 2026-12-03): the people icon and the count. Open, the names drop
  // under the chip (laid over the row, styles.css .presence--drop), so the row itself never grows or moves.
  return (
    <div className={`statchip-wrap${open ? ' is-open' : ''}`} role="status">
      <button
        type="button"
        className={`statchip statchip--presence chamfered${open ? ' is-open' : ''}${lit ? ' is-arrival' : ''}`}
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label={label}
        title={title}
      >
        <Users size={13} strokeWidth={2.25} aria-hidden />
        <span className="statchip__n">{others.length > 0 ? others.length : loading ? '…' : stopped ? '?' : 0}</span>
      </button>
      {open && (
        <div ref={dropRef} className="hyperbar presence is-open presence--drop hudplate hudpanel chamfered">
          <div className="presence__droptop">
            <span className="hyperbar__label">{label}</span>
            <span className="presence__dropacts">
              <button
                type="button"
                className={`targets__toggle targets__toggle--mini presence__eye${hide.all ? ' is-hidden' : ''}`}
                aria-pressed={hide.all}
                aria-label={hide.all ? 'Show everyone' : 'Hide everyone'}
                title={hide.all ? 'Show everyone' : 'Hide everyone'}
                onClick={toggleAllHidden}
              >{hide.all ? <EyeOff size={EYE_PX} strokeWidth={2.25} aria-hidden /> : <Eye size={EYE_PX} strokeWidth={2.25} aria-hidden />}</button>
              <ModalClose onClose={() => setOpen(false)} title="Close (Esc)" />
            </span>
          </div>
          <p className="presence__explain">{stopped ? 'The search could not finish. Close and open this to try again.' : 'Searching cyberspace for nearby avatars.'}</p>
          {others.length > 0 && (
            <ul className="presence__list">
              {/* Every one counted, nearest first; the list scrolls inside the panel (styles.css .presence__list). */}
              {listed.map((p) => <Row key={p.pubkey} person={p} now={now} hide={hide} />)}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
