/**
 * SkullCard.tsx - the card a tap on a skull opens (scene/SkullMarks.tsx; lib/chainSkulls.ts; the owner's D7, ruled
 * 12-25): who, when the break was found, why in plain words, where it stands and how long it has left. VIEW SKULL looks
 * at it; PERSON opens their card. No codes, no rule names.
 *
 * Your own chain leaves one too, when it stops (hud/ownSkull.tsx, kept light so the broken chain notice can say where
 * others see it, with a VIEW of it).
 */

import { useEffect, type CSSProperties } from 'react'
import { Eye, Skull, UserRound } from 'lucide-react'
import { ModalClose } from './ui/ModalClose'
import { CopyValue } from './ui/CopyValue'
import { useEscape } from '../hooks/useEscape'
import { useProfile } from '../hooks/useProfile'
import { useCyberspace } from '../store/useCyberspace'
import { usePersonCard } from '../store/usePersonCard'
import { useTerrain } from '../store/useTerrain'
import { formatAgo, formatStamp } from '../lib/time'
import { shortAxis } from '../lib/viewAt'
import { shortNpub, looksLikeNpub } from '../lib/nameLabel'
import { SKULL_FADE_MS, closeSkull, skullWhyWords, useChainSkulls, type ChainSkull } from '../lib/chainSkulls'
import type { Position } from '../lib/space'
import { useOwnSkull, viewSkullAt } from './ownSkull'

const place = (p: Position): string => `${shortAxis(p.x)}, ${shortAxis(p.y)}, ${shortAxis(p.z)}`

/** How long a skull has left, in words: "about 18 h", "under an hour". */
export function fadesWords(at: number, now: number = Date.now()): string {
  const left = at + SKULL_FADE_MS - now
  if (left <= 0) return 'Gone'
  const h = Math.floor(left / 3_600_000)
  return h < 1 ? 'In under an hour' : `In about ${h} h`
}

/** Look at a skull from its card: the terrain sheet out of the way, framed close enough to read (ownSkull.tsx viewSkullAt). */
export function viewSkull(skull: Pick<ChainSkull, 'position' | 'plane'>): void {
  if (useTerrain.getState().sheet) useTerrain.getState().setSheet(false)
  viewSkullAt(skull)
  closeSkull()
}

export function SkullCardView({ skull, name, mine, onClose, onView, onPerson, now }: {
  skull: ChainSkull
  /** Their name, or null to show their short npub. */
  name: string | null
  mine: boolean
  onClose: () => void
  onView: () => void
  onPerson: () => void
  now?: number
}): JSX.Element {
  const npub = shortNpub(skull.pubkey)
  const title = mine ? 'YOU' : (name ?? npub)
  return (
    <div className="modal modal--top" role="dialog" aria-modal="true" aria-label={`Skull: ${title}`} onPointerDown={onClose}>
      <div className="modal__card spritecard skullcard chamfered" style={{ '--sprite': '#9ef7ff' } as CSSProperties} onPointerDown={(e) => e.stopPropagation()}>
        <div className="spritecard__scroll">
          <div className="spritecard__head">
            <Skull className="skullcard__glyph" size={22} strokeWidth={1.75} aria-hidden />
            <div className="spritecard__titles">
              <span className="spritecard__badge">BROKEN CHAIN</span>
              <h2 className="spritecard__name">{title}</h2>
            </div>
            <ModalClose onClose={onClose} />
          </div>
          <p className="spritecard__intro">{mine ? 'Where your chain last held. Others see you at your spawn.' : 'Where their chain last held. Everyone now sees them at their spawn.'}</p>
          <dl className="spritecard__rows">
            <div><dt>Who</dt><dd><CopyValue className="spritecard__copy" value={skull.pubkey} shown={name && !mine ? `${name} · ${npub}` : npub} /></dd></div>
            <div><dt>Why</dt><dd>{skullWhyWords(skull.why)}</dd></div>
            <div><dt>Found</dt><dd title={formatStamp(Math.floor(skull.at / 1000))}>{formatAgo(Math.floor(skull.at / 1000), Math.floor((now ?? Date.now()) / 1000))}</dd></div>
            <div><dt>Where</dt><dd>{place(skull.position)}</dd></div>
            <div><dt>Fades</dt><dd>{fadesWords(skull.at, now)}</dd></div>
          </dl>
          <div className="spritecard__acts">
            <button type="button" className="spritecard__view chamfered" onClick={onView}><Eye size={13} strokeWidth={2.25} aria-hidden />VIEW SKULL</button>
            <button type="button" className="spritecard__view chamfered" onClick={onPerson}><UserRound size={13} strokeWidth={2.25} aria-hidden />{mine ? 'YOU' : 'PERSON'}</button>
          </div>
        </div>
      </div>
    </div>
  )
}

function SkullCard({ skull }: { skull: ChainSkull }): JSX.Element {
  const profile = useProfile(skull.pubkey)
  const me = useCyberspace((s) => s.identity.pubkey)
  const raw = profile?.name?.trim()
  const name = raw && !looksLikeNpub(raw) ? raw.toUpperCase() : null
  useEscape('modal', true, closeSkull)
  return (
    <SkullCardView
      skull={skull}
      name={name}
      mine={skull.pubkey === me}
      onClose={closeSkull}
      onView={() => viewSkull(skull)}
      onPerson={() => { closeSkull(); usePersonCard.getState().open(skull.pubkey) }}
    />
  )
}

/** Mounted once, in App: the open skull's card, and your own chain's skull kept. */
export function SkullModal(): JSX.Element | null {
  useOwnSkull()
  const open = useChainSkulls((s) => (s.open ? s.skulls[s.open] : undefined))
  const id = useChainSkulls((s) => s.open)
  useEffect(() => { if (id && !open) closeSkull() }, [id, open])
  return open ? <SkullCard skull={open} /> : null
}
