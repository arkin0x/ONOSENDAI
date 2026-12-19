/**
 * SavedGlyph.tsx - SAVED's glyphs: a saved place's cairn, and a saved
 * chunk's (owner, 2026-12-19: "on a saved place, there should be a GLYPH
 * button left of the VIEW button. this creates a cairn under a throwaway key
 * and provides the glyph in the row there - it's OK if the saved coord row
 * gets bigger to dispaly the glyph. This glyph should be saved under this
 * saved place (the cairn reference) so that it syncs ... and can be recalled
 * later if desired").
 *
 * GLYPH is store/useCairns.ts makeCairn, exactly as the View panel's COORD
 * GLYPH: the cairn kept on this device, else (LIVE) the oldest valid one on
 * the relays for the same link, else a new one signed by a key made for it
 * alone and forgotten; your signer is never asked, and the relays are reached
 * on connections that never sign in. In LOCAL nothing is asked or sent: the
 * cairn is kept here, marked LOCAL, and GLYPH sends it once you are LIVE.
 *
 * WHAT IT POINTS AT. A place's cairn carries the place's /C/ link
 * (lib/cairn.ts placeCairnUrl). A chunk's carries the /C/ link of the
 * chunk's centre, plane and all: the same spot VIEW on its row opens, so
 * /G/ and FIND COORD BY GLYPH open a chunk's glyphs as they open any
 * place's, with nothing new for a reader to learn. (A 60 character /C/
 * prefix is the chunk's own box, but a prefix cannot say the plane.)
 *
 * WHERE IT IS KEPT. A place keeps its cairn's event id on its own record
 * (lib/starred.ts `glyph`), so the glyphs go wherever the place goes. A
 * chunk's is read from the cairns this device knows (store/useCairns.ts),
 * and GLYPH on another device finds the same one on the relays by its link.
 *
 * GLYPH SHOWS AND HIDES (owner, 2026-12-19, after the preview: "tapping
 * GLYPH should hide the glyph interface again but itll keep the info so
 * tapping GLYPH in the future will reveal the existing info and not make a
 * new cairn"). The first press on a row with no cairn makes one and shows
 * its strip; the next hides the strip; any later press shows the cairn the
 * row already has, and never makes another. Which strips are open is this
 * visit's only: every one is shut when SAVED opens. Showing a cairn this
 * device does not hold asks the relays for it by its id, and one it holds
 * that the canonical relay lacks is sent there; hiding asks nothing.
 *
 * A TAP ON THE GLYPHS copies the /G/ link that looks them up (owner: "tap
 * the glyph to copy it to get a link like
 * https://www.onosendai.tech/G/3602be7ab1fc"), as the View panel's COORD
 * GLYPH row copies it (hud/CairnRow.tsx): the line under the glyphs reads
 * "link copied" for a moment, in the bytes' own place. Off while LOCAL, as
 * the picture is: the link would find nothing.
 *
 * THE STRIP under a row that has one: the six glyphs as a GlyphByte row,
 * each one's byte as hex under it, LOCAL unless this device knows the
 * canonical relay holds it, and the download mark: the glyphs as a picture
 * (lib/glyphCard.ts), off while LOCAL, since the picture prints a /G/ link
 * that would find nothing. One fixed height. The strip is the last piece of
 * its group, under the row's actions, so no button moves when it arrives.
 */

import { useEffect, useRef, useState } from 'react'
import { create } from 'zustand'
import { Download } from 'lucide-react'
import type { Plane } from 'cyberspace-core'
import { glyphLink, idBytes, placeCairnUrl } from '../lib/cairn'
import { copyText } from '../lib/copyText'
import { placeHex } from '../lib/coordRoute'
import { glyphCardBytes, glyphCardHex, saveGlyphCard } from '../lib/glyphCard'
import { placePosition, type StarredPlace } from '../lib/starred'
import { parseChunkKey } from '../lib/terrain/coords'
import { chunkCentre } from '../lib/terrain/starredChunk'
import { knownCairn, loadCairns, makeCairn, recallCairn, useCairns, type KnownCairn } from '../store/useCairns'
import { useStarred } from '../store/useStarred'
import { BRIEF_TOAST_MS, useToast } from '../store/useToast'
import { GlyphRow, glyphRowCentre } from '../hud/ui/Glyph'

/** The link a saved place's cairn carries, or null when its text is not a coordinate. */
export function placeGlyphUrl(p: Pick<StarredPlace, 'input' | 'plane'>): string | null {
  const at = placePosition(p.input)
  return at ? placeCairnUrl(placeHex(at, p.plane)) : null
}

/** The link a saved chunk's cairn carries: the /C/ link of its centre, in its plane. Null for a key this build does not read. */
export function chunkGlyphUrl(key: string): string | null {
  const c = parseChunkKey(key)
  return c ? placeCairnUrl(placeHex(chunkCentre(c), c.plane as Plane)) : null
}

/**
 * GLYPH: the cairn for `url`, found or made (store/useCairns.ts makeCairn).
 * What went wrong is said in a toast, so no row changes its height for it.
 * A cairn signed but not taken by the relay is still the place's: it is
 * returned, kept here, and GLYPH sends it again.
 */
export async function askGlyph(url: string): Promise<KnownCairn | null> {
  loadCairns()
  const made = await makeCairn(url)
  const kept = made ?? knownCairn(url) ?? null
  const note = useCairns.getState().note
  if (!made && note?.url === url) {
    useToast.getState().show({ label: kept ? 'The glyph is on this device only' : 'No glyph was made', meta: note.words, mark: 'place', ms: BRIEF_TOAST_MS })
  }
  return kept
}

/**
 * GLYPH on a saved place: its cairn, kept on the place's own record. A place
 * that already names a cairn keeps that one, always: its glyphs are never
 * replaced by another cairn's. When this device does not hold that event (the
 * place came from another device, or the device's cairns were cleared) it is
 * asked of the relays by its id, read only (store/useCairns.ts recallCairn);
 * found, it is kept here and, if the canonical relay lacks it, sent there as
 * it is. Not found, nothing is signed and the place keeps the id, whose first
 * 6 bytes are its glyphs either way.
 */
export async function glyphPlace(p: Pick<StarredPlace, 'input' | 'plane'>): Promise<void> {
  const url = placeGlyphUrl(p)
  if (!url) return
  loadCairns()
  const stored = useStarred.getState().places.find((q) => q.input === p.input && q.plane === p.plane)?.glyph
  if (stored) {
    if (knownCairn(url)?.event.id !== stored && !(await recallCairn(url, stored))) return
    // Held here now, the very event: sent as it is if the canonical relay lacks it. Never signed again.
    await askGlyph(url)
    return
  }
  const k = await askGlyph(url)
  if (k) useStarred.getState().setGlyph(p, k.event.id)
}

/** GLYPH on a saved chunk: its cairn, kept with this device's cairns. */
export async function glyphChunk(key: string): Promise<void> {
  const url = chunkGlyphUrl(key)
  if (url) await askGlyph(url)
}

/** The rows whose glyphs are shown, by their cairn's link: this visit's only, all shut when SAVED opens. */
export const useGlyphsOpen = create<{ open: Record<string, true> }>(() => ({ open: {} }))

export function setGlyphOpen(url: string, on: boolean): void {
  const { [url]: _was, ...rest } = useGlyphsOpen.getState().open
  useGlyphsOpen.setState({ open: on ? { ...rest, [url]: true } : rest })
}

/** Every strip shut: SAVED opening or closing. */
export function closeGlyphs(): void {
  if (Object.keys(useGlyphsOpen.getState().open).length > 0) useGlyphsOpen.setState({ open: {} })
}

const isOpen = (url: string): boolean => useGlyphsOpen.getState().open[url] === true

/**
 * A press on a saved place's GLYPH. Shown: hide, and ask nothing. Hidden,
 * with a cairn: show it at once, and only when this device does not hold
 * that event, or holds it unsent, look for it or send it (glyphPlace); never
 * a new cairn. Hidden, with none: make it, then show it.
 */
export async function pressGlyphPlace(p: Pick<StarredPlace, 'input' | 'plane'>): Promise<void> {
  const url = placeGlyphUrl(p)
  if (!url) return
  const stored = (): string | undefined => useStarred.getState().places.find((q) => q.input === p.input && q.plane === p.plane)?.glyph
  const had = stored()
  // Shown means the flag and a cairn to show: a place removed and saved again in the same visit has the flag and no
  // cairn, and its GLYPH makes one, as on any row without.
  if (isOpen(url) && had) { setGlyphOpen(url, false); return }
  loadCairns()
  if (had) {
    setGlyphOpen(url, true)
    const k = knownCairn(url)
    if (!(k?.event.id === had && k.published)) await glyphPlace(p)
    return
  }
  await glyphPlace(p)
  if (stored()) setGlyphOpen(url, true)
}

/** A press on a saved chunk's GLYPH: as a place's, its cairn the one this device knows for the chunk's link. */
export async function pressGlyphChunk(key: string): Promise<void> {
  const url = chunkGlyphUrl(key)
  if (!url) return
  loadCairns()
  const had = knownCairn(url)
  // Shown means the flag and a cairn to show, as a place's.
  if (isOpen(url) && had) { setGlyphOpen(url, false); return }
  if (had) {
    setGlyphOpen(url, true)
    if (!had.published) await glyphChunk(key)
    return
  }
  await glyphChunk(key)
  if (knownCairn(url)) setGlyphOpen(url, true)
}

/** The cairn this device knows for `url`, whether its strip is shown, and whether one is being made for it now. */
export function useGlyph(url: string | null): { known: KnownCairn | undefined; open: boolean; busy: boolean; anyBusy: boolean } {
  useEffect(() => { loadCairns() }, [])
  const known = useCairns((s) => (url ? s.known[url] : undefined))
  const busyUrl = useCairns((s) => s.busy?.url ?? null)
  const open = useGlyphsOpen((s) => (url ? s.open[url] === true : false))
  return { known, open, busy: url !== null && busyUrl === url, anyBusy: busyUrl !== null }
}

const GLYPH_PX = 20
/** How long the line under the glyphs reads "link copied", as the View panel's row (hud/CairnRow.tsx). */
const COPIED_MS = 1200

/** The strip under a row: the cairn `id`'s six glyphs, their bytes, and the picture to download. `local`: not known to be on the canonical relay. */
export function GlyphStrip({ id, local, name }: { id: string; local: boolean; name: string }): JSX.Element {
  const [saving, setSaving] = useState(false)
  // Which copy the line is saying "link copied" for (0: none): an earlier copy's timer never clears a later one's
  // words (as hud/CairnRow.tsx guards its own), and the timer goes with the strip when it is hidden.
  const [copied, setCopied] = useState(0)
  const copies = useRef(0)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => { if (timer.current !== null) clearTimeout(timer.current) }, [])
  const hex = glyphCardHex(id)
  const copy = (): void => {
    const n = ++copies.current
    void copyText(glyphLink(id)).then((ok) => {
      if (!ok || copies.current !== n) return
      setCopied(n)
      if (timer.current !== null) clearTimeout(timer.current)
      timer.current = setTimeout(() => { timer.current = null; setCopied((c) => (c === n ? 0 : c)) }, COPIED_MS)
    })
  }
  const save = (): void => {
    if (saving) return
    setSaving(true)
    void saveGlyphCard(id).then((how) => {
      setSaving(false)
      if (how === 'failed') useToast.getState().show({ label: 'The picture could not be made', meta: hex, mark: 'place', ms: BRIEF_TOAST_MS })
    })
  }
  return (
    <div className="saved-glyph" role="group" aria-label={`Glyphs for ${name}: ${hex}`}>
      {/* A tap copies the /G/ link; the bytes' line says so for a moment, in its own place. Off while LOCAL. */}
      <button type="button" className={`saved-glyph__row${copied !== 0 ? ' is-copied' : ''}`} onClick={copy} disabled={local} aria-label={`Copy the link to the glyphs for ${name}`} title={local ? 'The link is ready once these glyphs are on the relay' : 'Copy a link that looks these glyphs up'}>
        <GlyphRow bytes={idBytes(id)} size={GLYPH_PX} />
        {copied !== 0
          ? <span className="saved-glyph__bytes saved-glyph__copied" role="status">link copied</span>
          : (
            <span className="saved-glyph__bytes" aria-hidden>
              {glyphCardBytes(id).map((b, i) => <code key={i} style={{ left: `${glyphRowCentre(i, GLYPH_PX)}px` }}>{b}</code>)}
            </span>
          )}
      </button>
      {local && <span className="tag tag--local saved-glyph__local" title="Not known to be on the relay. GLYPH checks, and sends it once you are LIVE.">LOCAL</span>}
      {/* Off while LOCAL: the picture prints the /G/ link, which finds nothing until the cairn is on the relay. */}
      <button type="button" className="cham-btn saved-glyph__save" onClick={save} disabled={saving || local} aria-label={`Download a picture of the glyphs for ${name}`} title={local ? 'The picture is ready once these glyphs are on the relay' : 'Download a picture of these glyphs'}>
        <Download size={16} strokeWidth={2.25} aria-hidden />
      </button>
    </div>
  )
}
