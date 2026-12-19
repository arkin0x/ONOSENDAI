/**
 * CairnRow.tsx: the View panel's CAIRN, under its LINK (owner, 2026-12-19:
 * "put a cyberspace coordinate into a cairn, get its 6 glyphs").
 *
 * The place's /C/ link on the canonical site, as LINK copies it, put into a
 * cairn (kind 1738, store/useCairns.ts): MAKE CAIRN signs it with your signer
 * and, while LIVE, publishes it. Then the row shows its 6 glyphs and the
 * same 6 bytes as hex: a tap on either copies the hex, and the link mark
 * copies the /G/ link that looks them up (a QR code's or a sticker's).
 * A cairn of yours for this place, kept here or found on the relays, is
 * shown instead of a new one. Made in LOCAL, it is marked LOCAL and goes out
 * from here (PUBLISH) once you are LIVE.
 *
 * One height in every state, so nothing under it moves as a cairn is made:
 * what went wrong is said on the same line, after the button, cut to fit
 * with the whole sentence on hover and to a screen reader.
 */

import { useEffect, useState } from 'react'
import { Link2 } from 'lucide-react'
import { glyphLink, idBytes, placeCairnUrl } from '../lib/cairn'
import { copyText } from '../lib/copyText'
import { useCyberspace } from '../store/useCyberspace'
import { loadCairns, makeCairn, useCairns, type MakeStep } from '../store/useCairns'
import { GlyphRow } from './ui/Glyph'

const STEP_WORD: Record<MakeStep, string> = { checking: 'CHECKING', signing: 'SIGNING', publishing: 'PUBLISHING' }
const COPIED_MS = 1200

export function CairnRow({ coordHex }: { coordHex: string }): JSX.Element {
  const me = useCyberspace((s) => s.identity.pubkey)
  const live = useCyberspace((s) => s.live)
  useEffect(() => { loadCairns(me) }, [me])
  const url = placeCairnUrl(coordHex)
  const known = useCairns((s) => (s.owner === me ? s.known[url] : undefined))
  const busy = useCairns((s) => s.busy)
  const note = useCairns((s) => (s.note?.url === url ? s.note.words : null))
  const [copied, setCopied] = useState<'hex' | 'link' | null>(null)
  const copy = (key: 'hex' | 'link', text: string): void => {
    void copyText(text).then((ok) => {
      if (!ok) return
      setCopied(key)
      window.setTimeout(() => setCopied((c) => (c === key ? null : c)), COPIED_MS)
    })
  }
  const step = busy && busy.url === url ? STEP_WORD[busy.step] : null
  const hex = known ? known.event.id.slice(0, 12) : ''
  const label = copied === 'hex' ? 'copied' : copied === 'link' ? 'link copied' : 'coord glyph'

  return (
    <div className="hash cairnrow">
      <span className={`hash__label ${copied ? 'is-copied' : ''}`}>
        {label}
        {known && !known.published && <span className="tag tag--local cairnrow__local">LOCAL</span>}
      </span>
      <div className="cairnrow__body">
        {known ? (
          <>
            <button className="copy cairnrow__glyphs" onClick={() => copy('hex', hex)} title="Copy the cairn's 6 bytes">
              <GlyphRow bytes={idBytes(known.event.id)} size={18} />
              <code>{hex}</code>
            </button>
            {known.published
              ? (
                <button className="cairnrow__link" onClick={() => copy('link', glyphLink(known.event.id))} title="Copy a link that looks these glyphs up" aria-label="Copy the glyphs' link">
                  <Link2 size={14} strokeWidth={2} aria-hidden />
                </button>
              )
              : live && (
                <button className="avatars__go cairnrow__make" onClick={() => void makeCairn(url)} disabled={busy !== null} title="Publish this cairn to your relays">
                  {step ?? 'PUBLISH'}
                </button>
              )}
          </>
        ) : (
          <button className="avatars__go cairnrow__make" onClick={() => void makeCairn(url)} disabled={busy !== null || !me} title="Put this place's link into a cairn, kind 1738, signed by you: its first 6 bytes are its glyphs">
            {step ?? 'MAKE CAIRN'}
          </button>
        )}
        {note && <span className="cairnrow__note" role="alert" title={note}>{note}</span>}
      </div>
    </div>
  )
}
