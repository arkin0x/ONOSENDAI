/**
 * PortalPlaceRow.tsx - the deploy bar's PORTAL row: where a portal being
 * placed leads (store/portalDraft.ts; DECK-0003 §3.6).
 *
 * Shown only for a shard whose build holds a portal surface (the workshop's
 * PORTAL switch, on it or on a part it places). One row of choices, as
 * CONSTRAIN's: SELECT first and by default (HIDE holds the portal, the
 * cursor picks the endpoint with a shimmering arrow to it, CONFIRM hides it),
 * AVATAR (your avatar), PICK (a starred place, or one of your portals),
 * PASTE (a coordinate or a /C/ link), NONE, and RETURN when arriving through
 * a portal lined it up. Under it NAME, what ENTER calls the
 * destination, and one line saying where it leads, how far, and the hop's
 * time from the build cursor.
 *
 * A portal is one way: a way back is a second portal at the far end, which
 * RETURN offers on arrival (owner, 2026-11-30).
 */

import { useEffect, useMemo, useState } from 'react'
import { formatDistance } from 'sno-core/scale'
import { DeployRow } from './DeployBar'
import { noCallout } from '../hooks/useRepeatable'
import { positionHex } from '../lib/events'
import { cleanLabel, cutLabel, etaLabel, gibsonsBetween, parseDestination, portalEta, portalTo, readPortalTag, type PortalTo } from '../lib/portal'
import { parseViewAt } from '../lib/viewAt'
import { placeName } from '../lib/starred'
import { useCalibration, recommendedHopHeight } from '../lib/calibration'
import { usePortalDraft, portalDraftKey, seedPortalDraft, type PortalSource } from '../store/portalDraft'
import { MAX_COMPUTE_HEIGHT, useCyberspace } from '../store/useCyberspace'
import { buildPlane, buildStepOf } from '../lib/buildCursor'
import { deployPoint, MAX_SCALE_EXP } from '../lib/space'
import { cancelPortalSelect } from '../store/usePortals'
import { useShards, positionOf } from '../store/useShards'
import { useStarred } from '../store/useStarred'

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

/** The destination line: where, how far and how long from `from`, or that it leads nowhere. */
export function destinationLine(to: PortalTo | null, label: string, from: { x: bigint; y: bigint; z: bigint }, eta: string | null, route: boolean, fromPlane: 0 | 1 = to?.plane ?? 0): string {
  if (!to) return 'Leads nowhere'
  const name = cleanLabel(label) || `${to.hex.slice(0, 8)}…${to.hex.slice(-4)}`
  const far = formatDistance(gibsonsBetween(from, to.position))
  // The other plane is named only when it is not the one the portal is in.
  const plane = to.plane === fromPlane ? '' : to.plane === 1 ? ' · I-SPACE' : ' · D-SPACE'
  return `→ ${name} · ${far}${plane}${route ? ' · ROUTE' : eta ? ` · ${eta}` : ''}`
}

const SOURCES: Array<{ id: PortalSource; label: string; tip: string }> = [
  { id: 'select', label: 'SELECT', tip: 'HIDE, then move the cursor to the endpoint and CONFIRM' },
  { id: 'avatar', label: 'AVATAR', tip: 'Leads to where your avatar is' },
  { id: 'pick', label: 'PICK', tip: 'A starred place or one of your portals' },
  { id: 'paste', label: 'PASTE', tip: 'A coordinate or a /C/ link' },
  { id: 'none', label: 'NONE', tip: 'A window that leads nowhere' },
]

/** SELECT's line before HIDE: what comes next, in a few words. */
export const SELECT_NEXT = 'Endpoint: cursor, after HIDE'

export function PortalPlaceRow({ editTags }: { editTags?: readonly (readonly string[])[] }): JSX.Element {
  const pending = useShards((s) => s.pending)
  const key = portalDraftKey(pending as never)
  useEffect(() => { seedPortalDraft(key, editTags) }, [key, editTags])
  const to = usePortalDraft((s) => s.to)
  const source = usePortalDraft((s) => s.source)
  const selecting = usePortalDraft((s) => s.selecting)
  const returnTo = usePortalDraft((s) => s.returnTo)
  const step = useCyberspace(buildStepOf)
  const label = usePortalDraft((s) => s.label)
  const starred = useStarred((s) => s.places)
  const mineRows = useShards((s) => s.mine)
  const cursor = useCyberspace((s) => s.cursor)
  const plane = useCyberspace(buildPlane)
  const cantor = useCalibration((s) => s.cantorMsByHeight)
  const [pasted, setPasted] = useState('')
  const picks = useMemo(() => portalPicks(starred, mineRows.filter((m) => m.type === 'shard' && readPortalTag(m.inner?.tags)).map((m) => ({ eventId: m.eventId, at: positionOf(m), plane: m.plane, leadsTo: readPortalTag(m.inner?.tags), name: m.shard?.name ?? 'portal' }))), [starred, mineRows])
  // During SELECT the line follows the cursor: from where the portal is held to the centre of the cursor's cell.
  const aimed = selecting ? portalTo(positionHex(deployPoint(cursor, step, MAX_SCALE_EXP), plane)) : to
  const from = selecting ? selecting.at : cursor
  const eta = aimed ? portalEta(from, aimed.position, aimed.plane, Math.min(MAX_COMPUTE_HEIGHT, recommendedHopHeight()), cantor) : null
  const set = usePortalDraft.getState().set
  const choose = (id: PortalSource): void => {
    // Another choice during SELECT puts the cursor back where the portal was aimed first.
    if (id !== 'select' && usePortalDraft.getState().selecting) cancelPortalSelect()
    if (id === 'none') set({ source: id, to: null })
    else if (id === 'select') set({ source: id, to: null })
    // RETURN again, after trying another choice: the way back as it was lined up.
    else if (id === 'return') { const r = usePortalDraft.getState().returnTo; if (r) set({ source: id, to: r.to, label: label || r.label }) }
    else if (id === 'avatar') {
      const cs = useCyberspace.getState()
      set({ source: id, to: portalTo(positionHex(cs.position, cs.headPlane)) })
    } else if (id === 'paste') set({ source: id, to: pastedDestination(pasted, usePortalDraft.getState().to) })
    // PICK keeps what is chosen until a place is tapped.
    else set({ source: id })
  }
  // RETURN, once lined up, stays for the whole deploy: it can be chosen again, and the row never changes width.
  const shown = returnTo ? [...SOURCES, { id: 'return' as const, label: 'RETURN', tip: 'Leads back where you came from' }] : SOURCES
  const hint = source === 'select' && !selecting && !to ? SELECT_NEXT : destinationLine(aimed, label, from, eta ? etaLabel(eta.seconds) : null, !!eta && !eta.oneHop, selecting ? selecting.plane : plane)
  return (
    <>
      <DeployRow kind="portal" label="PORTAL" hint={hint} hintTitle={hint}>
        <span className="deploybar__choices" role="group" aria-label="Where the portal leads">
          {shown.map((c) => (
            <button key={c.id} className={`deploybar__toggle ${source === c.id ? 'is-on' : ''}`} aria-pressed={source === c.id} title={c.tip} onClick={() => choose(c.id)} {...noCallout}>{c.label}</button>
          ))}
        </span>
      </DeployRow>
      {/* Two rows that are always there (no jump as the choice changes): what
          the choice needs (PICK's places, PASTE's field, nothing for the rest),
          then NAME, off until there is somewhere to lead. */}
      <div className="deploybar__row deploybar__portaldetail" role="group" aria-label="Destination">
        {source === 'pick' && (picks.length === 0
          ? <span className="deploybar__radius">No starred places yet</span>
          : picks.slice(0, 8).map((p) => (
            <button key={p.to.hex} className={`deploybar__toggle ${to?.hex === p.to.hex ? 'is-on' : ''}`} aria-pressed={to?.hex === p.to.hex} onClick={() => set({ to: p.to, label: label || cleanLabel(p.name.replace(/^PORTAL · /, '')) })} {...noCallout}>{p.name}</button>
          )))}
        {source === 'paste' && (
          <input
            className="deploybar__portalfield"
            aria-label="Destination coordinate"
            placeholder="Coordinate or /C/ link"
            spellCheck={false}
            value={pasted || (to ? to.hex : '')}
            onChange={(e) => { setPasted(e.target.value); set({ to: pastedDestination(e.target.value, usePortalDraft.getState().to) }) }}
          />
        )}
      </div>
      <div className="deploybar__row deploybar__portalname">
        <span className="deploybar__label">NAME</span>
        <input
          className="deploybar__portalfield"
          aria-label="Portal name"
          placeholder="Name"
          disabled={!to && source !== 'select'}
          value={label}
          onChange={(e) => set({ label: cutLabel(e.target.value) })}
        />
      </div>
    </>
  )
}
