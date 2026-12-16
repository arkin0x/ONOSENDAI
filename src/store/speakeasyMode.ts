/**
 * speakeasyMode.ts - SPEAKEASY MODE: the speakeasies you are inside, and the
 * one you chose to be inside (owner, 2026-12-12; ruled 12-12).
 *
 * Inside means where a speakeasy's relay places your chain (hooks/
 * useRelayPlacement.ts): the last point of your published chain its verifier
 * accepts, which is your head unless the relay stopped the chain short of it.
 * The relay admits by that point, so it is what counts here: a chain frozen
 * inside a region is inside it wherever its head has moved since, and a head
 * inside a region the chain was stopped short of is not (the owner's chain of
 * 2026-11-12: head in midwest, placed one cube outside).
 *
 * `here` is what the relay's discovery says holds that place (lib/
 * speakeasy.ts, hooks/useSpeakeasies.ts), longest region first; overlapping
 * ones are all listed. It is fed by SpeakeasyWatch (hud/SpeakeasyChip.tsx),
 * which runs for the whole app, so it is kept whatever is on screen.
 *
 * `active` is the one speakeasy you entered from the door chip's list: one at
 * a time, entering another switches to it, EXIT returns to normal cyberspace.
 * Its relay is the address discovery lists, wss://<relay host>/C/<region>,
 * which serves a named speakeasy too (a bought name also answers at /<name>).
 *
 * Decision 1 (ruled 12-12): your place leaving the region while it is active
 * returns you to normal cyberspace at once, quietly (the chip changes, no
 * modal), because the relay refuses you once you are placed outside. Going
 * LOCAL or logging out does the same: the relay no longer places you. The
 * region is checked against the place itself (inRegion, the shared /C/ prefix
 * rule), not against the last answer, so a failed or late discovery answer
 * never throws you out while you still stand inside.
 *
 * Kept in memory only: a reload starts in normal cyberspace.
 *
 * What reads it: activeSpeakeasy() outside React, useActiveSpeakeasy() in a
 * component. In this first step nothing else changes how ONOSENDAI works;
 * where events go and what is read (rules 3.1 and 3.3) and the red walls come
 * later, from the active speakeasy here.
 */

import { create } from 'zustand'
import { inRegion, speakeasyLabel, type Speakeasy } from '../lib/speakeasy'

/** The speakeasy you are inside, as the rest of ONOSENDAI reads it. */
export interface ActiveSpeakeasy {
  /** Its region: the /C/ prefix, 1 to 64 lowercase hex. */
  region: string
  /** The name bought for it, or null. */
  name: string | null
  /** Its relay: wss://relay.onosendai.tech/C/<region>, as discovery lists it. */
  relay: string
  /** What it is called on screen: the name, or the region shortened (speakeasyLabel). */
  label: string
}

export interface SpeakeasyModeState {
  /** Where the relay places your published chain while LIVE, or null: what `here` was worked out for. */
  place: string | null
  /** The speakeasies holding that place, longest region first. */
  here: Speakeasy[]
  /** The one you are inside, or null: normal cyberspace. */
  active: ActiveSpeakeasy | null
}

const NONE: Speakeasy[] = []

export const useSpeakeasyMode = create<SpeakeasyModeState>(() => ({ place: null, here: NONE, active: null }))

/** A speakeasy as the active one. */
export function toActive(s: Speakeasy): ActiveSpeakeasy {
  return { region: s.region, name: s.name, relay: s.url, label: speakeasyLabel(s) }
}

/** Whether the speakeasy still holds `place`: false once the place has left its region, or is gone. */
export function stillInside(active: Pick<ActiveSpeakeasy, 'region'>, place: string | null): boolean {
  return !!place && inRegion({ region: active.region }, place)
}

/**
 * Where the relay places you and what holds that place, from SpeakeasyWatch.
 * While a speakeasy is active and the place leaves its region (or there is
 * none), back to normal cyberspace (decision 1).
 */
export function setSpeakeasyHere(place: string | null, here: readonly Speakeasy[]): void {
  const s = useSpeakeasyMode.getState()
  const list = here.length ? [...here] : NONE
  const active = s.active && !stillInside(s.active, place) ? null : s.active
  const same = s.place === place && s.active === active && s.here.length === list.length && s.here.every((x, i) => x.url === list[i].url)
  if (!same) useSpeakeasyMode.setState({ place, here: list, active })
}

/**
 * Enter `s`: it becomes the one active speakeasy, in place of any other.
 * Refused (false) when it does not hold where the relay places you.
 */
export function enterSpeakeasy(s: Speakeasy): boolean {
  if (!stillInside(s, useSpeakeasyMode.getState().place)) return false
  const now = useSpeakeasyMode.getState().active
  if (now && now.relay === s.url) return true
  useSpeakeasyMode.setState({ active: toActive(s) })
  return true
}

/** EXIT: back to normal cyberspace. */
export function exitSpeakeasy(): void {
  if (useSpeakeasyMode.getState().active) useSpeakeasyMode.setState({ active: null })
}

/** The speakeasy you are inside, or null (normal cyberspace). For code outside React. */
export function activeSpeakeasy(): ActiveSpeakeasy | null {
  return useSpeakeasyMode.getState().active
}

/** The speakeasy you are inside, or null, for a component. */
export function useActiveSpeakeasy(): ActiveSpeakeasy | null {
  return useSpeakeasyMode((s) => s.active)
}
