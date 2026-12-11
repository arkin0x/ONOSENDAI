/**
 * FlareChip.tsx - a beacon flare someone lit, in the status row (owner's
 * rulings of 2026-12-11: "a HUD flare chip from that user"), and the loop
 * that keeps flares coming (useFlaresLoop).
 *
 * The chip: the newest flare burning that is not yours and not muted, as its
 * lighter's face and a small flame in the flare's colour, +N for the others
 * burning. Tapped, the view goes where it burns (store/flareView.ts). It goes
 * when the flare goes out. No words: the face and the flame say it, and its
 * name is in the label for a reader.
 *
 * The loop: one listener for every flare of the last ten minutes (store/
 * useFlares.ts startFlares), your own flare kept from an earlier visit back
 * when your identity loads, and each flare newly lit by someone you have not
 * muted kept as a notification (store/useNotifications.ts, made here as a tag
 * in chat is).
 */

import { useEffect } from 'react'
import { Flame } from 'lucide-react'
import { useFlares, onFlareLit, restoreOwn, startFlares } from '../store/useFlares'
import { useCyberspace } from '../store/useCyberspace'
import { useMutes } from '../store/useMutes'
import { useNotifications } from '../store/useNotifications'
import { useProfile } from '../hooks/useProfile'
import { flareNotification } from '../lib/notifications'
import { flareLook } from '../lib/flare/flareLook'
import { positionHex } from '../lib/events'
import { burning } from '../lib/flare/flareEvent'
import { viewFlare } from '../store/flareView'
import { ProfilePic } from './ProfileBadge'

/** Keep flares coming while the app is open. */
export function useFlaresLoop(): void {
  const me = useCyberspace((s) => s.identity.pubkey)
  useEffect(() => { startFlares() }, [])
  useEffect(() => { if (me) restoreOwn(me) }, [me])
  useEffect(() => onFlareLit((f) => {
    const now = useCyberspace.getState().identity.pubkey
    if (!now || f.pubkey === now || useMutes.getState().muted.pubkeys.has(f.pubkey)) return
    useNotifications.getState().addMention(now, flareNotification({ id: f.id, pubkey: f.pubkey, createdAt: f.createdAt, coord: positionHex(f.at, f.plane), plane: f.plane }))
  }), [])
}

/** The newest flare burning from someone else, and how many more. */
export function FlareChip(): JSX.Element | null {
  const live = useFlares((s) => s.live)
  const me = useCyberspace((s) => s.identity.pubkey)
  const muted = useMutes((s) => s.muted.pubkeys)
  const now = Math.floor(Date.now() / 1000)
  const theirs = live.filter((f) => f.pubkey !== me && !muted.has(f.pubkey) && burning(f, now))
  const newest = theirs[0]
  const profile = useProfile(newest?.pubkey ?? null)
  if (!newest) return null
  const name = profile?.name || `${newest.pubkey.slice(0, 8)}…`
  const more = theirs.length - 1
  return (
    <button
      type="button"
      className="statchip statchip--flare chamfered"
      style={{ ['--flare' as string]: flareLook(newest.block).color }}
      onClick={() => viewFlare(newest)}
      aria-label={more > 0 ? `${name} lit a flare, and ${more} more. View it.` : `${name} lit a flare. View it.`}
      title={`${name} lit a flare`}
    >
      <ProfilePic pubkey={newest.pubkey} size={18} />
      <span className="flare-mark"><Flame size={13} strokeWidth={2.25} aria-hidden /></span>
      {more > 0 && <span className="statchip__plus">+{more}</span>}
    </button>
  )
}
