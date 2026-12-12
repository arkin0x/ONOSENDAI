/**
 * FlareChip.tsx - a beacon flare someone lit, in the status row (owner's
 * rulings of 2026-12-11: "a HUD flare chip from that user"), and the loop
 * that keeps flares coming (useFlaresLoop).
 *
 * The chip: the newest flare burning that is not yours and not muted, as its
 * lighter's face and a small flame in the flare's colour, +N for the others
 * burning, and its time left, mm:ss (hud/flare/FlareClock.tsx; owner,
 * 2026-12-11). Tapped, it opens downward in place as who is here does
 * (hud/statusPanels.ts, one panel at a time): one row per flare burning,
 * newest first, each the lighter's face and name (or a short npub), a swatch
 * of the flare's colour and its time left. The face opens their profile; the
 * rest of the row VIEWs the flare (store/flareView.ts spectateFlare; owner:
 * "clicking on the npub avatar shows their profile, and clicking anything
 * else views them"). A row goes when its flare goes out, and the chip with
 * the last. No words but a name: the face, the flame and the digits say it,
 * and the label says it for a reader. It stands after NOW PLAYING, so it
 * never moves it, and only where it fits without wrapping the row onto a line
 * of its own (InstrumentStack flareChipFits): where it would, it is not
 * drawn, and the flare is still on its marker and in the notifications.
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
import { useFlares, onFlaresLit, restoreOwn, startFlares } from '../store/useFlares'
import { useCyberspace } from '../store/useCyberspace'
import { useMutes } from '../store/useMutes'
import { useNotifications } from '../store/useNotifications'
import { useProfile } from '../hooks/useProfile'
import { flareNotification, flareToasts } from '../lib/notifications'
import { useTutorial } from '../store/useTutorial'
import { flareLook } from '../lib/flare/flareLook'
import { positionHex } from '../lib/events'
import { burning } from '../lib/flare/flareEvent'
import { spectateFlare } from '../store/flareView'
import { ProfilePic, ProfileTap } from './ProfileBadge'
import { FlareClock } from './flare/FlareClock'
import { setStatusPanel, useStatusPanelOpen } from './statusPanels'
import { useEscape } from '../hooks/useEscape'
import { ModalClose } from './ui/ModalClose'
import { shortNpub } from '../lib/nameLabel'
import { blockName } from '../lib/terrain/blocks'
import type { Flare } from '../lib/flare/flareEvent'

/** Keep flares coming while the app is open. */
export function useFlaresLoop(): void {
  const me = useCyberspace((s) => s.identity.pubkey)
  useEffect(() => { startFlares() }, [])
  useEffect(() => { if (me) restoreOwn(me) }, [me])
  useEffect(() => {
    let toastAt: number | null = null
    // Flares heard together come together (store/useFlares.ts FLARE_BATCH_MS): one write of the list for them all.
    const off = onFlaresLit((fs) => {
      const who = useCyberspace.getState().identity.pubkey
      if (!who) return
      const muted = useMutes.getState().muted.pubkeys
      const notes = []
      for (const f of fs) {
        if (f.pubkey === who || muted.has(f.pubkey)) continue
        const nowS = Math.floor(Date.now() / 1000)
        const toast = !useTutorial.getState().active && flareToasts(toastAt, nowS)
        if (toast) toastAt = nowS
        notes.push(flareNotification({ id: f.id, pubkey: f.pubkey, createdAt: f.createdAt, coord: positionHex(f.at, f.plane), plane: f.plane }, !toast))
      }
      if (notes.length) useNotifications.getState().addMentions(who, notes)
    })
    // A flare's notification goes once it has burned out.
    const prune = setInterval(() => useNotifications.getState().dropSpentFlares(Math.floor(Date.now() / 1000)), 30_000)
    return () => { off(); clearInterval(prune) }
  }, [])
}

/** One flare in the open list: the face opens the profile, the rest VIEWs it. */
function FlareRow({ flare }: { flare: Flare }): JSX.Element {
  const profile = useProfile(flare.pubkey)
  const name = profile?.name || shortNpub(flare.pubkey)
  const colour = flareLook(flare.block).color
  return (
    <li className="presence__row flarelist__row" style={{ ['--flare' as string]: colour }}>
      {/* The picture opens their profile over the list, which is there again when it closes (as who is here's rows). */}
      <ProfileTap pubkey={flare.pubkey} title={name}><ProfilePic pubkey={flare.pubkey} size={20} /></ProfileTap>
      <button
        type="button"
        className="flarelist__view"
        onClick={() => { setStatusPanel('flares', false); spectateFlare(flare) }}
        aria-label={`View ${name}'s ${blockName(flare.block)} flare`}
        title={`${name}: ${blockName(flare.block)} flare`}
      >
        <span className="presence__name flarelist__name">{name}</span>
        <span className="flarelist__swatch chamfer-clip" aria-hidden />
        <FlareClock expiresAt={flare.expiresAt} />
      </button>
    </li>
  )
}

/** The newest flare burning from someone else, how many more, and the list of them all when opened. */
export function FlareChip(): JSX.Element | null {
  const live = useFlares((s) => s.live)
  const me = useCyberspace((s) => s.identity.pubkey)
  const muted = useMutes((s) => s.muted.pubkeys)
  const now = Math.floor(Date.now() / 1000)
  const theirs = live.filter((f) => f.pubkey !== me && !muted.has(f.pubkey) && burning(f, now))
  const newest = theirs[0]
  const profile = useProfile(newest?.pubkey ?? null)
  const open = useStatusPanelOpen('flares')
  const wrap = useRef<HTMLDivElement>(null)
  const shown = !!newest
  // The open list is a chip on the Escape stack, as who is here's is.
  useEscape('chip', open && shown, () => setStatusPanel('flares', false))
  // The last flare out: the list goes with the chip.
  useEffect(() => { if (!shown && open) setStatusPanel('flares', false) }, [shown, open])
  // Drawn only where it fits (InstrumentStack flareChipFits), checked before paint and again as the row changes.
  useLayoutEffect(() => {
    const el = wrap.current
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
  const name = profile?.name || shortNpub(newest.pubkey)
  const more = theirs.length - 1
  return (
    <div ref={wrap} className={`statchip-wrap statchip-wrap--flare${open ? ' is-open' : ''}`}>
      <button
        type="button"
        className={`statchip statchip--flare chamfered${open ? ' is-open' : ''}`}
        style={{ ['--flare' as string]: flareLook(newest.block).color }}
        onClick={() => setStatusPanel('flares', !open)}
        aria-expanded={open}
        aria-label={more > 0 ? `${name} lit a flare, and ${more} more. Show them.` : `${name} lit a flare. Show it.`}
        title={`${name} lit a flare`}
      >
        <ProfilePic pubkey={newest.pubkey} size={18} />
        <span className="flare-mark"><Flame size={13} strokeWidth={2.25} aria-hidden /></span>
        {more > 0 && <span className="statchip__plus">+{more}</span>}
        <FlareClock expiresAt={newest.expiresAt} className="statchip__clock" />
      </button>
      {open && (
        <div className="hyperbar presence is-open hudplate hudpanel chamfered flarelist">
          <div className="presence__droptop">
            <span className="hyperbar__label">{theirs.length === 1 ? '1 FLARE' : `${theirs.length} FLARES`}</span>
            <span className="presence__dropacts"><ModalClose onClose={() => setStatusPanel('flares', false)} title="Close (Esc)" /></span>
          </div>
          <ul className="presence__list flarelist__list">
            {theirs.map((f) => <FlareRow key={f.id} flare={f} />)}
          </ul>
        </div>
      )}
    </div>
  )
}
