/**
 * comeBack.ts: what made room for something nearer (lib/placeRoom.ts) stands
 * again once it is within what is drawn, without a step: when you zoom out,
 * sit down in a ship, or come nearer without entering its cube. The nearest
 * first; where there is no room for all, the farthest stay away.
 *
 * The relays are asked again, for an object may have changed since. A bag no
 * relay sends is opened as this device kept it (store/useFound.ts), and asked
 * for again later (RETRY_MS, doubling) when a relay did not answer.
 *
 * Not while Cyberspace TV is on, which points the view at its shots.
 */

import { BagLeftOut, HIDDEN_KIND, entryKey, type Hidden, type RegionOrigin, type ResolveReference } from '../lib/hidden'
import { hexToBytes, type NostrEvent } from '../lib/events'
import { bagsToOpen } from '../lib/bagVersions'
import { unbagRemembered } from '../lib/foundCache'
import { afterHop, frameBudget } from '../lib/hopStage'
import { backInSight, triedAgain, type BackInSight } from '../lib/placeRoom'
import { resolveReference } from '../lib/references'
import { query } from '../lib/relay'
import { RESCAN_BATCH, RESCAN_PARALLEL, askAll, askRelays, limited } from '../lib/secrets/rescan'
import { useDrawReach } from '../scene/buildZoom'
import { useCeremony } from './useCeremony'
import { useCyberspace } from './useCyberspace'
import { savedBag } from './useFound'
import { useSecrets } from './useSecrets'
import { useShards } from './useShards'
import { useTv } from './useTv'

/** The view is looked at again this long after it changed, and no more often: a zoom passes many steps. */
export const LOOK_MS = 400
/** A relay that did not answer is asked again after this, twice as long each time, RETRY_MAX_MS at most. */
export const RETRY_MS = 15_000
export const RETRY_MAX_MS = 10 * 60_000

const addressOf = (b: BackInSight): string => `${b.author}:${b.lookupId}`
/** When a bag a relay did not answer about is asked for again, by address. */
const waits = new Map<string, { until: number; ms: number }>()
let timer: ReturnType<typeof setTimeout> | null = null
let timerAt = 0
let running: Promise<void> | null = null

/** What is within reach again and may be asked for now. */
function due(): BackInSight[] {
  if (useTv.getState().on) return []
  const now = Date.now()
  return backInSight().filter((b) => !((waits.get(addressOf(b))?.until ?? 0) > now))
}

/** Look again when the first wait of a bag still within reach is over; not for one out of sight, which a step or a zoom looks at. */
function lookAfterWait(): void {
  if (waits.size === 0 || useTv.getState().on) return
  const now = Date.now()
  const next = backInSight().map((b) => waits.get(addressOf(b))?.until ?? 0).filter((t) => t > now)
  if (next.length > 0) look(Math.max(LOOK_MS, Math.min(...next) - now))
}

/** Look again in `ms`, or sooner when that was asked for already. */
function look(ms = LOOK_MS): void {
  const at = Date.now() + ms
  if (timer !== null) { if (timerAt <= at) return; clearTimeout(timer) }
  timerAt = at
  timer = setTimeout(() => {
    timer = null
    if (due().length > 0) afterHop(() => { void comeBack() })
    // Nothing yet: this look may have taken the place of one for a wait.
    else lookAfterWait()
  }, ms)
}

/** Read again all that is within reach and was let go; joins a run under way. */
export function comeBack(): Promise<void> {
  running ??= run().catch((err: unknown) => { console.warn('[comeBack] not read again:', err) }).finally(() => {
    running = null
    // Come within reach while the last of it was read; or waiting for a relay.
    if (due().length > 0) look()
    else lookAfterWait()
  })
  return running
}

async function run(): Promise<void> {
  const me = useCyberspace.getState().identity.pubkey
  const same = (): boolean => useCyberspace.getState().identity.pubkey === me && !useTv.getState().on
  const ask = limited(RESCAN_PARALLEL, askRelays)
  // Each bag once a run: what comes of it says whether it is asked for again.
  const done = new Set<string>()
  for (;;) {
    const some = due().filter((b) => !done.has(addressOf(b))).slice(0, RESCAN_BATCH)
    if (some.length === 0 || !same()) return
    for (const b of some) done.add(addressOf(b))
    const got = await askAll([...new Set(some.map((b) => b.lookupId))], ask)
    if (!same()) return
    const kept = some.flatMap((b) => savedBag(b.author, b.lookupId)?.outer ?? [])
    const { bags, deletions } = await bagsToOpen([...got.events, ...kept], query, some.map((b) => `${HIDDEN_KIND}:${addressOf(b)}`))
    if (!same()) return
    const byAddress = new Map(bags.map((ev) => [`${ev.pubkey}:${ev.tags.find((t) => t[0] === 'd')?.[1] ?? ''}`, ev]))
    const pause = frameBudget()
    for (const b of some) {
      await pause()
      if (!same()) return
      const ev = byAddress.get(addressOf(b))
      const saved = savedBag(b.author, b.lookupId)
      const keyHex = saved?.keyHex ?? useSecrets.getState().keys[b.lookupId]?.keyHex
      // Gone out of sight again meanwhile: another time.
      if (!backInSight().some((x) => addressOf(x) === addressOf(b))) continue
      const items = ev && keyHex ? await openAgain(ev, keyHex, b, saved?.refs ?? {}) : null
      if (!same()) return
      if (items) {
        const fresh = useShards.getState().freshOf(items)
        useShards.getState().dropStale([ev!], deletions, items)
        useShards.getState().addDiscovered(items, saved?.watched ? { watched: true } : undefined)
        useCeremony.getState().mark(fresh)
      }
      const whole = got.skipped.length === 0 || !backInSight().some((x) => addressOf(x) === addressOf(b))
      if (whole) { waits.delete(addressOf(b)); triedAgain(b.author, b.lookupId); continue }
      const ms = Math.min(RETRY_MAX_MS, (waits.get(addressOf(b))?.ms ?? RETRY_MS / 2) * 2)
      waits.set(addressOf(b), { until: Date.now() + ms, ms })
    }
    useShards.getState().dropStale([], deletions, [])
  }
}

/** The bag opened again, each object as the relays have it now, or as it was kept here when none sends it; null when there is no room for it, or it does not open. */
async function openAgain(ev: NostrEvent, keyHex: string, b: BackInSight, refs: Readonly<Record<string, NostrEvent>>): Promise<Hidden[] | null> {
  const resolve: ResolveReference = async (ref, arrivals) => await resolveReference(ref, arrivals).catch(() => null) ?? (arrivals?.spent ? null : refs[entryKey(ref)] ?? null)
  const origin: RegionOrigin = { at: b.at, plane: b.plane as RegionOrigin['plane'] }
  try { return await unbagRemembered(ev, hexToBytes(keyHex), resolve, origin, b.height) } catch (err) {
    if (!(err instanceof BagLeftOut)) console.warn('[comeBack] a bag did not open again')
    return null
  }
}

let watching = false
/** Look whenever the view reaches further, you zoom out or move, or Cyberspace TV goes off. */
export function watchComeBack(): void {
  if (watching) return
  watching = true
  useDrawReach.subscribe((s, was) => { if (s.reach > was.reach) look() })
  useTv.subscribe((s, was) => { if (was.on && !s.on) look() })
  useCyberspace.subscribe((s, was) => { if (s.scaleExp > was.scaleExp || s.anchor !== was.anchor) look() })
}

/** For tests: forget every wait. */
export function resetComeBackForTests(): void {
  if (timer !== null) clearTimeout(timer)
  timer = null
  waits.clear()
}
