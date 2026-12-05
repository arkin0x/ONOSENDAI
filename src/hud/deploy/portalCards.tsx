/**
 * portalCards.tsx - the deploy bar's PORTAL and PORTAL NAME cards: where a
 * portal being placed leads (store/portalDraft.ts; DECK-0003 §3.6), as the
 * approved card design draws them (deploy-redesign PROPOSAL, owner
 * 2026-11-30).
 *
 * Only for a shard whose build holds a portal surface (the workshop's PORTAL
 * switch, on it or on a part it places). The two cards come after TURN,
 * SCALE, HEIGHT, STEP and ROOM (owner, 2026-12-02: rotation first) when the
 * deck opens with them; arriving later, at the end of the item cards.
 *
 * | Card | Value | Controls | Foot |
 * |---|---|---|---|
 * | PORTAL | `→ Upper deck` | SELECT · AVATAR · PICK · PASTE, and RETURN for the whole deploy once arriving through a portal lined it up | the hop's time first, then how far (`HOP 40 S · 3.2 µm`), one line: a phone cuts the end, never the time |
 * | PORTAL NAME | the name | a text field, off until it leads somewhere (SELECT counts) | WHAT ENTER CALLS IT |
 *
 * SELECT (first, and the default): HIDE holds the portal where it is aimed,
 * the cursor goes on to pick the endpoint with a shimmering arrow to it
 * (scene/PortalArrow.tsx), HIDE reads CONFIRM and CANCEL goes back to aiming;
 * the deck shows the PORTAL card alone meanwhile (owner, 2026-11-30). PICK
 * opens a sheet over the screen, as OTHER on MODEL does (LookPicker), listing
 * NONE (a window that leads nowhere), your starred places and your own
 * portals. PASTE turns the card's controls into the field, with a BACK tile.
 *
 * A portal is one way (owner, 2026-11-30): a way back is a second portal at
 * the far end, which RETURN offers on arrival.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, Navigation, Tag } from 'lucide-react'
import { formatDistance } from 'sno-core/scale'
import { noCallout } from '../../hooks/useRepeatable'
import { useEscape } from '../../hooks/useEscape'
import { useVisualViewport } from '../../hooks/useVisualViewport'
import { positionHex } from '../../lib/events'
import { cleanLabel, cutLabel, etaLabel, gibsonsBetween, parseDestination, portalEta, portalTo, readPortalTag, type PortalTo } from '../../lib/portal'
import { parseViewAt } from '../../lib/viewAt'
import { placeName } from '../../lib/starred'
import { useCalibration, recommendedHopHeight } from '../../lib/calibration'
import { usePortalDraft, portalDraftKey, seedPortalDraft, type PortalSource } from '../../store/portalDraft'
import { MAX_COMPUTE_HEIGHT, useCyberspace } from '../../store/useCyberspace'
import { buildAt, buildPlane, buildStepOf } from '../../lib/buildCursor'
import { deployPoint, MAX_SCALE_EXP } from '../../lib/space'
import { cancelPortalSelect } from '../../store/usePortals'
import { useShards, positionOf } from '../../store/useShards'
import { useStarred } from '../../store/useStarred'
import { ModalClose } from '../ui/ModalClose'
import { CardControls, CardFoot, CardValue, Choice, type DeployCardSpec } from './DeployCards'

/** One place PICK offers. */
export interface PortalPick { name: string; to: PortalTo }

/** What PICK lists: your starred places, then your own portals' places, each once. */
export function portalPicks(starred: ReadonlyArray<{ input: string; label: string; plane: 0 | 1; nickname?: string }>, mine: ReadonlyArray<{ eventId: string; at: { x: bigint; y: bigint; z: bigint }; plane: 0 | 1; leadsTo: PortalTo | null; name: string }>): PortalPick[] {
  const out: PortalPick[] = []
  const seen = new Set<string>()
  for (const s of starred) {
    const v = parseViewAt(s.input, s.plane)
    if (!v) continue
    const hex = positionHex(v.position, v.plane)
    if (seen.has(hex)) continue
    seen.add(hex)
    out.push({ name: placeName(s), to: portalTo(hex, placeName(s)) })
  }
  for (const m of mine) {
    const hex = positionHex(m.at, m.plane)
    if (seen.has(hex)) continue
    seen.add(hex)
    out.push({ name: `PORTAL · ${m.name}`, to: portalTo(hex, '') })
  }
  return out
}

/**
 * What PASTE leads to as its field reads: the coordinate typed, none for text
 * that is not one, and, for an empty field, what was already chosen (an EDIT's
 * own destination is never cleared by opening PASTE).
 */
export function pastedDestination(text: string, had: PortalTo | null): PortalTo | null {
  if (text.trim() === '') return had
  const hex = parseDestination(text)
  return hex ? portalTo(hex) : null
}

/** What a destination is called in the PORTAL card's tooltip: its name, or the coordinate cut short at both ends. */
export function destinationName(to: PortalTo, label: string): string {
  return cleanLabel(label) || `${to.hex.slice(0, 8)}…${to.hex.slice(-4)}`
}

/**
 * The PORTAL card's value: its name, or the coordinate's first 8 hex. No
 * ellipsis of its own, so a phone that cuts the value adds the only one
 * (412 px showed "6d8eff48……"); the full coordinate is the value's tooltip.
 */
export function destinationValue(to: PortalTo, label: string): string {
  return `→ ${cleanLabel(label) || to.hex.slice(0, 8)}`
}

/** The destination line: where, how far and how long from `from`, or that it leads nowhere (the PORTAL card's tooltip). */
export function destinationLine(to: PortalTo | null, label: string, from: { x: bigint; y: bigint; z: bigint }, eta: string | null, route: boolean, fromPlane: 0 | 1 = to?.plane ?? 0): string {
  if (!to) return 'Leads nowhere'
  return `→ ${destinationName(to, label)} · ${destinationFoot(to, from, eta, route, fromPlane)}`
}

/**
 * The PORTAL card's foot: the hop's time (or ROUTE), the other plane when it
 * is not this one, and how far. The time leads, so a phone that cuts the line
 * cuts the distance and never the time (390 px showed "6.29 nm · HOP UNDER…").
 */
export function destinationFoot(to: PortalTo, from: { x: bigint; y: bigint; z: bigint }, eta: string | null, route: boolean, fromPlane: 0 | 1 = to.plane): string {
  const far = formatDistance(gibsonsBetween(from, to.position))
  // The other plane is named only when it is not the one the portal is in.
  const plane = to.plane === fromPlane ? '' : to.plane === 1 ? 'I-SPACE' : 'D-SPACE'
  const time = route ? 'ROUTE' : eta ? `HOP ${eta.toUpperCase()}` : ''
  return [time, plane, far].filter(Boolean).join(' · ')
}

const SOURCES: Array<{ id: PortalSource; label: string; tip: string }> = [
  { id: 'select', label: 'SELECT', tip: 'HIDE, then move the cursor to the endpoint and CONFIRM' },
  { id: 'avatar', label: 'AVATAR', tip: 'Leads to where your avatar is' },
  { id: 'pick', label: 'PICK', tip: 'A starred place or one of your portals, or nowhere' },
  { id: 'paste', label: 'PASTE', tip: 'A coordinate or a /C/ link' },
]

/** SELECT's foot before HIDE: what comes next, short enough for a 390 px phone (the tooltip says it in full). */
export const SELECT_NEXT = 'PICK IT AFTER HIDE'

/** The status line's words while SELECT picks the endpoint (deploy/strip.ts). */
export const SELECT_STRIP = { label: 'ENDPOINT', text: 'move the cursor, then CONFIRM' }

/**
 * The PORTAL and PORTAL NAME cards, for a deploy whose build holds a portal
 * (`on`); none otherwise. A hook: call it on every render of the bar.
 */
export function usePortalCards({ on, editTags, tooBig = false }: { on: boolean; editTags?: readonly (readonly string[])[]; tooBig?: boolean }): DeployCardSpec[] {
  const pending = useShards((s) => s.pending)
  const key = portalDraftKey(pending as never)
  useEffect(() => { if (on) seedPortalDraft(key, editTags) }, [on, key, editTags])
  const to = usePortalDraft((s) => s.to)
  const source = usePortalDraft((s) => s.source)
  const selecting = usePortalDraft((s) => s.selecting)
  const returnTo = usePortalDraft((s) => s.returnTo)
  const label = usePortalDraft((s) => s.label)
  const pasteBad = usePortalDraft((s) => s.source === 'paste' && s.pasteBad)
  const step = useCyberspace(buildStepOf)
  const cursor = useCyberspace(buildAt)
  const plane = useCyberspace(buildPlane)
  const cantor = useCalibration((s) => s.cantorMsByHeight)
  const [pasted, setPasted] = useState('')
  const [pasting, setPasting] = useState(false)
  const [picking, setPicking] = useState(false)
  // What the portal led to when PASTE opened: an emptied field leads there again.
  const pasteBase = useRef<PortalTo | null>(null)
  // A new deploy starts on the choices, with nothing typed.
  useEffect(() => { setPasting(false); setPicking(false); setPasted(''); pasteBase.current = usePortalDraft.getState().source === 'paste' ? usePortalDraft.getState().to : null }, [key])
  if (!on) return []

  // During SELECT the line follows the cursor: from where the portal is held to the centre of the cursor's cell.
  const aimed = selecting ? portalTo(positionHex(deployPoint(cursor, step, MAX_SCALE_EXP), plane)) : to
  const from = selecting ? selecting.at : cursor
  const eta = aimed ? portalEta(from, aimed.position, aimed.plane, Math.min(MAX_COMPUTE_HEIGHT, recommendedHopHeight()), cantor) : null
  const etaText = eta ? etaLabel(eta.seconds) : null
  const fromPlane = selecting ? selecting.plane : plane
  const set = usePortalDraft.getState().set
  // PASTE's field as typed: where it leads, and whether it is a coordinate at all (pasteBad).
  const typed = (text: string): void => {
    setPasted(text)
    set({ to: pastedDestination(text, pasteBase.current) })
    usePortalDraft.setState({ pasteBad: text.trim() !== '' && parseDestination(text) === null })
  }
  const choose = (id: PortalSource): void => {
    // Another choice during SELECT puts the cursor back where the portal was aimed first.
    // PICK only once a place is picked (its sheet, below): closed with none, SELECT goes on.
    if (id !== 'select' && id !== 'pick' && usePortalDraft.getState().selecting) cancelPortalSelect()
    if (id === 'select') set({ source: id, to: null })
    else if (id === 'avatar') {
      const cs = useCyberspace.getState()
      set({ source: id, to: portalTo(positionHex(cs.position, cs.headPlane)) })
    } else if (id === 'paste') {
      const had = usePortalDraft.getState().to
      // Opened again after BACK, PASTE still answers to what the portal led to before the first PASTE.
      if (usePortalDraft.getState().source !== 'paste') pasteBase.current = had
      set({ source: id })
      // The field opens on what was typed before, else on where the portal leads now.
      typed(pasted !== '' ? pasted : had?.hex ?? '')
      setPasting(true)
    } else if (id === 'pick') setPicking(true)
    // RETURN again, after trying another choice: the way back as it was lined up.
    else if (id === 'return') { const r = usePortalDraft.getState().returnTo; if (r) set({ source: id, to: r.to, label: label || r.label }) }
  }
  // RETURN, once lined up, stays for the whole deploy: it can be chosen again, and the row of choices never changes.
  const shown = returnTo ? [...SOURCES, { id: 'return' as const, label: 'RETURN', tip: 'Leads back where you came from' }] : SOURCES
  const value = aimed ? destinationValue(aimed, label) : source === 'select' ? 'SELECT' : 'NOWHERE'
  const foot = aimed ? destinationFoot(aimed, from, etaText, !!eta && !eta.oneHop, fromPlane) : source === 'select' ? SELECT_NEXT : 'A WINDOW THAT LEADS NOWHERE'
  const line = source === 'select' && !selecting && !to ? 'HIDE, then move the cursor to the endpoint and CONFIRM' : destinationLine(aimed, label, from, etaText, !!eta && !eta.oneHop, fromPlane)
  const named = !!to || source === 'select'

  const portalCard: DeployCardSpec = {
    id: 'portal', label: 'PORTAL', icon: Navigation, art: 'portal', warn: tooBig || pasteBad ? 'red' : null,
    body: (
      <>
        <CardValue small tip={aimed ? aimed.hex : undefined}>{value}</CardValue>
        <CardFoot title={line}><span className="dcard__oneline">{foot}</span></CardFoot>
        {pasting && !selecting ? (
          <CardControls>
            <div className="dcard__fieldframe chamfered">
              <input
                className="dcard__field dcard__field--line"
                aria-label="Destination coordinate"
                placeholder="Coordinate or /C/ link"
                spellCheck={false}
                autoFocus
                value={pasted}
                aria-invalid={pasteBad}
                onChange={(e) => typed(e.target.value)}
              />
            </div>
            <button type="button" className="dcard__btn dcard__choice dcard__back chamfered is-small" aria-label="Back to the choices" title="Back to the choices" onClick={() => setPasting(false)} {...noCallout}><ArrowLeft size={12} strokeWidth={2.25} aria-hidden /> BACK</button>
          </CardControls>
        ) : (
          <CardControls label="Where the portal leads">
            {/* PICK and PASTE open again when tapped while lit: the sheet, the field. */}
            {shown.map((c) => <Choice key={c.id} small toggle={c.id === 'pick' || c.id === 'paste'} on={source === c.id || (c.id === 'pick' && source === 'none')} title={c.tip} onPick={() => choose(c.id)}>{c.label}</Choice>)}
          </CardControls>
        )}
        {picking && <PortalPickSheet current={to} onClose={() => setPicking(false)} onPick={(p) => {
          if (usePortalDraft.getState().selecting) cancelPortalSelect()
          if (p === null) set({ source: 'none', to: null })
          else set({ source: 'pick', to: p.to, label: usePortalDraft.getState().label || cleanLabel(p.name.replace(/^PORTAL · /, '')) })
          setPicking(false)
        }} />}
      </>
    ),
  }
  const nameCard: DeployCardSpec = {
    id: 'portalname', label: 'PORTAL NAME', icon: Tag, art: 'portalname', dim: !named,
    body: (
      <>
        <CardValue small>{cleanLabel(label) || 'NO NAME'}</CardValue>
        <CardFoot>{named ? 'WHAT ENTER CALLS IT' : 'NEEDS A DESTINATION'}</CardFoot>
        <CardControls>
          <div className="dcard__fieldframe chamfered">
            <input
              className="dcard__field dcard__field--line"
              aria-label="Portal name"
              placeholder="Name"
              disabled={!named}
              value={label}
              onChange={(e) => set({ label: cutLabel(e.target.value) })}
            />
          </div>
        </CardControls>
      </>
    ),
  }
  return [portalCard, nameCard]
}

/**
 * PICK's sheet, over the screen as OTHER on MODEL is (LookPicker): NONE first,
 * then your starred places, then your own portals. `onPick(null)` is NONE.
 */
export function PortalPickSheet({ current, onPick, onClose }: { current: PortalTo | null; onPick: (p: PortalPick | null) => void; onClose: () => void }): JSX.Element {
  const starred = useStarred((s) => s.places)
  const mineRows = useShards((s) => s.mine)
  const picks = useMemo(() => portalPicks(starred, mineRows.filter((m) => m.type === 'shard' && readPortalTag(m.inner?.tags)).map((m) => ({ eventId: m.eventId, at: positionOf(m), plane: m.plane, leadsTo: readPortalTag(m.inner?.tags), name: m.shard?.name ?? 'portal' }))), [starred, mineRows])
  const source = usePortalDraft((s) => s.source)
  useEscape('modal', true, onClose)
  const overlay = useRef<HTMLDivElement>(null)
  useVisualViewport(overlay)
  // To the body: the bar it opens from clips what is inside it.
  return createPortal((
    <div ref={overlay} className="modal modal--fill" role="dialog" aria-modal="true" aria-label="Where the portal leads" onPointerDown={onClose}>
      <div className="modal__card login stash-modal stash-modal--fill" onPointerDown={(e) => e.stopPropagation()}>
        <header className="panel__head secrets__head">
          <h2 className="modal__title">Leads to</h2>
          <ModalClose onClose={onClose} />
        </header>
        <div className="objpick__body">
          <ul className="objpick__list">
            <li>
              <button className={`objpick__row${source === 'none' ? ' is-on' : ''}`} aria-pressed={source === 'none'} onClick={() => onPick(null)} title="A window with the shimmer, never entered">
                <span className="objpick__name">NONE</span>
                <span className="objpick__meta">LEADS NOWHERE</span>
              </button>
            </li>
            {picks.map((p) => (
              <li key={p.to.hex}>
                <button className={`objpick__row${current?.hex === p.to.hex ? ' is-on' : ''}`} aria-pressed={current?.hex === p.to.hex} onClick={() => onPick(p)} title={p.to.hex}>
                  <span className="objpick__name">{p.name}</span>
                  <span className="objpick__meta">{p.to.plane === 1 ? 'I-SPACE' : 'D-SPACE'}</span>
                </button>
              </li>
            ))}
          </ul>
          {picks.length === 0 && <p className="login__note">No starred places yet. Star a place, or place a portal, and it shows here.</p>}
        </div>
      </div>
    </div>
  ), document.body)
}
