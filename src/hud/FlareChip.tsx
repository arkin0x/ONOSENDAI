/**
 * FlareChip.tsx - a beacon flare someone lit, in the status row (owner's
 * rulings of 2026-12-11: "a HUD flare chip from that user"), and the loop
 * that keeps flares coming (useFlaresLoop).
 *
 * The chip: the newest flare burning that is not yours and not muted, as its
 * lighter's face and a small flame in the flare's colour, +N for the others
 * burning. Tapped, the view goes where it burns (store/flareView.ts). It goes
 * when the flare goes out. No words: the face and the flame say it, and its
 * name is in the label for a reader. It stands after NOW PLAYING, so it never
 * moves it, and only where it fits without wrapping the row onto a line of its
 * own (InstrumentStack flareChipFits): where it would, it is not drawn, and the
 * flare is still on its marker and in the notifications.
 *
 * The loop: one listener for every flare of the last ten minutes (store/
 * useFlares.ts startFlares), your own flare kept from an earlier visit back
 * when your identity loads, and each flare newly lit by someone you have not
 * muted kept as a notification (store/useNotifications.ts, made here as a tag
 * in chat is). At most one raises the toast every FLARE_TOAST_GAP_S; the
 * others, and every one during the first-arrival tutorial, go to the list
 * quietly. Each goes from the list when its flare burns out.
 *
 * Nothing of anyone's flare shows during the first-arrival tutorial: no chip
 * (the tutorial's own row), no plume (scene/Flares.tsx), no marker (App's
 * TargetsHere).
 */

import { useEffect, useLayoutEffect, useRef } from 'react'
import { flareChipFits } from './InstrumentStack'
import { Flame } from 'lucide-react'
import { useFlares, onFlareLit, restoreOwn, startFlares } from '../store/useFlares'
import { useCyberspace } from '../store/useCyberspace'
import { useMutes } from '../store/useMutes'
import { useNotifications } from '../store/useNotifications'
import { useProfile } from '../hooks/useProfile'
import { flareNotification, flareToasts } from '../lib/notifications'
import { useTutorial } from '../store/useTutorial'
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
  useEffect(() => {
    let toastAt: number | null = null
    const off = onFlareLit((f) => {
      const who = useCyberspace.getState().identity.pubkey
      if (!who || f.pubkey === who || useMutes.getState().muted.pubkeys.has(f.pubkey)) return
      const nowS = Math.floor(Date.now() / 1000)
      const toast = !useTutorial.getState().active && flareToasts(toastAt, nowS)
      if (toast) toastAt = nowS
      useNotifications.getState().addMention(who, flareNotification({ id: f.id, pubkey: f.pubkey, createdAt: f.createdAt, coord: positionHex(f.at, f.plane), plane: f.plane }, !toast))
    })
    // A flare's notification goes once it has burned out.
    const prune = setInterval(() => useNotifications.getState().dropSpentFlares(Math.floor(Date.now() / 1000)), 30_000)
    return () => { off(); clearInterval(prune) }
  }, [])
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
  const ref = useRef<HTMLButtonElement>(null)
  const shown = !!newest
  // Drawn only where it fits (InstrumentStack flareChipFits), checked before paint and again as the row changes.
  useLayoutEffect(() => {
    const el = ref.current
    const row = el?.parentElement
    if (!el || !row) return
    const check = (): void => { el.style.display = flareChipFits(el) ? '' : 'none' }
    check()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(check)
    ro.observe(row)
    const mo = typeof MutationObserver === 'undefined' ? null : new MutationObserver(check)
    mo?.observe(row, { childList: true })
    return () => { ro.disconnect(); mo?.disconnect() }
  }, [shown, newest?.id, theirs.length])
  if (!newest) return null
  const name = profile?.name || `${newest.pubkey.slice(0, 8)}…`
  const more = theirs.length - 1
  return (
    <button
      ref={ref}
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
