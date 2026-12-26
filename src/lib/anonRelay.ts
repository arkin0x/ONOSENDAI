/**
 * anonRelay.ts: relay connections of their own for cairns, that never sign
 * in (gate review of #1353, 2026-12-19).
 *
 * A cairn is signed by a key made for it alone (store/useCairns.ts), so that
 * nothing links it to whoever made it. The app's shared connections
 * (lib/relay.ts) answer a relay's NIP-42 AUTH with your signer, so a cairn
 * sent or looked for over them would be tied to you by the relay operator,
 * and a remote signer could ask you to approve a login in the middle of
 * MAKE CAIRN. These are plain nostr-tools relays, one per relay asked,
 * opened for the one question or publish and closed after it:
 *   - no `onauth`, so an AUTH challenge is heard and never answered;
 *   - a CLOSED or an OK false (auth-required: or anything else) is a refusal;
 *   - no reconnect, no ping, no idle keep-alive.
 * Every event comes back unchecked (verifyEvent always passes, and an event
 * outside the filter is taken too, as a relay answering id prefixes sends
 * them): whoever asked checks what it keeps (lib/cairnLookup.ts verifyFresh).
 */

import { AbstractRelay } from 'nostr-tools/abstract-relay'
import type { Filter } from 'nostr-tools/filter'
import type { NostrEvent } from './events'
import { SANDBOX_REASON, wildSandbox } from './wildWells/switch'

/** One relay's answer: `answered` its EOSE came, `refused` it closed the question (or the socket), `silent` neither in time. */
export interface AnonAnswer {
  url: string
  outcome: 'answered' | 'refused' | 'silent'
  reason?: string
  events: unknown[]
}

export interface AnonPublished { url: string; ok: boolean; reason?: string }

/** Nothing is checked here: the asker checks what it keeps, on a fresh copy. */
const unchecked = (): boolean => true

function openRelay(url: string): AbstractRelay {
  const relay = new AbstractRelay(url, { verifyEvent: unchecked, enablePing: false, enableReconnect: false })
  relay.onnotice = () => {}
  // Never set: an AUTH challenge is kept by nostr-tools and goes unanswered.
  relay.onauth = undefined
  return relay
}

function closeQuietly(relay: AbstractRelay): void {
  try { relay.close() } catch { /* already gone */ }
}

/** Ask one relay `filter` on a connection of its own; ends at once, `silent`, if `signal` fires. */
export async function anonAsk(url: string, filter: Filter, ms: number, signal?: AbortSignal): Promise<AnonAnswer> {
  const relay = openRelay(url)
  const got: unknown[] = []
  try {
    return await new Promise<AnonAnswer>((resolve) => {
      let done = false
      let sub: { close: (reason?: string) => void } | null = null
      const end = (outcome: AnonAnswer['outcome'], reason?: string): void => {
        if (done) return
        done = true
        clearTimeout(timer)
        signal?.removeEventListener('abort', stop)
        try { sub?.close() } catch { /* closed */ }
        resolve({ url, outcome, ...(reason ? { reason } : {}), events: got })
      }
      const stop = (): void => end('silent')
      const timer = setTimeout(stop, ms)
      if (signal?.aborted) { stop(); return }
      signal?.addEventListener('abort', stop, { once: true })
      relay.connect({ timeout: ms }).then(() => {
        if (done) return
        sub = relay.subscribe([filter], {
          onevent: (ev: NostrEvent) => { got.push(ev) },
          oninvalidevent: (ev: unknown) => { got.push(ev) },
          oneose: () => end('answered'),
          onclose: (reason: string) => end('refused', reason),
          // nostr-tools' own EOSE deadline would pass for an answer: this one's timer ends it first. Only a second
          // later, because closing the subscription does not clear nostr-tools' timer (or the events it holds).
          eoseTimeout: ms + 1000,
        })
      }, (err: unknown) => end('refused', String(err)))
    })
  } finally {
    closeQuietly(relay)
  }
}

/** Ask each relay on a connection of its own, all at once. */
export function anonAskEach(urls: string[], filter: Filter, ms: number, signal?: AbortSignal): Promise<AnonAnswer[]> {
  return Promise.all([...new Set(urls)].map((url) => anonAsk(url, filter, ms, signal)))
}

/** Send `event` to each relay on a connection of its own; ok where the relay said OK true. */
export function anonPublish(urls: string[], event: NostrEvent, ms: number): Promise<AnonPublished[]> {
  if (wildSandbox()) return Promise.resolve([...new Set(urls)].map((url): AnonPublished => ({ url, ok: false, reason: SANDBOX_REASON })))
  return Promise.all([...new Set(urls)].map(async (url): Promise<AnonPublished> => {
    const relay = openRelay(url)
    relay.publishTimeout = ms
    try {
      await relay.connect({ timeout: ms })
      await relay.publish(event)
      return { url, ok: true }
    } catch (err) {
      return { url, ok: false, reason: err instanceof Error ? err.message : String(err) }
    } finally {
      closeQuietly(relay)
    }
  }))
}
