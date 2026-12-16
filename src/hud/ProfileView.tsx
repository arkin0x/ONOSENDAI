/**
 * ProfileView.tsx: someone's profile, read whole (arkinox, 2026-10-20: "add
 * a modal that can pop up and show an npub's kind 0 profile richly when you
 * tap on their profile pic circle or name"). Opened by ProfileTap wherever a
 * picture or a name is shown, over whatever card or panel showed it.
 *
 * The newest kind 0 is asked of the same relays the profile editor reads
 * (the general profile relays and yours), and shown as its author wrote it:
 * banner, picture, display name and name, NIP-05, npub with COPY, about,
 * website and lightning address. An agent (NIP-24 `bot: true`) carries the
 * AGENT badge and the operator it names, who opens in turn. Your own has
 * EDIT PROFILE; anyone else's has the avatar card's TARGET, SPECTATE, CHAT,
 * ADD TO CREW and BLOCK (PersonActions; arkinox, 2026-12-11). Under a rule,
 * the kind 0 itself (EventData).
 *
 * No layout jumps (owner's rule): the action row sits right under who they
 * are, above everything the kind 0 brings (about, website, lightning, the
 * status line), and nothing above it changes height when the kind 0 lands.
 * The banner's place is always kept, 110px, the same while it is looked for,
 * once it is shown and when there is none (a plain band then), because
 * whether there is one is only known once the kind 0 is here. The names under
 * it are one line each (name, @handle, NIP-05, npub) in a box tall enough for
 * all four, so a handle or a NIP-05 arriving moves nothing.
 */

import { useEffect, useState } from 'react'
import { nip19 } from 'nostr-tools'
import { Bot, Copy, Pencil } from 'lucide-react'
import { GENERAL_RELAYS } from '../lib/contacts'
import type { NostrEvent } from '../lib/events'
import { queryAny, relaySet } from '../lib/relay'
import { isHttpUrl, newest, parseContent } from '../lib/profileEdit'
import { shortHex } from '../lib/time'
import { useProfile } from '../hooks/useProfile'
import { Stacked, useModalStack } from './modalStack'
import { operatorOf, profileLabel } from '../store/useProfiles'
import { useCyberspace } from '../store/useCyberspace'
import { useProfileView } from '../store/useProfileView'
import { ProfilePic, ProfileTap } from './ProfileBadge'
import { EventData } from './EventData'
import { PersonActions } from './PersonModal'
import { ModalClose } from './ui/ModalClose'
import { copyText } from '../lib/copyText'
import { entryById, heightWords, pinsOf } from '../lib/codex'
import { CodexArt } from './CodexArt'

/** How long to wait on the relays for the kind 0, as the editor does. */
const FETCH_WAIT_MS = 5000
const COPIED_MS = 1400

function profileRelays(): string[] {
  return [...new Set([...GENERAL_RELAYS, ...relaySet()])]
}

export function ProfileView(): JSX.Element | null {
  const pubkey = useProfileView((s) => s.pubkey)
  const close = useProfileView((s) => s.close)
  // Over whatever it was opened from, which is there again when it closes (modalStack).
  useModalStack(pubkey !== null, close)
  if (!pubkey) return null
  return <Stacked><ProfileCard key={pubkey} pubkey={pubkey} onClose={close} /></Stacked>
}

/** A field of the kind 0's content, as a non-empty string, or null. */
function field(content: Record<string, unknown> | null, key: string): string | null {
  const v = content?.[key]
  return typeof v === 'string' && v.trim() !== '' ? v.trim() : null
}

function ProfileCard({ pubkey, onClose }: { pubkey: string; onClose: () => void }): JSX.Element {
  const [event, setEvent] = useState<NostrEvent | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let alive = true
    queryAny(profileRelays(), { kinds: [0], authors: [pubkey] }, FETCH_WAIT_MS)
      .then((found) => { if (alive) setEvent(newest(found, pubkey, 0)) })
      .catch(() => { /* relays down: the cached profile stands */ })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [pubkey])

  return <ProfileCardView pubkey={pubkey} event={event} loading={loading} onClose={onClose} />
}

/**
 * The card itself, for the kind 0 found so far (`event`, null until it is
 * here) and whether the relays are still being asked. Drawn by ProfileCard;
 * a layout test draws it while loading and once loaded.
 */
export function ProfileCardView({ pubkey, event, loading, onClose }: { pubkey: string; event: NostrEvent | null; loading: boolean; onClose: () => void }): JSX.Element {
  const cached = useProfile(pubkey)
  const me = useCyberspace((s) => s.identity.pubkey)
  const [copied, setCopied] = useState<string | null>(null)
  // The URL that failed, not a flag: a newer picture from the relays is still tried.
  const [brokenPic, setBrokenPic] = useState<string | null>(null)
  const [brokenBanner, setBrokenBanner] = useState<string | null>(null)

  const content = event ? parseContent(event.content) : null
  const npub = nip19.npubEncode(pubkey)
  const displayName = field(content, 'display_name')
  const handle = field(content, 'name')
  const name = displayName ?? handle ?? profileLabel(cached, npub)
  const picture = field(content, 'picture') ?? cached?.picture ?? null
  const banner = field(content, 'banner')
  const about = field(content, 'about') ?? cached?.about ?? null
  const nip05 = (field(content, 'nip05') ?? cached?.nip05 ?? '').replace(/^_@/, '') || null
  const website = field(content, 'website')
  const lightning = field(content, 'lud16') ?? field(content, 'lud06')
  // From the fresh kind 0 once it is here; the cached profile until then.
  const bot = event ? content?.bot === true : cached?.bot === true
  const operator = bot ? (event ? operatorOf(event.tags) : cached?.operator ?? null) : null
  const showBanner = banner !== null && isHttpUrl(banner) && brokenBanner !== banner
  const operatorProfile = useProfile(operator)
  const mine = pubkey === me
  const pins = pinsOf(content)

  const copy = (what: string, value: string): void => {
    // The clipboard, or the old copy command where it is refused (lib/copyText).
    void copyText(value).then((ok) => {
      if (!ok) return
      setCopied(what)
      window.setTimeout(() => setCopied((c) => (c === what ? null : c)), COPIED_MS)
    })
  }

  return (
    <div className="modal modal--top modal--profile" role="dialog" aria-modal="true" aria-label={`${name}, profile`} onPointerDown={onClose}>
      <div className="modal__card secret profilev" onPointerDown={(e) => e.stopPropagation()}>
        <div className="secret__head">
          <span className="secret__badge">PROFILE</span>
          {bot && <span className="person__bot" title="This profile says it is a bot (NIP-24)"><Bot size={11} strokeWidth={2.25} aria-hidden />AGENT</span>}
          {mine && <span className="secret__mine">YOU</span>}
          <ModalClose onClose={onClose} />
        </div>

        {/* Its place kept while loading, and when there is none (see the head of the file). */}
        <div className="profilev__banner">
          {showBanner && <img src={banner} alt="" referrerPolicy="no-referrer" onError={() => setBrokenBanner(banner)} />}
        </div>

        <div className="profilev__who">
          {picture && isHttpUrl(picture) && brokenPic !== picture
            ? <img className="pfp profilev__pic" src={picture} alt="" referrerPolicy="no-referrer" onError={() => setBrokenPic(picture)} />
            : <span className="profilev__pic-fallback"><ProfilePic pubkey={pubkey} size={72} /></span>}
          <div className="profilev__names">
            <span className="profilev__name" title={name}>{name}{mine ? ' (you)' : ''}</span>
            {displayName && handle && handle !== displayName && <span className="profilev__handle" title={`@${handle}`}>@{handle}</span>}
            {nip05 && <span className="secret__nip05" title={nip05}>{nip05}</span>}
            <span className="person__npub">
              <span className="secret__npub" title={npub}>{shortHex(npub, 14, 8)}</span>
              <button className="person__copy" onClick={() => copy('npub', npub)} title="Copy the npub" aria-label="Copy the npub">
                <Copy size={10} strokeWidth={2.25} aria-hidden />{copied === 'npub' ? 'COPIED' : 'COPY'}
              </button>
            </span>
          </div>
        </div>

        {/* Right under who they are: nothing above it moves when the kind 0 lands. */}
        {mine && (
          <div className="secret__actions profilev__actions">
            <button className="secret__act" onClick={() => useProfileView.getState().edit()}><Pencil size={12} strokeWidth={2.25} aria-hidden />EDIT PROFILE</button>
          </div>
        )}
        {!mine && (
          <div className="secret__actions person__actions profilev__actions">
            <PersonActions pubkey={pubkey} onClose={onClose} />
          </div>
        )}

        {about && <p className="profilev__about">{about}</p>}

        {/* What they pinned from their CODEX (terrain/BagCodex.tsx; lib/codex.ts PIN_FIELD), once the kind 0 is here. */}
        {pins.length > 0 && (
          <section className="profilev__codex" aria-label="Codex">
            <h3 className="profilev__codex-head">CODEX</h3>
            <ul className="codex__grid profilev__codex-grid">
              {pins.map((id) => {
                const entry = entryById(id)
                return entry && (
                  <li key={id} className="codex__tile" title={entry.kind === 'famous' ? `${entry.name} · Block ${heightWords(entry.height)}` : entry.name}>
                    <span className="codex__hit">
                      <CodexArt entry={entry} found />
                      <span className="codex__name">{entry.name}</span>
                    </span>
                  </li>
                )
              })}
            </ul>
          </section>
        )}

        {(website || lightning || operator) && (
          <dl className="profilev__facts">
            {website && (
              <div>
                <dt>Website</dt>
                <dd>{isHttpUrl(website)
                  ? <a href={website} target="_blank" rel="noopener noreferrer">{website.replace(/^https?:\/\//, '').replace(/\/$/, '')}</a>
                  : website}</dd>
              </div>
            )}
            {lightning && (
              <div>
                <dt>Lightning</dt>
                <dd><button className="eventdata__value" title="Tap to copy" onClick={() => copy('lightning', lightning)}>{copied === 'lightning' ? 'COPIED' : lightning}</button></dd>
              </div>
            )}
            {operator && (
              <div>
                <dt>Operator</dt>
                <dd>
                  <ProfileTap pubkey={operator} className="profilev__operator">
                    <ProfilePic pubkey={operator} size={16} />
                    <span>{profileLabel(operatorProfile, nip19.npubEncode(operator))}{operator === me ? ' (you)' : ''}</span>
                  </ProfileTap>
                </dd>
              </div>
            )}
          </dl>
        )}

        {!event && loading && <p className="profilev__status" role="status">LOOKING FOR THIS PROFILE ON THE RELAYS…</p>}
        {!event && !loading && <p className="profilev__status" role="status">No profile found on the relays.</p>}


        {event && (
          <>
            <hr className="secret__rule" />
            <EventData event={event} />
          </>
        )}
      </div>
    </div>
  )
}
