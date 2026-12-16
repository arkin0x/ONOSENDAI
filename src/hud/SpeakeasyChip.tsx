/**
 * SpeakeasyChip.tsx - the red door: you are inside a registered speakeasy
 * (owner, 2026-12-12: "a red door icon chip to appear in the top left of the
 * hud. Clicking on it reveals the speakeasy overlay and it displays the
 * speakeasies you are currently inside").
 *
 * The chip stands first after CHAIN in the status row, only while your
 * published head is inside at least one speakeasy (or one is active). A
 * closed red door, and the count when more than one holds you; inside one, an
 * open red door and its name (or its region, shortened), on a red line.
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
 * app: your published head while LIVE (the relay checks the head, and only a
 * coordinate already on the relays is ever sent: lib/speakeasy.ts
 * publishedHeadHex) and what discovery says holds it, cached by cell
 * (hooks/useSpeakeasies.ts), never per frame. Leaving the region while one is
 * active quietly returns you to normal cyberspace (decision 1): the chip
 * changes, nothing else says so.
 */

import { useEffect } from 'react'
import { Check, DoorClosed, DoorOpen, LogOut } from 'lucide-react'
import { useCyberspace } from '../store/useCyberspace'
import { useSpeakeasies } from '../hooks/useSpeakeasies'
import { ownPublishedHeadHex, speakeasyLabel, speakeasySize, type Speakeasy, type SpeakeasyLookup } from '../lib/speakeasy'
import { enterSpeakeasy, exitSpeakeasy, setSpeakeasyHere, useSpeakeasyMode, type ActiveSpeakeasy } from '../store/speakeasyMode'
import { setStatusPanel, useDropUnderChip, useStatusPanelOpen } from './statusPanels'
import { useEscape } from '../hooks/useEscape'
import { ModalClose } from './ui/ModalClose'

/**
 * Keeps store/speakeasyMode.ts told where your published head is and which
 * speakeasies hold it. Draws nothing; mounted once, for the whole app.
 */
export function SpeakeasyWatch({ lookup }: { lookup?: SpeakeasyLookup }): null {
  // Your published head, and only while LIVE: a string, so the selector is stable.
  const head = useCyberspace((s) => (s.live ? ownPublishedHeadHex(s.actions(), s.events, s.published) : null))
  // Open, a head that stays put is asked about again when its answer expires.
  const open = useStatusPanelOpen('speakeasy')
  const here = useSpeakeasies(head, open, lookup)
  useEffect(() => { setSpeakeasyHere(head, here) }, [head, here])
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
    <li className={`presence__row speakeasylist__row${on ? ' is-active' : ''}`}>
      <button
        type="button"
        className="speakeasylist__pick"
        onClick={() => { enterSpeakeasy(s) }}
        aria-pressed={on}
        title={on ? `Inside ${label}` : `Enter ${label}`}
      >
        <span className="speakeasylist__mark" aria-hidden>{on ? <DoorOpen size={13} strokeWidth={2.25} /> : <DoorClosed size={13} strokeWidth={2.25} />}</span>
        <span className="presence__who">
          <span className="presence__name">{s.name ? label : shortRegion(s.region)}</span>
          <span className="presence__meta">{meta}</span>
        </span>
        {on && <Check className="speakeasylist__on" size={13} strokeWidth={2.5} aria-label="Active" />}
      </button>
    </li>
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
  if (!shown) return null
  const rows = speakeasyRows(here, active)
  const name = active ? active.label : null
  const label = active
    ? `Inside the speakeasy ${name}. Show the speakeasies here.`
    : rows.length === 1 ? 'You are in a speakeasy. Show it.' : `You are in ${rows.length} speakeasies. Show them.`
  return (
    <div className={`statchip-wrap${open ? ' is-open' : ''}`}>
      <button
        type="button"
        className={`statchip statchip--speakeasy chamfered${active ? ' is-active' : ''}${open ? ' is-open' : ''}`}
        onClick={() => setStatusPanel('speakeasy', !open)}
        aria-expanded={open}
        aria-label={label}
        title={active ? `Speakeasy: ${name}` : 'Speakeasy'}
      >
        {active ? <DoorOpen size={13} strokeWidth={2.25} aria-hidden /> : <DoorClosed size={13} strokeWidth={2.25} aria-hidden />}
        {active
          ? <span className="statchip__words statchip__speakeasy">{name}</span>
          : rows.length > 1 && <span className="statchip__n">{rows.length}</span>}
      </button>
      {open && (
        <div ref={dropRef} className="hyperbar presence is-open hudplate hudpanel chamfered speakeasylist">
          <div className="presence__droptop">
            <span className="hyperbar__label">{rows.length === 1 ? 'SPEAKEASY' : `${rows.length} SPEAKEASIES`}</span>
            <span className="presence__dropacts"><ModalClose onClose={close} title="Close (Esc)" /></span>
          </div>
          <ul className="presence__list speakeasylist__list">
            {rows.map((s) => <Row key={s.url} s={s} on={active?.relay === s.url} />)}
            {active && (
              <li className="presence__row speakeasylist__row speakeasylist__row--exit">
                <button type="button" className="speakeasylist__pick" onClick={exitSpeakeasy} title="Back to normal cyberspace">
                  <span className="speakeasylist__mark" aria-hidden><LogOut size={13} strokeWidth={2.25} /></span>
                  <span className="presence__who"><span className="presence__name">EXIT</span></span>
                </button>
              </li>
            )}
          </ul>
        </div>
      )}
    </div>
  )
}
