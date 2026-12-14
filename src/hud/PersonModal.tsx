/**
 * PersonModal.tsx: the card a tap on someone's avatar opens (arkinox,
 * 2026-10-11, looking at his agent XOR's new avatar next to him: "I want to
 * copy his avatar but don't have the controls to do it through ONOSENDAI. I
 * should be able to tap on his avatar to see his profile modal overlay plus
 * an avatar preview (spinning preview) and copy to workshop button").
 *
 * Who they are: picture, name, NIP-05 and npub (with COPY). An agent (a
 * kind 0 with NIP-24 `bot: true`) carries the AGENT badge, and the operator
 * its profile names, when it names one. Their avatar turning slowly
 * (CardSpin), and COPY TO WORKSHOP, which copies the shard into your
 * workshop credited to them (store/usePersonCard copyAvatarToWorkshop) and
 * says COPIED on the button, as the other copies do. Someone still drawn as
 * the default dodecahedron has no shard to show or copy, so the card is the
 * profile alone. TARGET and SPECTATE are here too, as on a hidden item's card.
 *
 * CHAT (arkinox, 2026-10-13: "opens the local chat and inserts the @tag for
 * them at the beginning of the message") closes the card and unfolds the dock
 * with "@Name " at the start of the line, picked as the @ list picks, so the
 * line goes out tagging them. It says why when chat cannot be used from here.
 * The actions sit two to a row. TARGET, SPECTATE, CHAT, ADD TO CREW and
 * BLOCK are PersonActions, which the profile card (ProfileView) shows too
 * (arkinox, 2026-12-11: "this same stuff should be in the profile modal too").
 */

import { useEffect, useState, type ComponentType } from 'react'
import { nip19 } from 'nostr-tools'
import { Bot, Copy, CopyPlus, MessageSquare, Target, TvMinimal, UserPlus, Users } from 'lucide-react'
import { addCrew, removeCrew, useShare } from '../store/terrainShare'
import type { NostrEvent } from 'nostr-tools'
import type { ShardModel } from 'sno-core/shards'
import { ProfilePic, ProfileTap } from './ProfileBadge'
import { useProfile } from '../hooks/useProfile'
import { Stacked, leaveModals, useModalStack } from './modalStack'
import { profileLabel } from '../store/useProfiles'
import { useCyberspace } from '../store/useCyberspace'
import { newestAvatar } from '../lib/avatar'
import { useAvatarShard, useAvatars } from '../store/useAvatars'
import { copyAvatarToWorkshop, usePersonCard } from '../store/usePersonCard'
import { spectate } from '../lib/spectator'
import { shortHex } from '../lib/time'
import { CardSpin } from '../scene/CardSpin'
import { sendKey, useChat } from '../store/useChat'
import { useSecrets } from '../store/useSecrets'
import { setTalking } from '../store/useAgentDms'
import { EventData } from './EventData'
import { BlockButton } from './BlockButton'
import { ModalClose } from './ui/ModalClose'
import { copyText } from '../lib/copyText'

/** How long COPIED stays on a button, as on a hidden item's card. */
const COPIED_MS = 1400
const ICON = 12

export function PersonModal(): JSX.Element | null {
  const pubkey = usePersonCard((s) => s.pubkey)
  const close = usePersonCard((s) => s.close)
  // Escape closes it as a tap outside does; registered on the modal layer,
  // which also hides the pad while the card is up (useModalUp).
  useModalStack(pubkey !== null, close)
  if (!pubkey) return null
  return <Stacked><PersonCardLive pubkey={pubkey} onClose={close} /></Stacked>
}

/** The card with the avatar this client draws for `pubkey` (useAvatars). */
function PersonCardLive({ pubkey, onClose }: { pubkey: string; onClose: () => void }): JSX.Element {
  const shard = useAvatarShard(pubkey)
  const me = useCyberspace((s) => s.identity.pubkey)
  // Yours: the newer of what this device signed and what the relay answered
  // (an avatar adopted on another device is only the latter), newest wins
  // as NIP-01 has it (avatarReplaces).
  const event = useAvatars((s) => newestAvatar([s.events[pubkey], pubkey === me ? s.mineEvent : null]))
  return <PersonCard pubkey={pubkey} shard={shard} event={event} onClose={onClose} />
}

interface CardProps {
  pubkey: string
  /** Their avatar shard, or null for the default dodecahedron. */
  shard: ShardModel | null
  /** Their avatar event (kind 11333), when this session has it: the card's event data. */
  event?: NostrEvent | null
  onClose: () => void
  /** What draws the turning avatar; a test stands in a plain one. */
  Preview?: ComponentType<{ shard: ShardModel; ignoreOpacity?: boolean }>
}

export function PersonCard({ pubkey, shard, event = null, onClose, Preview = CardSpin }: CardProps): JSX.Element {
  const profile = useProfile(pubkey)
  const operator = profile?.bot ? profile.operator ?? null : null
  const operatorProfile = useProfile(operator)
  const me = useCyberspace((s) => s.identity.pubkey)
  const [copied, setCopied] = useState<'npub' | 'shard' | null>(null)

  const npub = nip19.npubEncode(pubkey)
  const name = profileLabel(profile, npub)
  const mine = pubkey === me
  const flash = (what: 'npub' | 'shard'): void => {
    setCopied(what)
    window.setTimeout(() => setCopied((c) => (c === what ? null : c)), COPIED_MS)
  }
  const copyNpub = (): void => { void copyText(npub).then((ok) => { if (ok) flash('npub') }) }
  const copyShard = (): void => {
    if (!shard) return
    copyAvatarToWorkshop(shard, pubkey, me)
    flash('shard')
  }
  const hasShard = !!shard && shard.vertices.length > 0

  return (
    <div className="modal modal--top" role="dialog" aria-modal="true" aria-label={`${name}, avatar`} onPointerDown={onClose}>
      <div className="modal__card secret person" onPointerDown={(e) => e.stopPropagation()}>
        <div className="secret__head">
          <span className="secret__badge">AVATAR</span>
          {profile?.bot && <span className="person__bot" title="This profile says it is a bot (NIP-24)"><Bot size={11} strokeWidth={2.25} aria-hidden />AGENT</span>}
          {mine && <span className="secret__mine">YOU</span>}
          <ModalClose onClose={onClose} />
        </div>

        <div className="secret__creator">
          <div className="secret__person">
            <ProfileTap pubkey={pubkey}><ProfilePic pubkey={pubkey} size={40} /></ProfileTap>
            <div className="secret__person-text">
              <ProfileTap pubkey={pubkey} className="secret__name">{name}</ProfileTap>
              {profile?.nip05 && <span className="secret__nip05">{profile.nip05.replace(/^_@/, '')}</span>}
              <span className="person__npub">
                <span className="secret__npub" title={npub}>{shortHex(npub, 14, 8)}</span>
                <button className="person__copy" onClick={copyNpub} title="Copy the npub" aria-label="Copy the npub">
                  <Copy size={10} strokeWidth={2.25} aria-hidden />{copied === 'npub' ? 'COPIED' : 'COPY'}
                </button>
              </span>
            </div>
          </div>
          {operator && (
            <div className="person__operator">
              <span className="secret__label">Operator</span>
              <ProfileTap pubkey={operator}><ProfilePic pubkey={operator} size={16} /></ProfileTap>
              <ProfileTap pubkey={operator} className="person__operator-name">{profileLabel(operatorProfile, nip19.npubEncode(operator))}{operator === me ? ' (you)' : ''}</ProfileTap>
              {/* Your own agent: straight to its private conversation, as the
                  AGENTS panel's TALK does (arkinox, 2026-10-14). */}
              {operator === me && (
                <button className="avatars__spectate agents__talk person__talk" onClick={() => { onClose(); setTalking(pubkey) }} title="Talk privately with your agent">
                  <MessageSquare size={10} aria-hidden /> TALK
                </button>
              )}
            </div>
          )}
        </div>

        {hasShard && shard && (
          <div className="person__avatar">
            <Preview shard={shard} ignoreOpacity />
            <span className="secret__shard-name">{shard.name}</span>
            <span className="secret__shard-meta">{shard.vertices.length} v · {shard.faces.length} f · {shard.mode.toUpperCase()} · unit 2^{shard.unit}</span>
          </div>
        )}

        <div className="secret__actions person__actions">
          {hasShard && (
            <button className="secret__act" onClick={copyShard} title="Copy this avatar into your workshop, credited to its author">
              <CopyPlus size={ICON} strokeWidth={2.25} aria-hidden />{copied === 'shard' ? 'COPIED' : 'COPY TO WORKSHOP'}
            </button>
          )}
          <PersonActions pubkey={pubkey} onClose={onClose} />
        </div>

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

/**
 * TARGET, SPECTATE, CHAT, ADD TO CREW and BLOCK for someone, inside a card's
 * `secret__actions person__actions` row (two to a row). Nothing for your own.
 * CHAT tags them by the name the profile cache gives them (profileLabel), worked
 * out here, so the avatar card and the profile card tag the same name. Both
 * cards show these, so they look and act the same.
 */
export function PersonActions({ pubkey, onClose }: { pubkey: string; onClose: () => void }): JSX.Element | null {
  const profile = useProfile(pubkey)
  const name = profileLabel(profile, nip19.npubEncode(pubkey))
  const me = useCyberspace((s) => s.identity.pubkey)
  const targeted = useCyberspace((s) => !!s.targets[pubkey])
  // Why a line cannot be said from here, in the chat line's own words; null when it can.
  const atHead = useCyberspace((s) => s.atHead())
  const hasKey = useSecrets((s) => s.current) && sendKey() !== null
  const noChat = chatUnavailable(atHead, hasKey)
  if (pubkey === me) return null

  const target = (): void => useCyberspace.getState().toggleTarget(pubkey, profile?.name ?? null)
  // Out into the world: every modal closes, not this one alone (modalStack).
  const watch = (): void => { onClose(); leaveModals(); void spectate(pubkey) }
  const chat = (): void => {
    if (noChat) return
    onClose()
    leaveModals()
    useChat.getState().startTo({ pubkey, label: name })
  }
  return (
    <>
      <button className={`secret__act ${targeted ? 'is-on' : ''}`} onClick={target}>
        <Target size={ICON} strokeWidth={2.25} aria-hidden />{targeted ? 'TARGETED' : 'TARGET'}
      </button>
      <button className="secret__act" onClick={watch}><TvMinimal size={ICON} strokeWidth={2.25} aria-hidden />SPECTATE</button>
      <button className="secret__act" onClick={chat} disabled={noChat !== null} title={noChat ?? `Talk to ${name} in local chat, tagged`}>
        <MessageSquare size={ICON} strokeWidth={2.25} aria-hidden />CHAT
      </button>
      <CrewButton pubkey={pubkey} />
      {/* The card stays up, so the button turns to UNBLOCK at once. */}
      <BlockButton pubkey={pubkey} label="BLOCK" />
    </>
  )
}

/** Why CHAT cannot open a line from here, in the chat line's own words, or null when it can. */
export function chatUnavailable(atHead: boolean, hasKey: boolean): string | null {
  if (!atHead) return 'Come back to your head to talk'
  if (!hasKey) return 'Waiting for the scan of where you stand'
  return null
}

/**
 * ADD TO CREW (store/terrainShare.ts): they can build on your blocks, at your
 * rank, in the cells you built. No signer is asked; the card stays up, so the
 * button turns to IN YOUR CREW. Taking them off is never one tap (owner's
 * rule): a tap on IN YOUR CREW asks TAP AGAIN TO TAKE OFF for a few seconds,
 * as the bag's RETIRE KEY does, and the bag's Crew has the full confirm.
 */
export const CREW_CONFIRM_MS = 4000
/** `confirmMs`: how long the second tap is waited for (a test shortens it). */
export function CrewButton({ pubkey, confirmMs = CREW_CONFIRM_MS }: { pubkey: string; confirmMs?: number }): JSX.Element {
  const inCrew = useShare((s) => s.crew.includes(pubkey))
  const [asking, setAsking] = useState(false)
  useEffect(() => {
    if (!asking) return
    const t = window.setTimeout(() => setAsking(false), confirmMs)
    return () => clearTimeout(t)
  }, [asking, confirmMs])
  // Taken off some other way (the bag's Crew): the next IN YOUR CREW starts from one tap again.
  useEffect(() => { if (!inCrew) setAsking(false) }, [inCrew])
  const tap = (): void => {
    if (!inCrew) { void addCrew(pubkey); return }
    if (!asking) { setAsking(true); return }
    setAsking(false)
    void removeCrew(pubkey)
  }
  const label = !inCrew ? 'ADD TO CREW' : asking ? 'TAP AGAIN TO TAKE OFF' : 'IN YOUR CREW'
  return (
    <button className={`secret__act ${inCrew ? 'is-on' : ''}`} onClick={tap} title={!inCrew ? 'Let them build on your blocks' : asking ? 'Tap again: their edits stay theirs; they just stop counting on your builds' : 'In your crew: tap twice to take them off'}>
      {inCrew ? <Users size={ICON} strokeWidth={2.25} aria-hidden /> : <UserPlus size={ICON} strokeWidth={2.25} aria-hidden />}{label}
    </button>
  )
}
