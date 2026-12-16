/**
 * SpeakeasyChip.tsx - the red door: you are inside a registered speakeasy
 * (owner, 2026-12-12: "a red door icon chip to appear in the top left of the
 * hud. Clicking on it reveals the speakeasy overlay and it displays the
 * speakeasies you are currently inside").
 *
 * The chip stands first after CHAIN in the status row, only while the relay
 * places your published chain inside at least one speakeasy (or one is
 * active). One width always, whatever it says: a closed red door and the
 * name of the innermost speakeasy holding you, dim, +N for the others;
 * inside one, an open red door and its name, bright, on a red line. A long
 * name ends in an ellipsis. So entering, switching and leaving move nothing
 * beside it; only the door coming and going (crossing a region's edge) does.
 *
 * Tapped, it opens downward in place as who is here does (hud/statusPanels.ts,
 * one panel at a time): one row per speakeasy holding you, longest region
 * first, each its name or its /C/ region and how big the region is. A row
 * makes that speakeasy the active one, in place of any other (one at a time);
 * the active row is marked. EXIT, under them while one is active, returns to
 * normal cyberspace. The chip is the only way in (decision 4, ruled 12-12: it
 * replaced the Position panel's speakeasy line and its ADD RELAY).
 *
 * The state is store/speakeasyMode.ts; SpeakeasyWatch feeds it for the whole
 * app: where the relay places your published chain while LIVE (hooks/
 * useRelayPlacement.ts: the relay admits by that point, which is your head
 * unless it stopped the chain short of it; only a coordinate already on the
 * relays is ever sent) and what discovery says holds it, cached by cell
 * (hooks/useSpeakeasies.ts), never per frame. Leaving the region while one is
 * active quietly returns you to normal cyberspace (decision 1): the chip
 * changes, nothing else says so.
 *
 * Its width is counted in the row's fullest case while it is drawn
 * (InstrumentStack.tsx fitStatusRow), so it never wraps the row: entering a
 * speakeasy fits the row once, and nothing coming and going after the door
 * moves anything under the row.
 */

import { useEffect, useId } from 'react'
import { Check, DoorClosed, DoorOpen, LogOut } from 'lucide-react'
import { useSpeakeasies } from '../hooks/useSpeakeasies'
import { useRelayPlacement } from '../hooks/useRelayPlacement'
import { speakeasyLabel, speakeasySize, type Speakeasy, type SpeakeasyLookup } from '../lib/speakeasy'
import { enterSpeakeasy, exitSpeakeasy, setSpeakeasyHere, useSpeakeasyMode, type ActiveSpeakeasy } from '../store/speakeasyMode'
import { setStatusPanel, useDropUnderChip, useStatusPanelOpen } from './statusPanels'
import { useEscape } from '../hooks/useEscape'
import { ModalClose } from './ui/ModalClose'

/**
 * Keeps store/speakeasyMode.ts told where the relay places your published
 * chain and which speakeasies hold that place. Draws nothing; mounted once,
 * for the whole app. While the place cannot be said yet (the 5.13 list
 * loading) nothing is told, so nothing shows or ends on a guess.
 */
export function SpeakeasyWatch({ lookup }: { lookup?: SpeakeasyLookup }): null {
  const placement = useRelayPlacement()
  const known = placement !== undefined
  const place = placement?.coordHex ?? null
  // Open, a place that stays put is asked about again when its answer expires.
  const open = useStatusPanelOpen('speakeasy')
  const here = useSpeakeasies(known ? place : null, open, lookup)
  useEffect(() => { if (known) setSpeakeasyHere(place, here) }, [known, place, here])
  return null
}

/** The region as a /C/ link shows it, shortened. */
function shortRegion(region: string): string {
  return `C/${region.length > 12 ? `${region.slice(0, 6)}…${region.slice(-4)}` : region}`
}

/** The rows: every speakeasy holding you, and the active one even while a late answer leaves it out. */
export function speakeasyRows(here: readonly Speakeasy[], active: ActiveSpeakeasy | null): Speakeasy[] {
  if (!active || here.some((s) => s.url === active.relay)) return [...here]
  return [...here, { region: active.region, name: active.name, url: active.relay, created_at: 0 }].sort((a, b) => b.region.length - a.region.length)
}

function Row({ s, on }: { s: Speakeasy; on: boolean }): JSX.Element {
  const label = speakeasyLabel(s)
  const meta = s.name ? `${shortRegion(s.region)} · ${speakeasySize(s)}` : speakeasySize(s)
  return (
    <div className={`presence__row speakeasylist__row${on ? ' is-active' : ''}`}>
      <button
        type="button"
        role="radio"
        className="speakeasylist__pick"
        onClick={() => { enterSpeakeasy(s) }}
        aria-checked={on}
        title={on ? `Inside ${label}` : `Enter ${label}`}
      >
        <span className="speakeasylist__mark" aria-hidden>{on ? <DoorOpen size={13} strokeWidth={2.25} /> : <DoorClosed size={13} strokeWidth={2.25} />}</span>
        <span className="presence__who">
          <span className="presence__name">{s.name ? label : shortRegion(s.region)}</span>
          <span className="presence__meta">{meta}</span>
        </span>
        {on && <Check className="speakeasylist__on" size={13} strokeWidth={2.5} aria-hidden />}
      </button>
    </div>
  )
}

/** The red door, and the speakeasies holding you when it is opened. */
export function SpeakeasyChip(): JSX.Element | null {
  const here = useSpeakeasyMode((s) => s.here)
  const active = useSpeakeasyMode((s) => s.active)
  const open = useStatusPanelOpen('speakeasy')
  const shown = here.length > 0 || !!active
  const close = (): void => setStatusPanel('speakeasy', false)
  // The open list is a chip on the Escape stack, as who is here's is.
  useEscape('chip', open && shown, close)
  // Out of every speakeasy: the list goes with the chip.
  useEffect(() => { if (!shown && open) setStatusPanel('speakeasy', false) }, [shown, open])
  // Unmounted (the chips folded away, the row redrawn), the list is closed.
  useEffect(() => () => setStatusPanel('speakeasy', false), [])
  // The open list right under this chip, wherever it sits in the row (statusPanels.ts placeDropUnderChip).
  const dropRef = useDropUnderChip()
  const listId = useId()
  if (!shown) return null
  const rows = speakeasyRows(here, active)
  const name = active ? active.label : speakeasyLabel(rows[0])
  const more = active ? 0 : rows.length - 1
  const label = active
    ? `Inside the speakeasy ${name}. Show the speakeasies here.`
    : rows.length === 1 ? `You are in the speakeasy ${name}. Show it.` : `You are in ${rows.length} speakeasies. Show them.`
  return (
    <div className={`statchip-wrap${open ? ' is-open' : ''}`}>
      <button
        type="button"
        className={`statchip statchip--speakeasy chamfered${active ? ' is-active' : ''}${open ? ' is-open' : ''}`}
        onClick={() => setStatusPanel('speakeasy', !open)}
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={label}
        title={active ? `Speakeasy: ${name}` : rows.map(speakeasyLabel).join(', ')}
      >
        {active ? <DoorOpen size={13} strokeWidth={2.25} aria-hidden /> : <DoorClosed size={13} strokeWidth={2.25} aria-hidden />}
        <span className="statchip__words statchip__speakeasy">{name}</span>
        {more > 0 && <span className="statchip__plus">+{more}</span>}
      </button>
      {open && (
        <div ref={dropRef} id={listId} className="hyperbar presence is-open hudplate hudpanel chamfered speakeasylist">
          <div className="presence__droptop">
            <span className="hyperbar__label">{rows.length === 1 ? 'SPEAKEASY' : `${rows.length} SPEAKEASIES`}</span>
            <span className="presence__dropacts"><ModalClose onClose={close} title="Close (Esc)" /></span>
          </div>
          <div className="presence__list speakeasylist__list">
            {/* One speakeasy at a time: a radio group, the active one checked; EXIT after it, a plain button. */}
            <div className="speakeasylist__group" role="radiogroup" aria-label="Speakeasies here">
              {rows.map((s) => <Row key={s.url} s={s} on={active?.relay === s.url} />)}
            </div>
            {active && (
              <div className="presence__row speakeasylist__row speakeasylist__row--exit">
                <button type="button" className="speakeasylist__pick" onClick={exitSpeakeasy} title="Back to normal cyberspace">
                  <span className="speakeasylist__mark" aria-hidden><LogOut size={13} strokeWidth={2.25} /></span>
                  <span className="presence__who"><span className="presence__name">EXIT</span></span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
