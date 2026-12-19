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
 * THE STRIP under a row that has one: the six glyphs as a GlyphByte row,
 * each one's byte as hex under it, LOCAL unless this device knows the
 * canonical relay holds it, and the download mark: the glyphs as a picture
 * (lib/glyphCard.ts), off while LOCAL, since the picture prints a /G/ link
 * that would find nothing. One fixed height. The strip is the last piece of
 * its group, under the row's actions, so no button moves when it arrives.
 */

import { useEffect, useState } from 'react'
import { Download } from 'lucide-react'
import type { Plane } from 'cyberspace-core'
import { idBytes, placeCairnUrl } from '../lib/cairn'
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

/** The cairn this device knows for `url`, and whether one is being made for it now. */
export function useGlyph(url: string | null): { known: KnownCairn | undefined; busy: boolean; anyBusy: boolean } {
  useEffect(() => { loadCairns() }, [])
  const known = useCairns((s) => (url ? s.known[url] : undefined))
  const busyUrl = useCairns((s) => s.busy?.url ?? null)
  return { known, busy: url !== null && busyUrl === url, anyBusy: busyUrl !== null }
}

const GLYPH_PX = 20

/** The strip under a row: the cairn `id`'s six glyphs, their bytes, and the picture to download. `local`: not known to be on the canonical relay. */
export function GlyphStrip({ id, local, name }: { id: string; local: boolean; name: string }): JSX.Element {
  const [saving, setSaving] = useState(false)
  const hex = glyphCardHex(id)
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
      <span className="saved-glyph__row">
        <GlyphRow bytes={idBytes(id)} size={GLYPH_PX} />
        <span className="saved-glyph__bytes" aria-hidden>
          {glyphCardBytes(id).map((b, i) => <code key={i} style={{ left: `${glyphRowCentre(i, GLYPH_PX)}px` }}>{b}</code>)}
        </span>
      </span>
      {local && <span className="tag tag--local saved-glyph__local" title="Not known to be on the relay. GLYPH checks, and sends it once you are LIVE.">LOCAL</span>}
      {/* Off while LOCAL: the picture prints the /G/ link, which finds nothing until the cairn is on the relay. */}
      <button type="button" className="cham-btn saved-glyph__save" onClick={save} disabled={saving || local} aria-label={`Download a picture of the glyphs for ${name}`} title={local ? 'The picture is ready once these glyphs are on the relay' : 'Download a picture of these glyphs'}>
        <Download size={16} strokeWidth={2.25} aria-hidden />
      </button>
    </div>
  )
}
