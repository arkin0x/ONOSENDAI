/**
 * fastVerify.ts - NIP-01 id and signature checks through libsecp256k1 in
 * WebAssembly (nostr-wasm), for the signature worker (workers/sig.worker.ts).
 *
 * A chain catch-up checks every event it receives (spec §8.7.3: authentic
 * events only), and on a phone noble's pure-JS Schnorr check took about 15 s
 * per 2,000 moves (owner's chain, 2026-11-29). The wasm check is about 4.6
 * times faster. It checks exactly what noble's does, never less:
 *
 * | Step | noble (nostr-tools verifyEvent) | here |
 * |---|---|---|
 * | shape | validateEvent (types, a lowercase 64-hex pubkey) | the same validateEvent, plus a lowercase 64-hex id and a 128-hex sig |
 * | id | the NIP-01 serialization hashed, compared to `id` | the same serialization hashed in wasm, compared byte for byte |
 * | signature | BIP-340 over the id with the pubkey | BIP-340 in libsecp256k1 |
 *
 * The id and sig shapes are checked first because nostr-wasm reads hex
 * loosely: a short sig leaves the previous event's bytes in its scratch
 * space, and an uppercase id would pass a byte compare that noble's string
 * compare fails. Where the wasm cannot load (no WebAssembly, a failed
 * compile), noble checks instead: never a skipped check.
 */

import { finalizeEvent, validateEvent, verifyEvent as nobleVerify, type VerifiedEvent } from 'nostr-tools/pure'
import type { EventTemplate, NostrEvent } from './events'
import { LIVE_KIND } from './live/tuning'

interface WasmNostr { verifyEvent: (e: NostrEvent) => void; finalizeEvent?: (e: NostrEvent, secret: Uint8Array) => void }

const HEX64 = /^[0-9a-f]{64}$/
const SIG = /^[0-9a-f]{128}$/i

let loading: Promise<WasmNostr | null> | null = null
let wasm: WasmNostr | null = null

/** Injected for tests: how the wasm is loaded. */
export const fastVerifyDeps = {
  load: async (): Promise<WasmNostr> => {
    const { initNostrWasm } = await import('nostr-wasm')
    return await initNostrWasm() as unknown as WasmNostr
  },
}

/** Start loading the wasm, once; resolves to it, or null where it cannot load (noble then). Never rejects. */
export function loadFastVerify(): Promise<WasmNostr | null> {
  loading ??= fastVerifyDeps.load().then((w) => { wasm = w; return w }, () => null)
  return loading
}

/** Whether the wasm check is in use (loaded). */
export function fastVerifyReady(): boolean {
  return wasm !== null
}

/** noble's check, which never throws. */
export function nobleHolds(e: NostrEvent): boolean {
  try { return nobleVerify({ ...e } as unknown as VerifiedEvent) } catch { return false }
}

/** The wasm check, given the loaded wasm. Never throws. */
export function wasmHolds(w: WasmNostr, e: NostrEvent): boolean {
  try {
    if (!validateEvent(e) || typeof e.id !== 'string' || !HEX64.test(e.id) || typeof e.sig !== 'string' || !SIG.test(e.sig)) return false
    w.verifyEvent(e)
    return true
  } catch {
    return false
  }
}

/** An event's id and signature, through the wasm once it is loaded and through noble until then (or for good, where it cannot load). */
export function verifyFast(e: NostrEvent): boolean {
  return wasm ? wasmHolds(wasm, e) : nobleHolds(e)
}

/**
 * An event signed by a throwaway key of this device's own, through the wasm
 * once it is loaded: live movement (lib/live/link.ts) signs one a second while
 * you walk, which in pure JS is a dropped frame each time on a phone. Never
 * the identity's key: that one is its signer's alone (signEvent), which is
 * also where the client tag is added. A live message has none: its one tag is
 * its room, so that it says nothing else on the outside. Any other kind is
 * refused, so nothing is signed around that tag here.
 */
export function signFast(t: EventTemplate, secret: Uint8Array): NostrEvent {
  if (t.kind !== LIVE_KIND) throw new Error('signFast signs live messages only')
  if (wasm?.finalizeEvent) {
    try {
      const e: NostrEvent = { kind: t.kind, created_at: t.created_at, tags: t.tags, content: t.content, id: '', pubkey: '', sig: '' }
      wasm.finalizeEvent(e, secret)
      return e
    } catch { /* noble signs it */ }
  }
  return finalizeEvent(t as never, secret) as unknown as NostrEvent
}

/** For tests: forget the loaded wasm. */
export function resetFastVerify(): void {
  loading = null
  wasm = null
}
