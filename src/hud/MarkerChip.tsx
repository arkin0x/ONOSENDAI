/**
 * MarkerChip.tsx - the Region Marker on screen (DECK-0010 §8.19; the owner's rulings of 2026-12-28, rules 8 and 9):
 * the chip, its sheet, and the card a Marker is placed or edited with. Nothing at all while the Marker is off
 * (lib/marker/markerFlag.ts), and nothing during the tutorial.
 *
 * THE CHIP. While you stand in a named h12, in its own line at the top left, above the status row: lucide Signpost and
 * the name in the HUD's capitals, cut with "..." when long. The line is kept whether or not a name is shown, so nothing
 * under it moves as you walk in and out of named rooms. It shows once the room's bags are read, however you came (a
 * walk, a hop, a jump), and glows once each time you cross into a named room. A tap, or Y with nothing else on offer
 * (hud/blueprintUnlockKey.ts), opens the sheet.
 *
 * THE SHEET, under the chip: the name large, the description, its owner's face and name (a tap for the profile),
 * Marked and its date, Edited and its date when it was changed. Yours: EDIT (the card, in place) and PICK UP. Then a
 * row for every other Marker standing here: its name, its owner, a switch for this visit, and a mute mark with MUTE
 * (this Marker here, private) and BLOCK (its owner); those muted here stay listed, dimmed, with UNMUTE. The shared
 * close mark and Esc shut it. No instruction text.
 *
 * THE CARD. PLACE with a Region Marker in hand opens it over the hotbar, as the gravity well's card is (the same place on
 * a phone, upright or on its side): the name (required, up to 32 characters, one line) and a description (up to 280,
 * line breaks kept), then PLACE. Edited from the sheet, the same fields and SAVE; one change a minute, SAVE showing the
 * seconds left. Only a fresh press works it (hooks/usePressGuard.ts).
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDownToLine, Ban, Check, EyeOff, PencilLine, Signpost, Undo2 } from 'lucide-react'
import { ModalClose } from './ui/ModalClose'
import { Switch } from './ui/Switch'
import { ProfilePic, ProfileTap } from './ProfileBadge'
import { lendMarkerOpener } from './blueprintUnlockKey'
import { useEscape } from '../hooks/useEscape'
import { useFreshPress } from '../hooks/usePressGuard'
import { useProfile } from '../hooks/useProfile'
import { shortNpub } from '../lib/nameLabel'
import { useCyberspace } from '../store/useCyberspace'
import { useMutes } from '../store/useMutes'
import { useTutorial } from '../store/useTutorial'
import { useTerrain } from '../store/useTerrain'
import { markersHeld } from '../lib/terrain/terrainDb'
import { markerOn } from '../lib/marker/markerFlag'
import { DESCRIPTION_MAX, TITLE_MAX, codePoints, cutTitle, descriptionProblem, titleProblem } from '../lib/marker/markerEntry'
import {
  cancelMarkerPlacing, editMarker, editWaitMs, markerMuted, muteMarker, openMarkerByKey, ownMarkerHere, pickUpMarker, placeMarker,
  placingDraft, showMarkerSheet, startMarkers, toggleMarker, useMarkers, type RoomMarker,
} from '../store/useMarkers'
import { startMarkerSync } from '../store/markerSync'

lendMarkerOpener(openMarkerByKey)

/** Keep the Markers of the room you stand in read, and yours synced, while the app is open (nothing while it is off). */
export function useMarkersLoop(): void {
  useEffect(() => { if (markerOn()) { startMarkers(); startMarkerSync() } }, [])
}

/** How many characters of a name the chip shows before "...". */
const CHIP_CHARS = 24

/** A date as the sheet says it: 2026-12-28. */
const dayOf = (s: number): string => new Date(s * 1000).toISOString().slice(0, 10)

/** Seconds left, every half second, while `msAt` says there are. */
function useWait(msAt: () => number): number {
  const [left, setLeft] = useState(msAt)
  useEffect(() => {
    setLeft(msAt())
    const t = setInterval(() => setLeft(msAt()), 500)
    return () => clearInterval(t)
  }, [msAt])
  return left
}

/** The name and description fields, and the one button under them: PLACE or SAVE. */
function MarkerFields({ from, act, wait = 0, onDone }: { from: { title: string; description: string }; act: 'PLACE' | 'SAVE'; wait?: number; onDone: (title: string, description: string) => string | null }): JSX.Element {
  const [title, setTitle] = useState(from.title)
  const [description, setDescription] = useState(from.description)
  const [refusal, setRefusal] = useState<string | null>(null)
  const titleBad = titleProblem(title) !== null
  const descBad = descriptionProblem(description.replace(/\r\n?/g, '\n')) !== null
  const same = act === 'SAVE' && title === from.title && description === from.description
  const secs = Math.ceil(wait / 1000)
  const go = (): void => {
    const why = onDone(title, description)
    setRefusal(why)
  }
  return (
    <div className="markerform">
      <label className="markerform__field">
        <span className="markerform__label">NAME</span>
        <span className="markerform__count" aria-hidden>{`${codePoints(title)}/${TITLE_MAX}`}</span>
        <input
          className="markerform__title chamfered"
          value={title}
          maxLength={TITLE_MAX * 2}
          enterKeyHint="next"
          autoComplete="off"
          spellCheck={false}
          aria-invalid={title !== '' && titleBad}
          onChange={(e) => { setTitle(e.target.value.replace(/[\r\n]/g, '')); setRefusal(null) }}
        />
      </label>
      <label className="markerform__field">
        <span className="markerform__label">DESCRIPTION</span>
        <span className="markerform__count" aria-hidden>{`${codePoints(description)}/${DESCRIPTION_MAX}`}</span>
        <textarea
          className="markerform__desc chamfered"
          value={description}
          rows={3}
          maxLength={DESCRIPTION_MAX * 2}
          aria-invalid={descBad}
          onChange={(e) => { setDescription(e.target.value); setRefusal(null) }}
        />
      </label>
      <button type="button" className="markerform__go chamfered" disabled={titleBad || descBad || same || wait > 0} onClick={go}>
        {wait > 0 ? <span className="markerform__wait">{`0:${String(secs).padStart(2, '0')}`}</span> : <><Check size={13} strokeWidth={2.25} aria-hidden />{act}</>}
      </button>
      {refusal && <span className="markerform__refusal" role="status">{refusal}</span>}
    </div>
  )
}

/** The card PLACE opens with a Region Marker in hand (TerrainView.tsx mounts it, beside the gravity well's). */
export function MarkerPlaceCard(): JSX.Element | null {
  const placing = useMarkers((s) => s.placing)
  const held = useTerrain((s) => markersHeld(s.inventory))
  const open = placing !== null
  useEscape('chip', open, cancelMarkerPlacing)
  useFreshPress('.markerplace', open)
  const draft = useMemo(() => (open ? placingDraft() : { title: '', description: '' }), [open, placing?.at.x, placing?.at.y, placing?.at.z])
  if (!placing || !markerOn()) return null
  return (
    <div className="markerplace wellplace hudplate hudpanel chamfered" role="dialog" aria-label="Place a Region Marker">
      <div className="wellplace__top">
        <span className="wellplace__title"><Signpost size={14} strokeWidth={2.25} aria-hidden />REGION MARKER</span>
        <ModalClose onClose={cancelMarkerPlacing} title="Close (Esc)" />
      </div>
      <MarkerFields key={`${placing.at.x}:${placing.at.y}:${placing.at.z}`} from={draft} act="PLACE" onDone={(t, d) => placeMarker(t, d, held)} />
    </div>
  )
}

/** One other Marker standing here, in the sheet. */
function OtherRow({ m, lookupId }: { m: RoomMarker; lookupId: string }): JSX.Element {
  const profile = useProfile(m.owner)
  const name = profile?.name || shortNpub(m.owner)
  const off = useMarkers((s) => s.off.has(m.owner))
  const muted = useMutes((s) => markerMuted(m.owner, lookupId, s.muted))
  const busy = useMutes((s) => s.busy)
  const [asking, setAsking] = useState(false)
  const [refusal, setRefusal] = useState<string | null>(null)
  const act = async (f: () => Promise<string | null>): Promise<void> => {
    setRefusal(null)
    const why = await f()
    if (why) setRefusal(why)
    else setAsking(false)
  }
  const result = (r: { ok: boolean; reason?: string }): string | null => (r.ok ? null : r.reason ?? null)
  return (
    <li className={`presence__row auroralist__row markerlist__row${muted ? ' is-muted' : ''}${off ? ' is-off' : ''}`}>
      <ProfileTap pubkey={m.owner} title={name}><ProfilePic pubkey={m.owner} size={20} /></ProfileTap>
      <span className="presence__name auroralist__name markerlist__name">
        <span className="markerlist__title">{m.title.toUpperCase()}</span>
        <span className="markerlist__by">{name}</span>
      </span>
      {muted ? (
        <span className="auroralist__acts">
          <button
            type="button"
            className="auroralist__act auroralist__act--word chamfered"
            disabled={busy}
            onClick={() => void act(async () => result(useMutes.getState().muted.pubkeys.has(m.owner) ? await useMutes.getState().unblock(m.owner) : await useMutes.getState().unmuteMarker(m.owner, lookupId)))}
            title="Remove it from your mute list"
          ><Undo2 size={13} strokeWidth={2.25} aria-hidden />UNMUTE</button>
        </span>
      ) : (
        <span className="auroralist__acts">
          <Switch className="auroralist__switch" checked={!off} onCheckedChange={() => toggleMarker(m.owner)} aria-label={off ? `Show ${name}'s Region Marker` : `Hide ${name}'s Region Marker for now`} />
          <button type="button" className={`auroralist__act chamfered${asking ? ' is-on' : ''}`} onClick={() => setAsking(!asking)} aria-expanded={asking} aria-label={`Mute ${name}'s Region Marker`} title="Mute"><EyeOff size={14} strokeWidth={2.25} aria-hidden /></button>
        </span>
      )}
      {asking && !muted && (
        <span className="auroralist__ask">
          <button type="button" className="auroralist__choice chamfered" disabled={busy} onClick={() => void act(() => muteMarker(m.owner))} title="This Region Marker, on your mute list (private)">
            <EyeOff size={13} strokeWidth={2.25} aria-hidden />{busy ? 'SIGNING…' : 'MUTE'}
          </button>
          <button type="button" className="auroralist__choice auroralist__choice--danger chamfered" disabled={busy} onClick={() => void act(async () => result(await useMutes.getState().block(m.owner)))} title="Everything by them, on your mute list (private)">
            <Ban size={13} strokeWidth={2.25} aria-hidden />{busy ? 'SIGNING…' : 'BLOCK'}
          </button>
        </span>
      )}
      {refusal && <span className="auroralist__refusal" role="status">{refusal}</span>}
    </li>
  )
}

/** A Marker of this room you muted, its owner only and UNMUTE (left out of the read before it counts). */
function MutedRow({ owner, lookupId }: { owner: string; lookupId: string }): JSX.Element {
  const profile = useProfile(owner)
  const name = profile?.name || shortNpub(owner)
  const busy = useMutes((s) => s.busy)
  const [refusal, setRefusal] = useState<string | null>(null)
  const unmute = async (): Promise<void> => {
    setRefusal(null)
    const r = await useMutes.getState().unmuteMarker(owner, lookupId)
    if (!r.ok) setRefusal(r.reason)
  }
  return (
    <li className="presence__row auroralist__row markerlist__row is-muted">
      <ProfileTap pubkey={owner} title={name}><ProfilePic pubkey={owner} size={20} /></ProfileTap>
      <span className="presence__name auroralist__name">{name}</span>
      <span className="auroralist__acts">
        <button type="button" className="auroralist__act auroralist__act--word chamfered" disabled={busy} onClick={() => void unmute()} title="Remove it from your mute list">
          <Undo2 size={13} strokeWidth={2.25} aria-hidden />{busy ? 'SIGNING…' : 'UNMUTE'}
        </button>
      </span>
      {refusal && <span className="auroralist__refusal" role="status">{refusal}</span>}
    </li>
  )
}

/** The Marker you see, as the sheet's head shows it. */
function SeenHead({ m }: { m: RoomMarker }): JSX.Element {
  const profile = useProfile(m.owner)
  const name = profile?.name || shortNpub(m.owner)
  const edited = m.createdAt > m.placed
  return (
    <div className="markersheet__head">
      <h2 className="markersheet__title">{m.title.toUpperCase()}</h2>
      {m.description && <p className="markersheet__desc">{m.description}</p>}
      <div className="markersheet__by">
        <ProfileTap pubkey={m.owner} title={name}><ProfilePic pubkey={m.owner} size={22} /></ProfileTap>
        <span className="markersheet__name">{name}</span>
      </div>
      <dl className="markersheet__dates">
        <div><dt>Marked</dt><dd>{dayOf(m.placed)}</dd></div>
        {edited && <div><dt>Edited</dt><dd>{dayOf(m.createdAt)}</dd></div>}
      </dl>
    </div>
  )
}

/** The Marker's line above the status row: its chip while you stand in a named room, and the sheet under it. */
export function MarkerLine(): JSX.Element | null {
  const tutorial = useTutorial((s) => s.active)
  const seen = useMarkers((s) => s.seen)
  const room = useMarkers((s) => s.room)
  const standing = useMarkers((s) => s.standing)
  const open = useMarkers((s) => s.sheet)
  const crossed = useMarkers((s) => s.crossed)
  useMarkers((s) => s.version)
  const me = useCyberspace((s) => s.identity.pubkey)
  const muted = useMutes((s) => s.muted)
  const [editing, setEditing] = useState(false)
  const waitFn = useMemo(() => () => editWaitMs(), [])
  const wait = useWait(waitFn)
  // One glow each time you cross into a named room (store/useMarkers.ts crossed), never on a re-read.
  const [glow, setGlow] = useState(false)
  const first = useRef(crossed)
  useEffect(() => {
    if (crossed === first.current) return
    setGlow(true)
    const t = setTimeout(() => setGlow(false), 2400)
    return () => clearTimeout(t)
  }, [crossed])
  const shown = !tutorial && !!seen && !!room
  useEscape('chip', open && shown, () => { if (editing) setEditing(false); else showMarkerSheet(false) })
  useEffect(() => { if (!shown && open) showMarkerSheet(false) }, [shown, open])
  useEffect(() => { if (!open) setEditing(false) }, [open])
  if (!markerOn() || tutorial) return null
  const lookupId = room?.lookupId ?? ''
  const own = ownMarkerHere()
  const others = standing.filter((m) => m.owner !== seen?.owner && m.owner !== me).sort((a, b) => a.placed - b.placed || (a.owner < b.owner ? -1 : 1))
  const mutedHere = [...(muted.markers ?? [])].flatMap((k) => {
    const [owner, lookup] = k.split(':')
    return lookup === lookupId && !muted.pubkeys.has(owner) && !standing.some((m) => m.owner === owner) ? [owner] : []
  })
  return (
    <div className={`markerline${open ? ' is-open' : ''}`}>
      {shown && seen && (
        <>
          <button
            type="button"
            className={`statchip statchip--marker chamfered${open ? ' is-open' : ''}${glow ? ' is-crossed' : ''}`}
            onClick={() => showMarkerSheet(!open)}
            aria-expanded={open}
            aria-label={`${seen.title}. Show the Region Marker.`}
            title={seen.title}
          >
            <Signpost size={14} strokeWidth={2.25} aria-hidden />
            <span className="statchip__marker">{cutTitle(seen.title.toUpperCase(), CHIP_CHARS)}</span>
          </button>
          {open && (
            <div className="hyperbar presence is-open hudplate hudpanel chamfered auroralist markersheet" role="dialog" aria-label="Region Marker">
              <div className="presence__droptop">
                <span className="hyperbar__label">{editing ? 'EDIT' : 'REGION MARKER'}</span>
                <span className="presence__dropacts"><ModalClose onClose={() => (editing ? setEditing(false) : showMarkerSheet(false))} title="Close (Esc)" /></span>
              </div>
              {editing && own ? (
                <MarkerFields from={{ title: own.fields.title, description: own.fields.description }} act="SAVE" wait={wait} onDone={(t, d) => { const why = editMarker(t, d); if (!why) setEditing(false); return why }} />
              ) : (
                <>
                  <SeenHead m={seen} />
                  {seen.owner === me && own && (
                    <div className="markersheet__acts">
                      <button type="button" className="auroralist__choice chamfered" onClick={() => setEditing(true)}><PencilLine size={13} strokeWidth={2.25} aria-hidden />EDIT</button>
                      <button type="button" className="auroralist__choice chamfered" onClick={() => void pickUpMarker()}><ArrowDownToLine size={13} strokeWidth={2.25} aria-hidden />PICK UP</button>
                    </div>
                  )}
                  {(others.length > 0 || mutedHere.length > 0) && (
                    <ul className="presence__list auroralist__list markerlist">
                      {others.map((m) => <OtherRow key={m.owner} m={m} lookupId={lookupId} />)}
                      {mutedHere.map((o) => <MutedRow key={`muted:${o}`} owner={o} lookupId={lookupId} />)}
                    </ul>
                  )}
                </>
              )}
            </div>
          )}
        </>
      )}
    </div>
  )
}
