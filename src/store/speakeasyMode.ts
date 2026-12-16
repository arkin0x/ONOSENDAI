/**
 * speakeasyMode.ts - SPEAKEASY MODE: the speakeasies your chain head stands
 * in, and the one you chose to be inside (owner, 2026-12-12; ruled 12-12).
 *
 * `here` is what the relay's discovery says holds your published head (lib/
 * speakeasy.ts, hooks/useSpeakeasies.ts), longest region first; overlapping
 * ones are all listed. It is fed by the red door chip's loop (hud/
 * SpeakeasyChip.tsx useSpeakeasyLoop), which runs for the whole app, so it is
 * kept whatever is on screen.
 *
 * `active` is the one speakeasy you entered from the door chip's list: one at
 * a time, entering another switches to it, EXIT returns to normal cyberspace.
 * Its relay is the address discovery lists, wss://<relay host>/C/<region>,
 * which serves a named speakeasy too (a bought name also answers at /<name>).
 *
 * Decision 1 (ruled 12-12): your head leaving the region while it is active
 * returns you to normal cyberspace at once, quietly (the chip changes, no
 * modal), because the relay refuses you once your head is outside. Going
 * LOCAL or logging out does the same: the relay no longer sees a head of
 * yours. The region is checked against the head itself (inRegion, the shared
 * /C/ prefix rule), not against the last answer, so a failed or late
 * discovery answer never throws you out while you still stand inside.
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
  /** Your published head while LIVE, or null: what `here` was worked out for. */
  head: string | null
  /** The speakeasies holding your head, longest region first. */
  here: Speakeasy[]
  /** The one you are inside, or null: normal cyberspace. */
  active: ActiveSpeakeasy | null
}

const NONE: Speakeasy[] = []

export const useSpeakeasyMode = create<SpeakeasyModeState>(() => ({ head: null, here: NONE, active: null }))

/** A speakeasy as the active one. */
export function toActive(s: Speakeasy): ActiveSpeakeasy {
  return { region: s.region, name: s.name, relay: s.url, label: speakeasyLabel(s) }
}

/** Whether the active speakeasy still holds `head`: false once the head has left its region, or is gone. */
export function stillInside(active: Pick<ActiveSpeakeasy, 'region'>, head: string | null): boolean {
  return !!head && inRegion({ region: active.region }, head)
}

/**
 * Where your head is and what holds it, from the loop. While a speakeasy is
 * active and the head leaves its region (or there is no head), back to normal
 * cyberspace (decision 1).
 */
export function setSpeakeasyHere(head: string | null, here: readonly Speakeasy[]): void {
  const s = useSpeakeasyMode.getState()
  const list = here.length ? [...here] : NONE
  const active = s.active && !stillInside(s.active, head) ? null : s.active
  const same = s.head === head && s.active === active && s.here.length === list.length && s.here.every((x, i) => x.url === list[i].url)
  if (!same) useSpeakeasyMode.setState({ head, here: list, active })
}

/**
 * Enter `s`: it becomes the one active speakeasy, in place of any other.
 * Refused (false) when it does not hold your head.
 */
export function enterSpeakeasy(s: Speakeasy): boolean {
  if (!stillInside(s, useSpeakeasyMode.getState().head)) return false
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
