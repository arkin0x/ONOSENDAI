/**
 * switch.ts - whether wild gravity wells are here, and whether this origin is a sandbox.
 *
 * ON for everyone (coordinator's ruling, 2026-12-26, after 2.46.0): on the live site and on every preview, with normal
 * sending, as any walk. `?wildwells=0` turns them off on this device (kept; `?wildwells=1` puts them back), on any host.
 * WILD_WELLS_LIVE is the one switch that takes them away from everyone again ("becalm").
 *
 * The sandbox stays the preview switch alone: a preview build, localhost or a dev server opened with `?wildwells=1`
 * is a sandbox for good (wildSandbox): nothing is sent from that origin, until its site data is cleared. The live
 * site never reads the sandbox switch or its stored mark.
 *
 * Read once, as the page loads: a session is all one or all the other.
 */

import { previewHost } from '../blueprint/devGrant'
import { shipAsked } from '../ships/shipGrant'
import { wellBuildOn } from '../wellGrid/switch'

/**
 * "becalm": false takes wild wells away from everyone (the live site and previews alike); a preview opened with
 * `?wildwells=1` still has them, in its sandbox.
 */
export const WILD_WELLS_LIVE = true

/** The preview's sandbox switch: set by `?wildwells=1` on a preview, taken away by `?wildwells=0`. */
const KEY = 'onosendai:wild-wells'
/** Wild wells off on this device (`?wildwells=0`, any host), until `?wildwells=1`. */
export const OFF_KEY = 'onosendai:wild-wells-off'

/**
 * Tests start with wild wells off unless a test turns them on (src/test/wildWellsOff.ts), as fluid WALK starts off: a
 * global, so the setup file loads none of the app's modules.
 */
const liveDefault = (): boolean => (globalThis as { __ONOSENDAI_WILD_DEFAULT__?: boolean }).__ONOSENDAI_WILD_DEFAULT__ ?? true
/**
 * Set the first time the switch is on in this origin, and never taken away by the app: only clearing the site's data
 * does. Kept twice, in storage and in a cookie, each put back from the other as the page loads, so losing either one
 * alone (a key removed by hand, a store emptied on its own) never opens the sends while the moves played here are
 * still kept here. Clearing the site's data takes both, and those moves with them.
 */
export const SANDBOX_KEY = 'onosendai:wild-sandbox'
export const SANDBOX_COOKIE = 'onosendai_wild_sandbox'
const COOKIE_SET = `${SANDBOX_COOKIE}=1; max-age=315360000; path=/; SameSite=Strict`
const cookieSays = (): boolean => { try { return document.cookie.split(';').some((c) => c.trim() === `${SANDBOX_COOKIE}=1`) } catch { return false } }
const keepCookie = (): void => { try { document.cookie = COOKIE_SET } catch { /* no cookies */ } }
let on = false
let sandboxed = false
let near = false

/** The switch and the sandbox as the page asks them, read once as it loads (and again by tests). */
export function readWildSwitch(): void {
  on = false
  sandboxed = false
  near = false
  if (typeof window === 'undefined') return
  let asked: boolean | null = null
  try { asked = shipAsked(new URLSearchParams(location.search).get('wildwells')) } catch { /* no location */ }
  // This device's own off, on any host.
  try {
    if (asked === false) localStorage.setItem(OFF_KEY, '1')
    else if (asked === true) localStorage.removeItem(OFF_KEY)
  } catch { /* no storage */ }
  let off = false
  try { off = localStorage.getItem(OFF_KEY) === '1' } catch { /* no storage: not off */ }
  const live = WILD_WELLS_LIVE && liveDefault() && !off
  if (!previewHost()) { on = live; return }
  // Asked for this page load only: never kept.
  try { near = new URLSearchParams(location.search).get('wildnear') === '1' } catch { /* no location */ }
  let switched = false
  try {
    if (asked === true) localStorage.setItem(KEY, '1')
    else if (asked === false) localStorage.removeItem(KEY)
    switched = localStorage.getItem(KEY) === '1'
  } catch { /* no location or no storage: the sandbox switch off */ }
  on = switched || live
  let stored = false
  try { stored = localStorage.getItem(SANDBOX_KEY) === '1' } catch { /* no storage */ }
  // The well building sandbox (`?wellbuild=1`, lib/wellGrid/switch.ts) makes the origin a sandbox too: nothing sent.
  sandboxed = switched || stored || cookieSays() || wellBuildOn()
  if (!sandboxed) return
  // Each copy put back from the other.
  try { if (!stored) localStorage.setItem(SANDBOX_KEY, '1') } catch { /* no storage: the cookie holds it */ }
  if (!cookieSays()) keepCookie()
}
readWildSwitch()

/** A test's own answer, whatever the host (null: as the page asked). */
let forced: boolean | null = null

/** Whether wild wells are here: for everyone, unless this device turned them off or WILD_WELLS_LIVE is false. */
export const wildWellsOn = (): boolean => forced ?? on

/** For tests: the switch as given, on any host (null: as the page asked). */
export function setWildWellsSwitchForTest(v: boolean | null): void { forced = v }

let sandboxForced: boolean | null = null
/** For tests: the sandbox as given, on any host (null: as the switch and the origin say). */
export function setWildSandboxForTest(v: boolean | null): void { sandboxForced = v }

/**
 * A sandbox (coordinator's ruling, 2026-12-26): once the switch has been on in an origin (a preview's own address,
 * localhost, a dev server), nothing of any kind from that origin goes to a relay or a Blossom server, in that session
 * or any later one, switch or no switch, until the site's data is cleared. Its own stores are its own (an origin's
 * storage is never another's), so what it played is never anyone else's and never reaches the relays. Each place a
 * send leaves this device asks this first and quietly sends nothing (lib/relay.ts publishOnce and publishLight,
 * lib/anonRelay.ts anonPublish, lib/blossom.ts uploadBlob). Reads, the remote signer's own traffic and relay sign-in
 * are not sends and go on as ever. Never on the production host: it never reads the switch, and never asks the stored
 * mark either.
 */
export const wildSandbox = (): boolean => sandboxForced ?? (forced === true || (sandboxed && previewHost()))

let nearForced: boolean | null = null
/** For tests: `?wildnear=1` as given, on any host (null: as the page asked). */
export function setWildNearForTest(v: boolean | null): void { nearForced = v }

/**
 * `?wildnear=1` (coordinator's ruling, 2026-12-26: the owner has about an hour a day): one small wild well planted a
 * short way ahead of you for this page load, a copy of the nearest real one (store/useWildWells.ts). Only where the
 * wild wells are on and the origin is already a sandbox, so it can never touch what is sent; never on production.
 */
export const wildNearOn = (): boolean => nearForced ?? (near && wildWellsOn() && wildSandbox())

/** Why a send was not made: never shown, only kept where a send's answer is kept. */
export const SANDBOX_REASON = 'not sent: this session is a sandbox'
