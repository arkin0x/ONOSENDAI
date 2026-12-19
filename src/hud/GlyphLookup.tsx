/**
 * GlyphLookup.tsx: the View panel's GLYPHS, under VIEW A COORDINATE (owner,
 * 2026-12-19: cairns, "assume a cairn kind when doing lookups").
 *
 * Six glyphs in, the cairns whose ids start with their 6 bytes out
 * (store/useCairns.ts findGlyphs). Each glyph is set by tapping its place in
 * the row, then its icon and its corner dots; or the bytes are typed as hex,
 * one run of 12 or more, or in pairs, or as a /G/ link. FIND asks the relays.
 *
 * Every match is listed and none is opened on its own (glyphbyte CAIRN.md,
 * reader rules 3 and 4). A cairn for an ONOSENDAI place (an https /C/ link
 * on onosendai.tech) has VIEW, which opens it as the /C/ link does
 * (store/useCoordRoute.ts openCoordLink). Any other cairn shows its host and
 * its URL as text, and nothing to open it with; a javascript:, data:,
 * vbscript: or file: URL is marked REFUSED.
 *
 * Folded under its toggle like RECENT, and opened by onosendai.tech/G/<hex>.
 */

import { useEffect, useRef, useState } from 'react'
import { Eye, X } from 'lucide-react'
import { bytesHex, CAIRN_GLYPHS, parseGlyphHex, urlHost, type CairnMatch } from '../lib/cairn'
import { DOT_CORNERS } from '../lib/glyphbyte/shapes'
import { glyphIconName } from '../lib/glyphbyte/words'
import { safeNpub } from '../lib/npub'
import { formatAgo } from '../lib/time'
import { useProfile } from '../hooks/useProfile'
import { profileLabel } from '../store/useProfiles'
import { openCoordLink } from '../store/useCoordRoute'
import { findGlyphs, GLYPH_LOOKUP_ID, LOOKUP_MS, setLookupHex, setLookupOpen, stopGlyphLookup, useCairns } from '../store/useCairns'
import { Explanation } from './Explanation'
import { Glyph, GlyphBlank } from './ui/Glyph'

type Slots = Array<number | null>

/** The glyphs a run of hex fills, in order; a place with no whole byte yet is empty. */
export function slotsOf(hex: string): Slots {
  const out: Slots = []
  for (let i = 0; i < CAIRN_GLYPHS; i++) {
    const pair = hex.slice(i * 2, i * 2 + 2)
    out.push(/^[0-9a-f]{2}$/.test(pair) ? parseInt(pair, 16) : null)
  }
  return out
}

/** The hex the glyphs spell: the bytes up to the first empty place. */
export function hexOfSlots(slots: Slots): string {
  const run: number[] = []
  for (const s of slots) { if (s === null) break; run.push(s) }
  return bytesHex(run)
}

function shortUrl(url: string, max = 64): string {
  return url.length > max ? `${url.slice(0, max - 1)}…` : url
}

function Hit({ m }: { m: CairnMatch }): JSX.Element {
  const profile = useProfile(m.event.pubkey)
  const by = profileLabel(profile, safeNpub(m.event.pubkey))
  const when = formatAgo(m.event.created_at)
  const host = urlHost(m.url)
  const meta = `${m.event.id.slice(0, 12)} · ${by} · ${when}`
  if (m.place) {
    const shown = m.place.kind === 'full' ? `C/${m.place.hex.slice(0, 8)}…${m.place.hex.slice(-4)}` : `C/${m.place.hex}`
    return (
      <li>
        <span className="viewat__item cairnhit" title={m.url}>
          <span className="cairnhit__host">{host}</span>
          <span className="cairnhit__what">{shown}</span>
          <span className="cairnhit__meta">{meta}</span>
        </span>
        <button className="viewat__forget cairnhit__view" onClick={() => openCoordLink(m.place!.hex)} title="Look at this place without moving" aria-label={`View ${shown}`}>
          <Eye size={13} strokeWidth={2.25} aria-hidden />VIEW
        </button>
      </li>
    )
  }
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(m.url)?.[1]?.toLowerCase() ?? ''
  return (
    <li>
      <span className="viewat__item cairnhit cairnhit--other">
        <span className="cairnhit__host">
          {m.refused ? <span className="tag tag--failed cairnhit__tag">REFUSED</span> : scheme !== 'https' && <span className="tag cairnhit__tag">{scheme.toUpperCase()}</span>}
          {host || scheme}
        </span>
        <span className="cairnhit__url">{shortUrl(m.url)}</span>
        <span className="cairnhit__meta">{meta}</span>
      </span>
    </li>
  )
}

export function GlyphLookup(): JSX.Element {
  const open = useCairns((s) => s.lookup.open)
  const hex = useCairns((s) => s.lookup.hex)
  const status = useCairns((s) => s.lookup.status)
  const result = useCairns((s) => s.lookup.result)
  const forHex = useCairns((s) => s.lookup.forHex)
  // The row as tapped, holes and all: the hex below holds only the bytes up to the first hole.
  const [slots, setSlots] = useState<Slots>(() => slotsOf(hex))
  const [active, setActive] = useState(0)
  const [text, setText] = useState(hex)
  const fromSlots = useRef(false)
  // A prefix set from outside (a /G/ link, a typed one): the row and the box follow it.
  useEffect(() => {
    if (fromSlots.current) { fromSlots.current = false; return }
    setSlots(slotsOf(hex))
    setText(hex)
  }, [hex])

  const typed = parseGlyphHex(text)
  const searching = status === 'searching'
  const put = (next: Slots): void => {
    setSlots(next)
    const h = hexOfSlots(next)
    fromSlots.current = true
    setText(h)
    setLookupHex(h)
  }
  const pickIcon = (icon: number): void => {
    const next = [...slots]
    next[active] = (icon << 4) | ((next[active] ?? 0) & 15)
    put(next)
  }
  const toggleDot = (bit: number): void => {
    const next = [...slots]
    next[active] = (next[active] ?? 0) ^ bit
    put(next)
  }
  // Clearing stops a lookup under way; FIND stops it, or (the glyphs changed since) starts the new one in its place.
  const clear = (): void => { stopGlyphLookup(); put(Array(CAIRN_GLYPHS).fill(null) as Slots); setActive(0) }
  const stops = searching && typed === forHex
  const find = (): void => {
    if (stops) stopGlyphLookup()
    else if (typed) void findGlyphs(typed)
  }
  const current = slots[active]

  const matches = result?.matches ?? []
  const shownResult = status === 'done' && result && forHex === result.prefix
  const relayCount = result ? result.answered.length : 0

  return (
    <div className="viewat__recent glyphlookup" id={GLYPH_LOOKUP_ID}>
      <button className="viewat__toggle" onClick={() => setLookupOpen(!open)} aria-expanded={open}>
        FIND COORD BY GLYPH <span className="viewat__caret" aria-hidden="true">{open ? '▴' : '▾'}</span>
      </button>
      {open && (
        <div className="glyphlookup__body">
          <div className="glyphlookup__slots" role="group" aria-label="The 6 glyphs">
            {slots.map((b, i) => (
              <button
                key={i}
                type="button"
                className={`glyphlookup__slot ${i === active ? 'is-active' : ''}`}
                onClick={() => setActive(i)}
                aria-pressed={i === active}
                aria-label={`Glyph ${i + 1}${b === null ? ', empty' : ''}`}
              >
                {b === null ? <GlyphBlank size={30} /> : <Glyph byte={b} size={30} />}
              </button>
            ))}
          </div>
          <div className="glyphlookup__pick">
            <div className="glyphlookup__icons" role="group" aria-label={`Icon for glyph ${active + 1}`}>
              {Array.from({ length: 16 }, (_, icon) => (
                <button
                  key={icon}
                  type="button"
                  className={`glyphlookup__icon ${current !== null && current >> 4 === icon ? 'is-on' : ''}`}
                  onClick={() => pickIcon(icon)}
                  aria-pressed={current !== null && current >> 4 === icon}
                  title={glyphIconName(icon << 4)}
                >
                  <Glyph byte={icon << 4} size={22} frame={false} label={glyphIconName(icon << 4)} />
                </button>
              ))}
            </div>
            <div className="glyphlookup__dots" role="group" aria-label={`Corner dots for glyph ${active + 1}`}>
              {DOT_CORNERS.map((c) => {
                const on = current !== null && (current & c.bit) !== 0
                return (
                  <button
                    key={c.bit}
                    type="button"
                    className={`glyphlookup__dot glyphlookup__dot--${c.name} ${on ? 'is-on' : ''}`}
                    onClick={() => toggleDot(c.bit)}
                    aria-pressed={on}
                    title={`Dot ${c.name}`}
                  >
                    <Glyph byte={c.bit} size={22} dotsOnly label={`dot ${c.name}`} />
                  </button>
                )
              })}
            </div>
          </div>
          <form className="avatars__find viewat__find glyphlookup__find" onSubmit={(e) => { e.preventDefault(); find() }}>
            <input
              className={`avatars__input ${text.trim() !== '' && !typed ? 'is-bad' : ''}`}
              value={text}
              onChange={(e) => {
                const v = e.target.value
                setText(v)
                const h = parseGlyphHex(v)
                if (h) { setLookupHex(h); setSlots(slotsOf(h)); fromSlots.current = true }
              }}
              placeholder="12 hex · a /G/ link"
              spellCheck={false}
              autoComplete="off"
              autoCapitalize="off"
              aria-label="The glyphs as hex"
            />
            <button className="avatars__go" type="submit" disabled={!typed && !stops}>{stops ? 'STOP' : 'FIND'}</button>
            <button className="avatars__go viewat__dice" type="button" onClick={clear} disabled={!searching && text === '' && slots.every((s) => s === null)} title="Clear the glyphs" aria-label="Clear the glyphs">
              <X aria-hidden="true" />
            </button>
          </form>
          <div className="glyphlookup__result" aria-live="polite">
            {searching && <p className="starred__empty">Looking for {forHex} on your relays.</p>}
            {shownResult && matches.length === 0 && (
              <p className="starred__empty">No cairn starts with {result.prefix} on {relayCount} {relayCount === 1 ? 'relay' : 'relays'}{result.cut ? ` (stopped after ${LOOKUP_MS / 1000} s)` : result.capped ? ' (the newest cairns only)' : ''}.</p>
            )}
            {shownResult && matches.length > 0 && (
              <>
                <p className="starred__empty">{matches.length} {matches.length === 1 ? 'cairn starts' : 'cairns start'} with {result.prefix}.</p>
                <ul className="viewat__list cairnhits">
                  {matches.map((m) => <Hit key={m.event.id} m={m} />)}
                </ul>
              </>
            )}
          </div>
          <Explanation>
            <p>
              A cairn is a nostr event, kind 1738, that holds one link. The first 6 bytes of its id, drawn as 6
              GlyphByte glyphs, are enough to find it again. COORD GLYPH in this panel puts the place you are looking at
              into one.
            </p>
            <p>
              Set each glyph here: tap its place in the row, then its icon and its corner dots. Or type its bytes as
              hex. FIND reads the cairns on your relays and lists every one whose id starts with those bytes. VIEW
              looks at a cairn's place. A cairn that points anywhere else shows its address only, and is never
              opened from here.
            </p>
          </Explanation>
        </div>
      )}
    </div>
  )
}
