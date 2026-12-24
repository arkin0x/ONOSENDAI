/**
 * useDiscovery.ts — scan for chalk near where you are looking.
 *
 * Spec §7.4: at a coordinate you scan heights, compute each region's lookup_id,
 * and ask the relay for encrypted content published under them. The keys come
 * from the region worker, off the frame; the relay query and the decryption
 * are here. What decrypts goes into the shard store and appears in the world.
 *
 * The scan re-runs when the anchor crosses into a new region, not on every
 * gibson: §7.5 says an aligned subtree of height h changes only when you cross
 * a boundary at that height, so a key stays valid until you do, and there is
 * nothing to recompute until then.
 *
 * A scan whose read was not whole (the canonical relay did not answer in time, or a bag's objects
 * did not all come) asks again while the view stays in the same cube, with backoff
 * (lib/readRetry.ts), and what a slow relay sends after the deadline is used when it lands: a view
 * that stays put (the tutorial card, a /C/ link, VIEW) no longer stays empty until a reload
 * (owner item #46, 2026-12-10).
 */

import { useEffect, useRef, useState } from 'react'
import { CYBERSPACE_RELAY, query, queryEach, relaySet, troubleOf } from '../lib/relay'
import { mergeAnswers, type RelayAnswer } from '../lib/relayOutcome'
import { READ_RETRY_SLOW_MS, inPlaceOf, lateWindowFor, retryDelay, withLate } from '../lib/readRetry'
import { ANSWER_FRESH_MS, askShared, forgetRegionAsks, sharedAsksFor } from '../lib/regionAsks'
import { HIDDEN_KIND, unbag, type Hidden } from '../lib/hidden'
import type { NostrEvent } from 'nostr-tools'
import { unbagRemembered } from '../lib/foundCache'
import { openInTurn, wantsAgain } from '../lib/placeRoom'
import { bagsToOpen } from '../lib/bagVersions'
import { hexToBytes } from '../lib/events'
import { MAX_COMPUTE_HEIGHT, useCyberspace } from '../store/useCyberspace'
import { useCeremony } from '../store/useCeremony'
import { SCAN_MAX_HEIGHT, useShards } from '../store/useShards'
import { tallyingResolver } from '../lib/references'
import { useSecrets, type CurrentKey } from '../store/useSecrets'
import { useTv } from '../store/useTv'
import type { RegionRequest, RegionResponse } from '../workers/region.worker'
import { guideBagsFor, onGuideBags } from '../tutorial/guideBags'
import { afterHop, frameBudget } from '../lib/hopStage'

/** The aligned base of a value at a height: what decides "same region". */
function base(v: bigint, h: number): bigint {
  return (v >> BigInt(h)) << BigInt(h)
}

export { ANSWER_FRESH_MS, askShared } from '../lib/regionAsks'

/**
 * The regions a scan should ask the relays about: those without an answer newer than ANSWER_FRESH_MS, and those where
 * something was left out that there may be room for now (lib/placeRoom.ts wantsAgain).
 */
export function regionsToAsk(lookupIds: Iterable<string>, answered: ReadonlyMap<string, number>, now: number, again: (lookupId: string) => boolean = wantsAgain): string[] {
  const out: string[] = []
  for (const id of lookupIds) {
    const at = answered.get(id)
    if (at === undefined || now - at >= ANSWER_FRESH_MS || again(id)) out.push(id)
  }
  return out
}

/** Let go of the answers older than ANSWER_FRESH_MS: they would be asked again anyway, and the map stays as small as the regions walked through lately. */
export function forgetStale(answered: Map<string, number>, now: number): void {
  for (const [id, at] of answered) if (now - at >= ANSWER_FRESH_MS) answered.delete(id)
}

/** A signature of which regions the current anchor sits in, all heights. */
function regionSignature(x: bigint, y: bigint, z: bigint): string {
  let sig = ''
  for (let h = 0; h <= SCAN_MAX_HEIGHT; h++) sig += `${base(x, h)},${base(y, h)},${base(z, h)};`
  return sig
}

export function useDiscovery(): void {
  const anchor = useCyberspace((s) => s.anchor)
  const plane = useCyberspace((s) => s.anchorPlane)
  const tvOn = useTv((s) => s.on)
  const worker = useRef<Worker | null>(null)
  const lastSig = useRef<string | null>(null)
  const reqId = useRef(0)
  // The next try of a scan whose read was not whole (lib/readRetry.ts): let go when a new scan starts, TV starts, or the hook goes.
  const retry = useRef<ReturnType<typeof setTimeout> | null>(null)
  // Stops hearing the scan under way, if one is: a new scan, TV, or the hook going.
  const unhear = useRef<(() => void) | null>(null)
  const stopHearing = (): void => { unhear.current?.(); unhear.current = null }
  const stopRetry = (): void => { if (retry.current !== null) { clearTimeout(retry.current); retry.current = null } }
  // When the relays last answered for each region you are in, and for which relays (regionsToAsk).
  // The questions asked lately, running or answered, that a scan shares rather than asks again, are kept in
  // lib/regionAsks.ts (askShared), and every reset here lets them go with the answers.
  const answered = useRef<{ relays: string; at: Map<string, number> }>({ relays: '', at: new Map() })
  // The tutorial guide's bags on this device (tutorial/guideBags.ts): when
  // they change, where you stand is scanned again, so a blue box staged
  // around you appears without a step.
  const [guideVersion, setGuideVersion] = useState(0)
  useEffect(() => onGuideBags(() => { lastSig.current = null; answered.current.at.clear(); forgetRegionAsks(); setGuideVersion((v) => v + 1) }), [])

  useEffect(() => {
    worker.current = new Worker(new URL('../workers/region.worker.ts', import.meta.url), { type: 'module' })
    return () => {
      stopHearing()
      worker.current?.terminate()
      worker.current = null
      // The scan below skips a region it has already asked about. A terminated
      // worker never answered, so the memory of having asked has to go with it,
      // or the next worker is never asked anything. In development React mounts
      // effects twice, which is exactly this: the first worker was killed
      // mid-scan and the second sat idle, so nothing was ever found.
      lastSig.current = null
      answered.current.at.clear()
      forgetRegionAsks()
      stopRetry()
      // A try still in flight belongs to no scan now: it files nothing and schedules no other.
      reqId.current++
      useShards.getState().setScanning(false)
    }
  }, [])

  useEffect(() => {
    // Cyberspace TV points the anchor at its shots, its bag boxes and the
    // middle of a hyperjump's line, none of them where an avatar stood at
    // that moment on tape, and a scan here would add messages and coins and
    // bags newer than the moment shown. TV scans for itself, where its
    // avatars stand and as of tape time (lib/tv/scan.ts; arkinox,
    // 2026-10-19). A scan cut off by TV starting never finishes, so it is
    // forgotten, as a terminated worker's is above: the view TV puts back is
    // scanned again.
    if (tvOn) {
      stopHearing()
      lastSig.current = null
      answered.current.at.clear()
      forgetRegionAsks()
      stopRetry()
      reqId.current++
      useShards.getState().setScanning(false)
      return
    }
    const sig = regionSignature(anchor.x, anchor.y, anchor.z)
    if (sig === lastSig.current) return
    lastSig.current = sig
    // A new cube: the last one's tries end here, and its scan is heard no more. Not before the check above: the anchor
    // set again on the same gibson (VIEW coming home after a hop) used to cut the scan there off, and nothing asked again.
    stopRetry()
    stopHearing()

    const id = ++reqId.current
    const w = worker.current
    if (!w) return

    // Collect this scan's keys, then query the relay once for all of them.
    const keys = new Map<string, string>() // lookupId -> keyHex
    const heights = new Map<string, number>() // lookupId -> the cube's height

    const onMessage = (e: MessageEvent<RegionResponse>): void => { void handle(e) }
    const handle = async (e: MessageEvent<RegionResponse>): Promise<void> => {
      const msg = e.data
      if (msg.id !== id) return
      if (msg.type === 'key') {
        keys.set(msg.key.lookupId, msg.key.keyHex)
        heights.set(msg.key.lookupId, msg.key.height)
        return
      }
      // One height this browser could not compute: the scan goes on with the rest.
      if (msg.type === 'skip') {
        console.warn(`[discovery] no key at height ${msg.height}:`, msg.message)
        return
      }
      if (msg.type === 'error') {
        // A scan that dies took SCANNING with it; leaving the tag lit forever
        // said the machine was still looking when it had stopped.
        w.removeEventListener('message', onMessage)
        useShards.getState().setScanning(false)
        console.warn('[discovery] region worker failed:', msg.message)
        return
      }
      if (msg.type !== 'done') return
      w.removeEventListener('message', onMessage)
      if (keys.size === 0) { useShards.getState().setScanning(false); return }

      // The chat needs these before the relay answers, and whether it answers:
      // an envelope said in one of these cubes opens with one of these keys.
      const current: Record<string, CurrentKey> = {}
      for (const [lookupId, keyHex] of keys) current[lookupId] = { keyHex, height: heights.get(lookupId) ?? 0 }
      useSecrets.getState().setCurrent(current)

      // Where you stand, as a scanned place, with these thirteen keys: only at
      // your own head. A camera view, someone you spectate, your own history
      // and a hyperspace transit all move the anchor too, and none of them is
      // somewhere you stood. In the plane you stand in, which at your head can
      // differ from the one the scene shows after a plane flip.
      const cs = useCyberspace.getState()
      if (cs.atHead()) {
        void useSecrets.getState().recordPlace(anchor, cs.headPlane, [...keys].map(([lookupId, keyHex]) => ({ lookupId, keyHex, height: heights.get(lookupId) ?? 0 })))
      }

      /**
       * Open these bags with this scan's keys: the finds, the regions that
       * opened something, and the bags that did not open with their key (not
       * current, so what an older version of one gave stays: lib/hidden.ts
       * BagUnreadable).
       */
      const openBags = async (events: readonly NostrEvent[], guideIds: ReadonlySet<string> = new Set()): Promise<{ found: Hidden[]; opened: string[]; unread: Set<string>; unsure: Set<string> }> => {
        const opened: string[] = []
        const unread = new Set<string>()
        // The regions with a bag missing objects that a relay did not send in time (lib/references.ts tallyingResolver).
        const unsure = new Set<string>()
        // A frame between bags whenever the opening has held the thread for
        // 8 ms, so a full region never stalls the view while it opens.
        const pause = frameBudget()
        // The bags read, and what was shown of some of them early (Turn inline).
        const read = new Set<string>()
        const early = new Set<string>()
        const shown = new Set(Object.values(useShards.getState().discovered ?? {}).map((h) => `${h.author}:${h.lookupId}`))
        const regionOf = (ev: NostrEvent): string | undefined => ev.tags.find((t) => t[0] === 'd')?.[1]
        // Yours first, then those of people you follow, then the smallest cube; what each came to, in the order they came.
        const found = await openInTurn(events, (ev) => ({ author: ev.pubkey, height: heights.get(regionOf(ev) ?? '') ?? 0, trusted: guideIds.has(ev.id) }), async (ev, turn): Promise<Hidden[] | null> => {
          await pause()
          // A scan superseded while it opens its list stops opening it: the
          // newer one is opening the same bags, and its finds are the ones
          // kept. What already opened still holds its keys, below.
          if (id !== reqId.current) return null
          const region = regionOf(ev)
          const keyHex = region ? keys.get(region) : undefined
          if (!keyHex || !region) return null
          // One envelope holds a bag; unbag flattens it to items.
          // A reference without its own point is drawn at the base of this region.
          // The height is the key's own, so a bag whose hider left `h` off
          // (spec §8.6, arkinox 2026-10-01) is read at its true size.
          const height = heights.get(region) ?? 0
          const h = BigInt(height)
          const origin = { at: { x: (anchor.x >> h) << h, y: (anchor.y >> h) << h, z: (anchor.z >> h) << h }, plane }
          // A bag met for the first time shows what stands in it at once, before the objects it refers to are here.
          if (!shown.has(`${ev.pubkey}:${region}`)) {
            turn.inline = (items) => {
              if (id !== reqId.current) return
              const fresh = useShards.getState().freshOf(items)
              useShards.getState().addDiscovered(items)
              useCeremony.getState().mark(fresh)
              for (const h of items) early.add(h.eventId)
            }
          }
          let items: Hidden[]
          const tally = { unsure: 0 }
          const resolve = tallyingResolver(tally)
          try {
            // A tutorial guide's bag is opened and forgotten: never kept in
            // the found bags, which outlive the tutorial and ask relays about
            // their authors (lib/foundCache.ts).
            items = guideIds.has(ev.id) ? await unbag(ev, hexToBytes(keyHex), resolve, origin, height, { references: 0, turn }) : await unbagRemembered(ev, hexToBytes(keyHex), resolve, origin, height, turn)
          } catch {
            // What its first turn came to stands, if there was one.
            if (!read.has(ev.id)) unread.add(ev.id)
            return null
          }
          // Left out in its first turn, and read in its second (openInTurn): read.
          unread.delete(ev.id)
          read.add(ev.id)
          if (tally.unsure > 0) unsure.add(region)
          if (items.length > 0) opened.push(region)
          return items
        })
        const finds = found.flatMap((items) => items ?? [])
        // Shown early, and in the end another copy of the same item stands for it (lib/hidden.ts firstOfEach).
        if (early.size > 0 && id === reqId.current) {
          for (const h of finds) early.delete(h.eventId)
          if (early.size > 0) useShards.getState().dropFinds((h) => early.has(h.eventId))
        }
        return { found: finds, opened, unread, unsure }
      }

      /*
       * Which keys are worth keeping.
       *
       * Every position is inside thirteen cubes, and this machine computes all
       * thirteen every time you cross into a new one, so holding them all made
       * the Secrets list a record of where the camera had been. Worse, the scan
       * runs at the anchor, and the anchor follows exploring, spectating and
       * the free view: regions were being marked as yours because you had
       * looked at them.
       *
       * A key is kept when it opened something. That is the one that means
       * anything: it says there is something here and you can read it. The
       * rest cost milliseconds to compute again the moment you stand there,
       * and the place you stood keeps them for RESCAN ALL.
       *
       * Wherever the anchor is (arkinox, 2026-10-04): a key that opened
       * something while you spectate, explore your history or look around is
       * as real as one found at your head. What it cannot be is a place, and
       * places are only recorded at your head, above.
       */
      const holdOpened = (opened: readonly string[]): void => {
        if (opened.length === 0) return
        const now = Math.floor(Date.now() / 1000)
        useSecrets.getState().hold(opened.map((region) => ({
          lookupId: region,
          keyHex: keys.get(region)!,
          height: heights.get(region) ?? 0,
          base: {
            x: String(base(anchor.x, heights.get(region) ?? 0)),
            y: String(base(anchor.y, heights.get(region) ?? 0)),
            z: String(base(anchor.z, heights.get(region) ?? 0)),
          },
          plane,
          source: 'scan' as const,
          at: now,
        })))
      }

      // The tutorial guide's bags here (tutorial/guideBags.ts; first-arrival
      // tutorial design, D1), opened at once, as if a relay had sent them:
      // a slow relay must not keep a newcomer's chest away. Filed now and
      // again with the relays' answer below, where they join it after the
      // relays' own checks: never asked about, never sent anywhere.
      const guided = guideBagsFor(keys.keys())
      const guideIds = new Set(guided.map((g) => g.id))
      if (guided.length > 0) {
        const early = await openBags(guided, guideIds)
        if (id !== reqId.current) return
        holdOpened(early.opened)
        const fresh = useShards.getState().freshOf(early.found)
        // A guide bag staged again (RESTART) replaces what the one before it gave.
        useShards.getState().dropStale(guided, [], early.found)
        useShards.getState().addDiscovered(early.found)
        useCeremony.getState().mark(fresh)
      }

      // Another set of relays, or another identity, has had no answer yet.
      const relaysNow = (): string => `${useCyberspace.getState().identity?.pubkey ?? ''}|${relaySet().join(',')}`
      const relays = relaysNow()
      if (answered.current.relays !== relays) answered.current = { relays, at: new Map() }
      // A region left keeps its answer until it goes stale, as one stayed in
      // does: walking to and fro across a cube's side asked the relays again
      // at every crossing, and every relay sent the same bags back (owner's
      // phone diag, 2026-11-22). Only stale answers are let go.
      forgetStale(answered.current.at, Date.now())

      /**
       * File one answer to a question about `asking`: open the bags, put what they hold in the
       * world, and mark as answered the regions it answered whole. Whether the whole question was
       * answered: the canonical relay answered (relay.ts troubleOf), and no bag is missing objects
       * a relay did not send in time. A superseded scan files nothing, and counts as done.
       */
      const fileAnswers = async (asking: readonly string[], answers: RelayAnswer[], heard: boolean, atOf: ReadonlyMap<string, number>, askedAt: number): Promise<boolean> => {
        const askingSet = new Set(asking)
        const sent = mergeAnswers(answers).filter((e) => askingSet.has(e.tags.find((t) => t[0] === 'd')?.[1] ?? ''))
        // Only an answer from the canonical relay counts as an answer (relay.ts
        // troubleOf): one it did not give (down, slow, waiting on the signer)
        // is asked again, below and at the next step.
        if (id !== reqId.current) return true
        // One version per bag, the newest, none its author deleted: relays hold
        // different versions, and opening all of them drew what a DELETE took
        // out (lib/bagVersions.ts; arkinox, 2026-11-03).
        const { bags: relayBags, deletions } = await bagsToOpen(sent, query, useShards.getState().scanAddresses([...asking]))
        if (id !== reqId.current) return true
        const events = guided.length > 0 ? [...relayBags, ...guided] : relayBags
        const { found, opened, unread, unsure } = await openBags(events, guideIds)
        holdOpened(opened)
        if (id !== reqId.current) return true
        // Asked before addDiscovered, which records these as seen.
        const fresh = useShards.getState().freshOf(found)
        useShards.getState().dropStale(unread.size > 0 ? events.filter((e) => !unread.has(e.id)) : events, deletions, found)
        useShards.getState().addDiscovered(found)
        useShards.getState().honorRetractions(asking, events, deletions)
        useShards.getState().setScanning(false)
        // Answered: not asked again while you stay in them, for a while. A
        // region with a bag missing objects is asked again (lib/references.ts
        // keeps what did come, so only the missing ones are fetched).
        if (heard) for (const k of asking) if (!unsure.has(k)) answered.current.at.set(k, atOf.get(k) ?? askedAt)
        // The ceremony: only for what this scan opened for the first time.
        useCeremony.getState().mark(fresh)
        return heard && unsure.size === 0
      }

      // Filings in order, one at a time: a late answer that lands while a try is still opening its
      // bags is filed after it, so the two never interleave their writes.
      let filing: Promise<unknown> = Promise.resolve()
      const inTurn = <T,>(run: () => Promise<T>): Promise<T> => {
        const next = filing.then(run, run)
        filing = next.catch(() => undefined)
        return next
      }

      /** The next try, `ms` from now, after `failures` tries in a row that were not whole. Not while the tab is hidden: then only a slow look. */
      const scheduleTry = (failures: number, ms: number): void => {
        stopRetry()
        retry.current = setTimeout(() => {
          retry.current = null
          if (id !== reqId.current) return
          if (typeof document !== 'undefined' && document.visibilityState === 'hidden') { scheduleTry(failures, READ_RETRY_SLOW_MS[0]); return }
          void tryAsk(failures).catch((err: unknown) => { console.warn('[discovery] a retry failed:', err) })
        }, ms)
      }

      // What this scan stands on across its tries: the first try's answers from every relay, each
      // retry's answer from the canonical relay in place of that relay's (inPlaceOf), and late ones
      // in place of the answers they complete (withLate).
      let standing: RelayAnswer[] = []
      // The last try heard the canonical relay, and only objects by reference were missing: the
      // next opens the same bags again (lib/references.ts fetches just the missing objects), with
      // nothing downloaded again.
      let reopen = false

      /**
       * One try: ask about the regions in view that have no answer lately (regionsToAsk), file
       * what comes, and when that was not whole, try again after retryDelay while this scan stands
       * (the canonical relay alone, lib/readRetry.ts), until the schedule runs out.
       * A relay that runs out of time is listened to until the next try would start
       * (lateWindowFor), and what it sends then is filed with the rest when it lands.
       */
      const tryAsk = async (failures: number): Promise<void> => {
        // Another identity or set of relays since: the next scan asks for those.
        if (id !== reqId.current || (failures > 0 && relaysNow() !== relays)) return
        // Only the regions not answered lately (regionsToAsk): the rest are on
        // screen already, as the last answer for them left them. Another set of
        // relays, or another identity, has had no answer yet.
        forgetStale(answered.current.at, Date.now())
        const asking = regionsToAsk(keys.keys(), answered.current.at, Date.now())
        if (asking.length === 0) {
          if (id === reqId.current) useShards.getState().setScanning(false)
          return
        }
        const askedAt = Date.now()
        let asked = false
        let done = false
        const lateOnes: RelayAnswer[] = []
        // Heard once every answer of the canonical relay's is in (troubleOf, one answer at a time).
        const heardNow = (): boolean => standing.every((x) => troubleOf([x]) === null)
        const fileLate = (a: RelayAnswer): Promise<void> => inTurn(async () => {
          if (done || id !== reqId.current) return
          standing = withLate(standing, a)
          if (await fileAnswers(asking, standing, heardNow(), new Map(), askedAt)) { done = true; stopRetry() }
        })
        const onLate = (a: RelayAnswer | null): void => {
          if (!a || done || id !== reqId.current) return
          // Before this try's own answer is in, it waits for it; after, it is filed now.
          if (asked) void fileLate(a)
          else lateOnes.push(a)
        }
        const late = { ms: lateWindowFor(failures), onLate }
        let heard: boolean
        let atOf: ReadonlyMap<string, number> = new Map()
        if (failures === 0) {
          // A superseded scan must not write stale finds. A question still running for one of these regions, or
          // answered lately, is shared, not asked again (askShared); a shared answer may hold other regions' bags too.
          const shared = await askShared(sharedAsksFor(relays), asking, (ids) => queryEach({ kinds: [HIDDEN_KIND], '#d': ids }, undefined, { late }), askedAt)
          if (id !== reqId.current) return
          standing = shared.answers
          heard = shared.heard
          atOf = shared.atOf
        } else if (reopen) {
          heard = heardNow()
        } else {
          // A retry asks the canonical relay alone: its answer alone decides whether the read was
          // whole (troubleOf), and every other relay's bags were filed from the first try. One that
          // is down or refusing is not sent every bag again by every relay (review of #1222).
          const canon = await queryEach({ kinds: [HIDDEN_KIND], '#d': asking }, undefined, { only: [CYBERSPACE_RELAY], late })
          if (id !== reqId.current) return
          for (const a of canon) standing = inPlaceOf(standing, a)
          heard = heardNow()
        }
        asked = true
        const whole = await inTurn(() => fileAnswers(asking, standing, heard, atOf, askedAt))
        if (whole) { done = true; return }
        reopen = heard
        for (const a of lateOnes.splice(0)) void fileLate(a)
        if (id !== reqId.current) return
        // Not whole: asked again while this scan stands (a late answer that makes it whole stops
        // this), until the schedule runs out; then not until the view moves.
        await filing
        const wait = retryDelay(failures + 1)
        if (!done && id === reqId.current && wait !== null) scheduleTry(failures + 1, wait)
      }

      await tryAsk(0)
    }

    const request: RegionRequest = {
      id,
      x: anchor.x.toString(),
      y: anchor.y.toString(),
      z: anchor.z.toString(),
      heights: Array.from({ length: SCAN_MAX_HEIGHT + 1 }, (_, h) => h),
      maxComputeHeight: MAX_COMPUTE_HEIGHT,
    }
    // After your own hop, the scan starts once the avatar has arrived
    // (lib/hopStage.ts): what it finds, the tutorial's chest among them,
    // appears after the glide instead of stalling the frames it is drawn in
    // (owner, 2026-11-12). Any other move of the anchor scans at once. A scan
    // superseded or stopped while it waited never starts.
    afterHop(() => {
      if (id !== reqId.current || worker.current !== w) return
      useShards.getState().setScanning(true)
      w.addEventListener('message', onMessage)
      unhear.current = () => w.removeEventListener('message', onMessage)
      w.postMessage(request)
    })
  }, [anchor, tvOn, guideVersion])
}
