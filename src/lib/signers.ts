/**
 * signers.ts — who holds the key.
 *
 * Cyberspace signs a lot: every hop, every hidden thing, every relay auth. The
 * key doing it can be a local secret (a random one, or an nsec/ncryptsec you
 * bring), a browser extension (NIP-07), or a remote bunker (NIP-46). They only
 * differ in how signEvent works and whether the pubkey is known at once, so
 * the rest of the app talks to this one shape and awaits every signature.
 *
 * Local signing is synchronous under the hood, wrapped in a resolved promise,
 * so the common path costs nothing; extension and bunker are genuinely async.
 */

import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { schnorr } from '@noble/curves/secp256k1.js'
import { nip19 } from 'nostr-tools'
import { v2 as nip44 } from 'nostr-tools/nip44'
import * as nip04 from 'nostr-tools/nip04'
import * as nip46 from 'nostr-tools/nip46'
import * as nip49 from 'nostr-tools/nip49'
import { getSignerPool } from './relay'
import type { AbstractSimplePool, SubscribeManyParams } from 'nostr-tools/abstract-pool'
import type { Filter } from 'nostr-tools/filter'
import type { EventTemplate, NostrEvent } from './events'
import { attributed } from './client'
import { fastFinalize } from './fastVerify'
import { guardRequestSize } from './signerRequestSize'
import { trackActivity } from './signerActivity'
import { DEFAULT_SIGNER_RELAY, normalizeSignerRelay, signerRelays, withoutRetiredSignerRelays } from './loginCredentials'
export { BACKUP_SIGNER_RELAY, DEFAULT_SIGNER_RELAY, loginCredentialKind, normalizeSignerRelay, signerRelays, withoutRetiredSignerRelays } from './loginCredentials'

export type SignerKind = 'local' | 'nip07' | 'nip46'
import { HANDSHAKE_PATIENCE_MS, HANDSHAKE_STEP_MS, SignerTimeout, handshakeWithin } from './signWithin'
export { SIGN_PATIENCE_MS, HANDSHAKE_PATIENCE_MS, HANDSHAKE_STEP_MS, SignerTimeout, signWithin, handshakeWithin, lateSignsPending } from './signWithin'

export interface Signer {
  kind: SignerKind
  pubkey: string
  signEvent: (template: EventTemplate) => Promise<NostrEvent>
  /**
   * NIP-44 v2 decrypt of a payload sealed to this identity by `senderPubkey`,
   * as NIP-07 and NIP-46 both phrase it: what opens a chest sealed to a
   * person (lib/chests.ts). A local key does it directly; an extension offers
   * it through `window.nostr.nip44`, when it has one; a bunker through its
   * `nip44_decrypt` request. Absent only when the signer truly lacks it, and
   * NIP44_UNAVAILABLE says so.
   */
  nip44Decrypt?: (senderPubkey: string, payload: string) => Promise<string>
  /**
   * NIP-44 v2 encrypt of `plaintext` from this identity to `recipientPubkey`:
   * what seals a private message (NIP-17) to an agent (lib/dm.ts; arkinox,
   * 2026-10-10, operator and agent DMs). Offered the same way as decrypt and
   * absent only when the signer truly lacks it; NIP44_ENCRYPT_UNAVAILABLE
   * says so.
   */
  nip44Encrypt?: (recipientPubkey: string, plaintext: string) => Promise<string>
  /**
   * The legacy NIP-04 pair. Used for one thing: a NIP-51 mute list whose
   * private half another client sealed with NIP-04 (lib/muteList.ts), which
   * is opened and sealed again the same way so that client still reads it.
   * Absent when the signer lacks it.
   */
  nip04Decrypt?: (senderPubkey: string, payload: string) => Promise<string>
  nip04Encrypt?: (recipientPubkey: string, plaintext: string) => Promise<string>
  /**
   * Asks the signer, now, which account it holds: never an answer cached at
   * login. An extension or a bunker can switch accounts mid-visit, and a
   * restored Nostr Connect session is never asked at all, so this is what
   * tells a payload that does not open apart from a signer holding someone
   * else. Asked only after a decrypt failed (SignerAccountMismatch). Absent
   * for a local key, which is always its own.
   */
  heldPubkey?: () => Promise<string>
  /** Present only for local signers, so the key can be signed with and exported. */
  secretKey?: Uint8Array
  /**
   * A local key as it is kept on this device: encrypted with the person's
   * password (NIP-49). Set for a key someone brought (a pasted nsec, sealed
   * at login, or a pasted ncryptsec as given), and the only form of it that
   * prefOf will write. The plain key is never stored for one of these.
   */
  ncryptsec?: string
  /**
   * A local key this app generated on this device (a new visitor's key, NEW
   * RANDOM KEY). It is kept as it always was, a full identity with no
   * password to ask for (owner rule, 2026-11-11). Only a key with this mark
   * is ever written in plain form.
   */
  minted?: boolean
  /** For a bunker: what to persist to reconnect it. */
  bunkerUri?: string
  clientSecretKey?: Uint8Array
  /** A client-initiated Nostr Connect session does not repeat the bunker connect handshake. */
  nostrConnectSession?: boolean
  /**
   * For a bunker: the session's client pubkey (hex), what its activity is
   * kept under (signerActivity.ts). The same for a restored session's
   * stand-in and the live signer it becomes, since both use one client key.
   */
  session?: string
  close?: () => Promise<void>
  /** For a deferred signer: force the reconnection and return the real one. */
  reconnect?: () => Promise<Signer>
  /**
   * For a deferred signer not yet live: a person asked again on purpose
   * (RETRY), so a handshake that failed or never answered is given up and
   * the next request starts a fresh one. Nothing else starts one after a
   * failure but a signature (deferredReconnect).
   */
  retry?: () => void
}

/** A step of a bunker's handshake starting (null: it is done), so its wait can be bounded. */
export type HandshakeStep = (step: 'connect' | 'get_public_key' | null) => void

/** The browser extension, if one is installed. */
interface WindowNostr {
  getPublicKey(): Promise<string>
  signEvent(event: EventTemplate): Promise<NostrEvent>
  /** NIP-07's optional NIP-44 pair; decrypt is what opens a chest sealed to this identity. */
  nip44?: { decrypt(pubkey: string, ciphertext: string): Promise<string>; encrypt?(pubkey: string, plaintext: string): Promise<string> }
  /** NIP-07's optional legacy NIP-04 pair: a mute list sealed with it by another client. */
  nip04?: { decrypt?(pubkey: string, ciphertext: string): Promise<string>; encrypt?(pubkey: string, plaintext: string): Promise<string> }
}
function windowNostr(): WindowNostr | null {
  return (window as unknown as { nostr?: WindowNostr }).nostr ?? null
}
export function hasNip07(): boolean {
  return typeof window !== 'undefined' && !!windowNostr()
}

/** Why a chest sealed to this identity will not open: the signer offers no NIP-44 decrypt. */
export const NIP44_UNAVAILABLE = 'Your signer offers no NIP-44 decrypt, so a chest sealed to you cannot be opened with it.'

/** Why a mute list sealed with the legacy NIP-04 cannot be kept: the signer offers no NIP-04. */
export const NIP04_UNAVAILABLE = 'Your signer offers no NIP-04, which the private part of your mute list is sealed with.'

/** Why a private message cannot be sent: the signer offers no NIP-44 encrypt to seal it with. */
export const NIP44_ENCRYPT_UNAVAILABLE = 'Your signer offers no NIP-44 encrypt, so a private message cannot be sealed with it.'

/**
 * Why a remote signer's answer was refused: it is signed in as another
 * account than the identity that asked. A signer signs as whichever account
 * it holds now, so this is checked on every signature (the store's signEvent)
 * and after a decrypt that failed (decryptSealed).
 */
export const SIGNER_OTHER_ACCOUNT = 'Your signer is now on a different account than the one logged in here. Switch it back, or log in again.'

/** The signer holds another account than the identity that asked it (SIGNER_OTHER_ACCOUNT). */
export class SignerAccountMismatch extends Error {
  constructor(message = SIGNER_OTHER_ACCOUNT) {
    super(message)
    this.name = 'SignerAccountMismatch'
  }
}

/**
 * A decrypt through a remote signer failed, and the signer did not say which
 * account it holds, so whether the payload truly does not open is unknown.
 */
export class SignerUnconfirmed extends Error {
  constructor() {
    super('Your signer could not open this and did not say which account it holds. Try again.')
    this.name = 'SignerUnconfirmed'
  }
}

/**
 * Whether a decrypt failed because of the signer, not the payload: it holds
 * another account, or it could not say. Such a failure is for now, so
 * nothing may be kept as unopenable for it.
 */
export function signerCannotJudge(err: unknown): boolean {
  return err instanceof SignerAccountMismatch || err instanceof SignerUnconfirmed
}

/** A local key: the default random one, or one you brought. */
export function localSigner(secretKey: Uint8Array): Signer {
  const pubkey = getPublicKey(secretKey)
  return {
    kind: 'local',
    pubkey,
    secretKey,
    signEvent: (template) => Promise.resolve(finalizeEvent(attributed(template), secretKey) as unknown as NostrEvent),
    nip44Decrypt: async (senderPubkey, payload) => nip44.decrypt(payload, nip44.utils.getConversationKey(secretKey, senderPubkey)),
    nip44Encrypt: async (recipientPubkey, plaintext) => nip44.encrypt(plaintext, nip44.utils.getConversationKey(secretKey, recipientPubkey)),
    nip04Decrypt: async (senderPubkey, payload) => nip04.decrypt(secretKey, senderPubkey, payload),
    nip04Encrypt: async (recipientPubkey, plaintext) => nip04.encrypt(secretKey, recipientPubkey, plaintext),
  }
}

/**
 * Sign with a throwaway key that is never anyone's identity: a cairn (kind 1738). Deliberately not
 * attributed: a cairn carries only its `r` and `alt` tags (CAIRN.md), so every client makes the same
 * event for a place, and nothing on it says who or what made it. Not a Signer, so it can never stand
 * in for one.
 */
export function signThrowaway(template: EventTemplate, secretKey: Uint8Array): NostrEvent {
  return finalizeEvent(template, secretKey) as unknown as NostrEvent
}

/**
 * A live movement message (lib/live/link.ts), signed by a session key: a throwaway key of this device's own, never the
 * identity's. With the client tag, as every event this app publishes. Through the wasm once it is loaded: one is signed
 * a second while you walk, which in pure JS is a dropped frame each time on a phone.
 */
export function signLive(template: EventTemplate, secretKey: Uint8Array): NostrEvent {
  const t = attributed(template), fast = fastFinalize()
  if (fast) {
    try {
      const e: NostrEvent = { kind: t.kind, created_at: t.created_at, tags: t.tags, content: t.content, id: '', pubkey: '', sig: '' }
      fast(e, secretKey)
      return e
    } catch { /* noble signs it */ }
  }
  return finalizeEvent(t, secretKey) as unknown as NostrEvent
}

/** A fresh random local key: one this app generated (`minted`). */
export function randomSigner(): Signer {
  return { ...localSigner(generateSecretKey()), minted: true }
}

/** An nsec you paste. Throws a readable error if it is not a valid nsec. */
export function signerFromNsec(nsec: string): Signer {
  let decoded
  try {
    decoded = nip19.decode(nsec.trim())
  } catch {
    throw new Error('That is not a valid nsec. Check you copied the whole key.')
  }
  if (decoded.type !== 'nsec') throw new Error(`Expected an nsec, got ${decoded.type}.`)
  return localSigner(decoded.data)
}

/**
 * An ncryptsec (NIP-49) plus its password. Throws a readable error if either
 * is wrong. The signer keeps the ncryptsec as given, so that is what is
 * stored for it, never the key it opened to.
 */
export function signerFromNcryptsec(ncryptsec: string, password: string): Signer {
  const given = ncryptsec.trim()
  let sk
  try {
    sk = nip49.decrypt(given, password)
  } catch {
    throw new Error('Could not decrypt. Wrong password, or not a valid ncryptsec.')
  }
  return { ...localSigner(sk), ncryptsec: given }
}

/**
 * How long a reconnect waits for an extension to appear. Extensions inject
 * `window.nostr` from a content script some time after the page starts, and
 * a reload asks for a signature at once (the relay's NIP-42 AUTH challenge
 * arrives with the first socket), so asking only once found no extension
 * and the whole session signed nothing (arkinox, 2026-10-13).
 */
export const NIP07_WAIT_MS = 4000

/** `window.nostr`, once it appears, or null after `waitMs`. */
async function waitForWindowNostr(waitMs: number): Promise<WindowNostr | null> {
  const start = Date.now()
  for (;;) {
    const ext = windowNostr()
    if (ext || Date.now() - start >= waitMs) return ext
    await new Promise((r) => setTimeout(r, 100))
  }
}

/** The browser extension. Throws if none appears within `waitMs` or it refuses. */
export async function nip07Signer(waitMs = 0): Promise<Signer> {
  const ext = await waitForWindowNostr(waitMs)
  if (!ext) throw new Error('No NIP-07 extension found')
  const pubkey = await ext.getPublicKey()
  // NIP-44 is optional in NIP-07: offered only when the extension has it.
  const nip44Ext = ext.nip44
  return {
    kind: 'nip07',
    pubkey,
    signEvent: (template) => ext.signEvent(attributed(template)),
    heldPubkey: () => ext.getPublicKey(),
    ...(nip44Ext ? { nip44Decrypt: (pk: string, ct: string) => nip44Ext.decrypt(pk, ct) } : {}),
    // Encrypt is checked on its own: an extension could offer one half.
    ...(nip44Ext?.encrypt ? { nip44Encrypt: (pk: string, pt: string) => nip44Ext.encrypt!(pk, pt) } : {}),
    ...(ext.nip04?.decrypt ? { nip04Decrypt: (pk: string, ct: string) => ext.nip04!.decrypt!(pk, ct) } : {}),
    ...(ext.nip04?.encrypt ? { nip04Encrypt: (pk: string, pt: string) => ext.nip04!.encrypt!(pk, pt) } : {}),
  }
}

/** How long a request to a bunker waits for its answer subscription to be in place. */
export const ANSWERS_READY_MS = 3000

/**
 * A request a relay took but did not confirm in time (nostr-tools' "publish
 * timed out", 4.4 s) may well have reached the signer: a slow relay, or a
 * phone's slow link, confirms late. nostr-tools sends each request with
 * Promise.any over the bunker's relays, so one such timeout on every relay
 * failed the signature at once ("All promises were rejected") while its
 * answer was on its way. Until 2026-11-19 a dead second relay in every saved
 * session hid this: a relay that cannot be reached counts as sent. Now the
 * request waits for its answer like any other, and a request truly lost runs
 * into the signature's own time limit, which drops the sockets and asks again.
 * A relay's refusal (an OK false) still fails it.
 */
function unconfirmed(err: unknown): string {
  if (/timed out/i.test(String(err))) return `unconfirmed: ${String(err)}`
  throw err
}

/** What one relay's refusal of a signer request says, in plain words: by NIP-01's OK prefixes first, then grain's own words. */
function relayWhy(reason: unknown): string {
  const text = reason instanceof Error ? reason.message : String(reason)
  if (/^rate-limited:/i.test(text) || /rate.?limit|too fast|too many/i.test(text)) return `refused it as too fast (${text})`
  if (/^(blocked|restricted|invalid|auth-required|pow|duplicate|error):/i.test(text)) return `refused it (${text})`
  if (/size limit|too large|too big|max(imum)? (event|message|content) (size|length)/i.test(text)) return `refused it as too large (${text})`
  if (/SendingOnClosedConnection|connection closed|closed connection|not connected/i.test(text)) return `had no open connection (${text})`
  return `refused it (${text})`
}

/**
 * nostr-tools sends a signer request with Promise.any over the bunker's
 * relays, so when none takes it the error is a bare "All promises were
 * rejected". Said instead: which relay answered what, in the order the
 * session names them (Promise.any keeps that order). Still an
 * AggregateError, so the store's lost-in-transit check (one retry over fresh
 * sockets) sees it as before.
 */
export function explainUndelivered(err: unknown, relays: readonly string[]): unknown {
  if (typeof AggregateError === 'undefined' || !(err instanceof AggregateError)) return err
  const parts = err.errors.map((reason, i) => {
    let host = relays[i] ?? `relay ${i + 1}`
    try { host = new URL(host).host } catch { /* as named */ }
    return `${host} ${relayWhy(reason)}`
  })
  return new AggregateError(err.errors, `No signer relay took the request: ${parts.join('; ')}.`)
}

/** A bunker request, with a failure to reach any relay said plainly (explainUndelivered). */
function said<T>(bunker: { bp: { relays: string[] } }, request: Promise<T>): Promise<T> {
  return request.catch((err: unknown) => { throw explainUndelivered(err, bunker.bp?.relays ?? []) })
}

/**
 * The pool, as a bunker signer uses it, with each request held until the
 * subscription its answer comes on is in place (its EOSE), at most
 * ANSWERS_READY_MS. nostr-tools opens that subscription and sends the
 * request at once, and a relay may handle the two in either order: a
 * bunker that answers at once had its answer broadcast before anyone was
 * listening, and the handshake waited for an answer already lost. Every
 * fresh socket to the bunker's relay (a RETRY, a reconnect) ran that race
 * (the real-bunker run, 2026-11-04).
 */
function answersFirst(): unknown {
  const pool = getSignerPool()
  let ready: Promise<void> = Promise.resolve()
  const bounded = (p: Promise<void>): Promise<void> => Promise.race([p, new Promise<void>((r) => setTimeout(r, ANSWERS_READY_MS))])
  return {
    subscribe: (relays: string[], filter: Filter, params: SubscribeManyParams) => {
      let heard: () => void = () => {}
      ready = bounded(new Promise<void>((r) => { heard = r }))
      return pool.subscribe(relays, filter, { ...params, oneose: () => { heard(); params?.oneose?.() } })
    },
    publish: (relays: string[], event: NostrEvent, params?: Parameters<AbstractSimplePool['publish']>[2]) => {
      const waited = ready
      return relays.map((url) => waited.then(() => pool.publish([url], event as never, params)[0]).catch(unconfirmed))
    },
  }
}

/**
 * A remote bunker (NIP-46). Takes a `bunker://…` URI (or a nostrconnect one),
 * and an optional client secret key so a reconnect keeps the same client
 * identity. Connects, learns the remote pubkey, and signs through it.
 * `onStep` hears each step of the handshake start, so a caller can bound it.
 */
export async function nip46Signer(bunkerUri: string, clientSecretKey?: Uint8Array, onStep?: HandshakeStep): Promise<Signer> {
  const clientSk = clientSecretKey ?? generateSecretKey()
  const bp = await nip46.parseBunkerInput(bunkerUri.trim())
  if (!bp) throw new Error('Not a valid bunker URI')
  const session = getPublicKey(clientSk)
  // Every request watched for its answer (signerActivity.ts), then measured:
  // past what the signer relay carries it is refused (signerRequestSize.ts).
  const bunker = guardRequestSize(trackActivity(nip46.BunkerSigner.fromBunker(clientSk, bp, { pool: answersFirst() as never }), session), session)
  onStep?.('connect')
  await said(bunker, bunker.connect())
  onStep?.('get_public_key')
  const pubkey = await said(bunker, bunker.getPublicKey())
  onStep?.(null)
  const signer: Signer = {
    kind: 'nip46',
    pubkey,
    bunkerUri,
    clientSecretKey: clientSk,
    session,
    signEvent: (template) => said(bunker, bunker.signEvent(attributed(template))) as unknown as Promise<NostrEvent>,
    nip44Decrypt: (pk, ct) => said(bunker, bunker.nip44Decrypt(pk, ct)),
    nip44Encrypt: (pk, pt) => said(bunker, bunker.nip44Encrypt(pk, pt)),
    nip04Decrypt: (pk, ct) => said(bunker, bunker.nip04Decrypt(pk, ct)),
    nip04Encrypt: (pk, pt) => said(bunker, bunker.nip04Encrypt(pk, pt)),
    // Not bunker.getPublicKey(): nostr-tools keeps its first answer for good.
    heldPubkey: () => said(bunker, bunker.sendRequest('get_public_key', [])),
    close: () => bunker.close(),
    // A phone that suspends the tab leaves its relay sockets half-open: the
    // browser still calls them connected, so the pool reuses them and a
    // request goes into the void, to be answered never or to fail with
    // "All promises were rejected". Closing the bunker's relays in the pool
    // drops those sockets; the same signer opens fresh ones on its next
    // request (nostr-tools re-subscribes when its subscription is gone), so
    // nothing is rebuilt and the bunker sees no new connect handshake.
    reconnect: async () => {
      dropSignerSockets(bp.relays)
      return signer
    },
  }
  return signer
}

/**
 * Drop the signer pool's sockets to a bunker's relays, so its next request
 * opens fresh ones (and subscribes again: nostr-tools does once every part of
 * its subscription has closed). The signer has a pool of its own
 * (relay.ts getSignerPool), so this never closes a socket the app's own
 * reads and writes use, even on ONOSENDAI's relay.
 */
export function dropSignerSockets(relays: readonly string[]): void {
  if (relays.length === 0) return
  try { getSignerPool().close([...relays]) } catch { /* nothing open */ }
}

function randomHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

const PUBLIC_KEY_WAIT_MS = 30_000

async function waitForPublicKey(bunker: nip46.BunkerSigner, signal?: AbortSignal): Promise<string> {
  let timeout: ReturnType<typeof setTimeout> | undefined
  let abort: (() => void) | undefined
  const stopped = new Promise<never>((_, reject) => {
    timeout = setTimeout(() => reject(new Error('Signer connected but did not return its public key. Try the QR flow again.')), PUBLIC_KEY_WAIT_MS)
    if (signal) {
      abort = (): void => reject(new DOMException('Nostr Connect login cancelled.', 'AbortError'))
      signal.addEventListener('abort', abort, { once: true })
    }
  })
  try {
    return await Promise.race([said(bunker, bunker.getPublicKey()), stopped])
  } finally {
    if (timeout) clearTimeout(timeout)
    if (signal && abort) signal.removeEventListener('abort', abort)
  }
}

function wrapBunkerSigner(
  bunker: nip46.BunkerSigner,
  clientSecretKey: Uint8Array,
  pubkey: string,
  bunkerUri: string,
  nostrConnectSession = false,
): Signer {
  const session = getPublicKey(clientSecretKey)
  // Every request watched for its answer (signerActivity.ts), then measured:
  // past what the signer relay carries it is refused (signerRequestSize.ts).
  guardRequestSize(trackActivity(bunker, session), session)
  const signer: Signer = {
    kind: 'nip46',
    pubkey,
    bunkerUri,
    clientSecretKey,
    nostrConnectSession,
    session,
    signEvent: (template) => said(bunker, bunker.signEvent(attributed(template))) as unknown as Promise<NostrEvent>,
    nip44Decrypt: (pk, ct) => said(bunker, bunker.nip44Decrypt(pk, ct)),
    nip44Encrypt: (pk, pt) => said(bunker, bunker.nip44Encrypt(pk, pt)),
    nip04Decrypt: (pk, ct) => said(bunker, bunker.nip04Decrypt(pk, ct)),
    nip04Encrypt: (pk, pt) => said(bunker, bunker.nip04Encrypt(pk, pt)),
    // Not bunker.getPublicKey(): nostr-tools keeps its first answer for good.
    heldPubkey: () => said(bunker, bunker.sendRequest('get_public_key', [])),
    close: () => bunker.close(),
    reconnect: async () => {
      const bp = await nip46.parseBunkerInput(bunkerUri)
      if (bp) dropSignerSockets(bp.relays)
      return signer
    },
  }
  return signer
}

/** A QR login is created synchronously so its URI can be painted while connection waits. */
export interface NostrConnectSession {
  uri: string
  relay: string
  connect: (signal?: AbortSignal, onConnected?: () => void) => Promise<Signer>
}

export function createNostrConnectSession(relayInput = DEFAULT_SIGNER_RELAY): NostrConnectSession {
  const relay = normalizeSignerRelay(relayInput)
  const clientSecretKey = generateSecretKey()
  const uri = nip46.createNostrConnectURI({
    clientPubkey: getPublicKey(clientSecretKey),
    relays: signerRelays(relay),
    secret: randomHex(generateSecretKey()),
    // nip44_encrypt seals a private message to an agent (arkinox, 2026-10-10).
    perms: ['get_public_key', 'sign_event', 'nip44_decrypt', 'nip44_encrypt'],
    name: 'ONOSENDAI',
    ...(typeof location !== 'undefined' ? { url: location.origin } : {}),
  })

  return {
    uri,
    relay,
    connect: async (signal, onConnected) => {
      const bunker = await nip46.BunkerSigner.fromURI(
        clientSecretKey,
        uri,
        // Keep the whole login handshake on the relays encoded in the QR.
        // Automatic switch_relays interoperability varies between signers and
        // can strand the get_public_key response on a relay we never selected;
        // the QR names two relays by default so neither is a single point.
        { pool: answersFirst() as never, skipSwitchRelays: true },
        signal ?? 300_000,
      )
      // Its get_public_key is the session's first request: watched from there.
      trackActivity(bunker, getPublicKey(clientSecretKey))
      onConnected?.()
      let pubkey: string
      try { pubkey = await waitForPublicKey(bunker, signal) }
      catch (err) {
        await bunker.close()
        throw err
      }
      // The approved client key is the durable session identity. Rebuild from
      // the remote key and relay on reload; do not replay the one-time QR secret.
      const sessionUri = nip46.toBunkerURL({ ...bunker.bp, secret: null })
      return wrapBunkerSigner(bunker, clientSecretKey, pubkey, sessionUri, true)
    },
  }
}

/**
 * Restore a previously approved client-initiated Nostr Connect session.
 *
 * The pubkey is the one saved at login, not asked for again: asking on every
 * reload needs the signer app awake before anything can sign, with no bound on
 * the wait, and an answer naming another account (the app switched accounts)
 * would put a different key behind the chain on screen.
 */
async function nostrConnectSessionSigner(bunkerUri: string, clientSecretKey: Uint8Array, pubkey: string): Promise<Signer> {
  const bp = await nip46.parseBunkerInput(bunkerUri)
  if (!bp) throw new Error('The saved Nostr Connect session is invalid.')
  const bunker = nip46.BunkerSigner.fromBunker(clientSecretKey, bp, { pool: answersFirst() as never })
  return wrapBunkerSigner(bunker, clientSecretKey, pubkey, bunkerUri, true)
}

/** What we persist to bring a signer back on reload. */
export interface SignerPref {
  kind: SignerKind
  pubkey: string
  /** local only, and only for a key this app generated (Signer.minted). */
  nsec?: string
  /**
   * local only: a key someone brought, encrypted with their password
   * (NIP-49). A reload asks for the password to open it. A local pref with
   * neither this nor `nsec` remembers the identity but not its key.
   */
  ncryptsec?: string
  /** nip46 only. */
  bunkerUri?: string
  clientNsec?: string
  nostrConnectSession?: boolean
}

export function prefOf(signer: Signer): SignerPref {
  const base: SignerPref = { kind: signer.kind, pubkey: signer.pubkey }
  // A brought key is kept only encrypted; only a key this app generated is
  // kept plain. A local key with neither mark is not written at all: it
  // lasts for this visit, from memory.
  if (signer.kind === 'local') {
    if (signer.ncryptsec) base.ncryptsec = signer.ncryptsec
    else if (signer.minted && signer.secretKey) base.nsec = nip19.nsecEncode(signer.secretKey)
  }
  if (signer.kind === 'nip46') {
    base.bunkerUri = signer.bunkerUri
    if (signer.clientSecretKey) base.clientNsec = nip19.nsecEncode(signer.clientSecretKey)
    if (signer.nostrConnectSession) base.nostrConnectSession = true
  }
  return base
}

/** Rebuild a signer from a persisted preference. Local is instant; the others reconnect. */
export async function signerFromPref(pref: SignerPref, onStep?: HandshakeStep): Promise<Signer> {
  // A local key is never reconnected: it is live from load (the store's
  // pickInitialSigner), and an encrypted one opens only with its password
  // (unlockKey). Rebuilt here it would lose what decides how it is kept.
  if (pref.kind === 'local') throw new Error('A key on this device is not reconnected.')
  if (pref.kind === 'nip07') {
    const signer = await nip07Signer(NIP07_WAIT_MS)
    // Same guard as a bunker's: an extension switched to another account
    // must not sign this pubkey's chain.
    if (signer.pubkey !== pref.pubkey) throw new SignerAccountMismatch('Your extension is now on a different account than the one logged in here. Switch it back, or log in again.')
    return signer
  }
  if (pref.kind === 'nip46' && pref.bunkerUri) {
    const clientSk = pref.clientNsec ? (nip19.decode(pref.clientNsec).data as Uint8Array) : undefined
    if (pref.nostrConnectSession && clientSk) return nostrConnectSessionSigner(pref.bunkerUri, clientSk, pref.pubkey)
    // A bunker still does its handshake, and answers with the account it holds
    // now. Refuse one that is not the account saved here: signing as it would
    // continue this pubkey's chain under another key.
    const signer = await nip46Signer(pref.bunkerUri, clientSk, onStep)
    if (signer.pubkey !== pref.pubkey) {
      await signer.close?.()
      throw new SignerAccountMismatch()
    }
    return signer
  }
  throw new Error('Unusable signer preference')
}

/** Where the signer preference lives across reloads. */
const PREF_KEY = 'onosendai:signer'

export function loadSignerPref(): SignerPref | null {
  let pref: SignerPref | null
  try {
    const raw = localStorage.getItem(PREF_KEY)
    pref = raw ? (JSON.parse(raw) as SignerPref) : null
  } catch {
    return null
  }
  // A bunker session saved while a relay it names was still running: drop
  // the relays that no longer answer and keep the rest, here and on disk.
  if (pref?.kind === 'nip46' && typeof pref.bunkerUri === 'string') {
    const bunkerUri = withoutRetiredSignerRelays(pref.bunkerUri)
    if (bunkerUri !== pref.bunkerUri) {
      pref = { ...pref, bunkerUri }
      saveSignerPref(pref)
    }
  }
  return pref
}

export function saveSignerPref(pref: SignerPref): void {
  try {
    localStorage.setItem(PREF_KEY, JSON.stringify(pref))
  } catch {
    /* private mode, quota: the session still works, it just will not persist. */
  }
}

/**
 * A signer for an extension/bunker identity we already know the pubkey of but
 * have not reconnected yet. Its pubkey is available at once so the chain loads;
 * the first signature (or an explicit reconnect()) does the real handshake,
 * memoised, and hands the live signer to onReady so the store can swap it in.
 */
export function deferredReconnect(pref: SignerPref, onReady: (s: Signer) => void): Signer {
  /** The live signer as handed out (signs through `queued` first), and as the handshake made it. */
  let live: Signer | null = null
  let liveRaw: Signer | null = null
  interface Attempt {
    done: Promise<Signer>
    at: number
    /** A step ran out of time (HANDSHAKE_STEP_MS), or RETRY gave it up: it may be replaced, and its answer is still taken. */
    stale: boolean
    /** Rejects when it goes stale: what a wake waits on besides the answer. */
    gaveUp: Promise<never>
    giveUp: () => void
  }
  let attempt: Attempt | null = null
  /**
   * Why the last handshake failed (a refusal, a relay down), until another
   * starts. Only a signature or a RETRY starts one after a failure: a wake
   * does not. A refusing signer asked again on every return to the tab was
   * a new approval prompt on every focus (the real-bunker run, 2026-11-04).
   */
  let failed: { err: unknown } | null = null
  /** LOG OUT closed it: nothing more is asked, and a handshake that still answers is closed at once. */
  let closed = false
  // Whichever attempt answers first answers everyone, those waiting on an older one too.
  let announce: (s: Signer) => void = () => {}
  const arrived = new Promise<Signer>((resolve) => { announce = resolve })
  /**
   * Signatures asked for while the handshake ran, by template, until they
   * settle. A signature that ran out of time waiting on the handshake was
   * asked again by the store's retry, and both went out the moment the
   * handshake answered: two prompts for one AUTH (the real-bunker run,
   * 2026-11-04). The same template asked for while it still waits, or within
   * SAME_REQUEST_MS of its going out, joins it. Later than that, asking
   * again is the store's retry over fresh sockets, and goes out.
   *
   * A relay's AUTHs are one request per relay while they wait: each newer
   * one (a real absence's, a RETRY's) takes the place of the one before, as
   * a relay's newer challenge takes the place of its older one (NIP-42).
   * Three of them waited on one lost handshake and went out together, three
   * prompts at once, when the next handshake answered. Once one has gone
   * out, only an AUTH for its own challenge joins it: a newer challenge is a
   * newer socket (review of #603), and its signature would not sign it in.
   */
  type Send = (s: Signer) => Promise<NostrEvent>
  interface Queued { signing: Promise<NostrEvent>; sentAt: number | null; send: Send; template: EventTemplate }
  const queued = new Map<string, Queued>()
  const challengeOf = (t: EventTemplate): string | undefined => t.tags.find((x) => x[0] === 'challenge')?.[1]
  const joinable = (t: EventTemplate, send?: Send): Promise<NostrEvent> | null => {
    const q = queued.get(keyOf(t))
    if (!q) return null
    // Still waiting: the newest of a relay's AUTHs is the one that goes out.
    if (q.sentAt === null) { if (send) { q.send = send; q.template = t } return q.signing }
    if (t.kind === 22242 && challengeOf(t) !== challengeOf(q.template)) return null
    return Date.now() - q.sentAt < SAME_REQUEST_MS ? q.signing : null
  }
  /** Sign through the live signer, or wait for the handshake, joining what waits already (`queued`). */
  const viaHandshake = (template: EventTemplate, send: Send): Promise<NostrEvent> => {
    if (live) return send(live)
    const waiting = joinable(template, send)
    // Joined, it still asks for a handshake: the one it waited on may have
    // been given up (RETRY, a lost step), and a fresh one answers it too.
    if (waiting) { ensure().catch(() => { /* the joined request says why */ }); return waiting }
    const key = keyOf(template)
    const entry: Queued = { signing: Promise.resolve(null as unknown as NostrEvent), sentAt: null, send, template }
    entry.signing = ensure().then(() => { entry.sentAt = Date.now(); return entry.send(liveRaw!) })
    queued.set(key, entry)
    const forget = (): void => { if (queued.get(key) === entry) queued.delete(key) }
    entry.signing.then(forget, forget)
    return entry.signing
  }
  // A relay's AUTH is the same request for the same relay, whatever its challenge and time.
  const keyOf = (t: EventTemplate): string => t.kind === 22242
    ? JSON.stringify([t.kind, t.tags.find((x) => x[0] === 'relay')?.[1]])
    : JSON.stringify([t.kind, t.created_at, t.tags, t.content])
  const adopt = (s: Signer): Signer => {
    if (closed) {
      void s.close?.()
      throw new Error('This signer was logged out on this device.')
    }
    if (!live) {
      liveRaw = s
      live = { ...s, signEvent: (t) => joinable(t) ?? s.signEvent(t) }
      failed = null
      announce(live)
      onReady(live)
    } else {
      onReady(s)
    }
    return live
  }
  const start = (): Attempt => {
    let timer: ReturnType<typeof setTimeout> | undefined
    let reject: (err: unknown) => void = () => {}
    const gaveUp = new Promise<never>((_, r) => { reject = r })
    gaveUp.catch(() => { /* only a wake waits on it */ })
    const mine: Attempt = {
      done: Promise.resolve(null as unknown as Signer),
      at: Date.now(),
      stale: false,
      gaveUp,
      giveUp: () => { clearTimeout(timer); if (!mine.stale) { mine.stale = true; reject(new SignerTimeout()) } },
    }
    // Each step of a bunker's handshake gets HANDSHAKE_STEP_MS: a request
    // lost in transit is never answered, and nothing else would end the wait.
    const step: HandshakeStep = (name) => {
      clearTimeout(timer)
      if (name) timer = setTimeout(mine.giveUp, HANDSHAKE_STEP_MS)
    }
    mine.done = signerFromPref(pref, step).then(adopt)
    mine.done.then(() => clearTimeout(timer), (err: unknown) => {
      clearTimeout(timer)
      if (attempt === mine) { attempt = null; failed = { err } }
    })
    return mine
  }
  const ensure = (restart = true): Promise<Signer> => {
    if (closed) return Promise.reject(new Error('This signer was logged out on this device.'))
    if (live) return Promise.resolve(live)
    // A failed reconnect is not kept for a signature: the next one tries
    // again. Kept, one early failure (an extension not injected yet, a bunker
    // relay down) refused every signature until the page was reloaded.
    //
    // A handshake that never answers must not hold anyone either (arkinox,
    // 2026-11-01), so the limit is on each wait and not on the handshake: a
    // bunker can answer minutes later, and that answer is still taken. Only
    // something that wants a signature replaces one that went stale or is
    // past the limit. A wake does not, or every return to the tab would
    // stack another prompt; nor does a wake start one after a failure.
    const replace = !attempt || attempt.stale || (restart && Date.now() - attempt.at >= HANDSHAKE_PATIENCE_MS)
    if (replace && !restart && (failed || attempt?.stale)) return Promise.reject(failed ? failed.err : new SignerTimeout())
    if (replace) { failed = null; attempt = start() }
    const a = attempt!
    // A signature waits for the handshake's answer, late or not, up to the
    // limit. A wake (and the store's retry) stops waiting once it goes stale.
    return handshakeWithin(Promise.race(restart ? [a.done, arrived] : [a.done, arrived, a.gaveUp]))
  }
  const session = sessionOfPref(pref)
  return {
    kind: pref.kind,
    pubkey: pref.pubkey,
    ...(session ? { session } : {}),
    signEvent: (template) => viaHandshake(template, (s) => s.signEvent(template)),
    // Whether the live signer offers NIP-44 is known only once it is up.
    nip44Decrypt: (pk, ct) => ensure().then((s) => {
      if (!s.nip44Decrypt) throw new Error(NIP44_UNAVAILABLE)
      return s.nip44Decrypt(pk, ct)
    }),
    nip44Encrypt: (pk, pt) => ensure().then((s) => {
      if (!s.nip44Encrypt) throw new Error(NIP44_ENCRYPT_UNAVAILABLE)
      return s.nip44Encrypt(pk, pt)
    }),
    nip04Decrypt: (pk, ct) => ensure().then((s) => {
      if (!s.nip04Decrypt) throw new Error(NIP04_UNAVAILABLE)
      return s.nip04Decrypt(pk, ct)
    }),
    nip04Encrypt: (pk, pt) => ensure().then((s) => {
      if (!s.nip04Encrypt) throw new Error(NIP04_UNAVAILABLE)
      return s.nip04Encrypt(pk, pt)
    }),
    heldPubkey: () => ensure().then((s) => (s.heldPubkey ? s.heldPubkey() : s.pubkey)),
    reconnect: () => ensure(false),
    // LOG OUT: the handshake in progress is given up, the live signer (if it
    // came up) closed, and the sockets to the bunker's relays dropped.
    close: async () => {
      closed = true
      if (attempt) { attempt.giveUp(); attempt = null }
      const raw = liveRaw
      live = null
      liveRaw = null
      dropSignerSockets(bunkerRelaysOf(pref))
      await raw?.close?.()
    },
    retry: () => {
      if (live || closed) return
      failed = null
      if (attempt) { attempt.giveUp(); attempt = null }
      // Its sockets to the bunker's relays may be the half-open ones that
      // lost the request: the fresh attempt opens its own.
      dropSignerSockets(bunkerRelaysOf(pref))
    },
  }
}

/** How soon after a signature goes out the same one asked again is the same request (deferredReconnect). */
const SAME_REQUEST_MS = 1000

/** The client pubkey of a saved bunker session (Signer.session), or undefined when it keeps none. */
export function sessionOfPref(pref: SignerPref): string | undefined {
  if (pref.kind !== 'nip46' || !pref.clientNsec) return undefined
  try {
    const { type, data } = nip19.decode(pref.clientNsec)
    return type === 'nsec' ? getPublicKey(data as Uint8Array) : undefined
  } catch {
    return undefined
  }
}

/** The relays a saved bunker login talks over, read without a lookup. */
export function bunkerRelaysOf(pref: Pick<SignerPref, 'kind' | 'bunkerUri'>): string[] {
  if (pref.kind !== 'nip46' || !pref.bunkerUri) return []
  try { return new URL(pref.bunkerUri.trim()).searchParams.getAll('relay') } catch { return [] }
}

/**
 * A BIP-340 signature over a 32-byte message hash with a raw key: never an
 * event, so there is no client tag to carry. The one use is an item
 * listing's proof (lib/itemListing.ts), signed by the item's own key to show
 * the lister holds it. Kept here so this file stays the only place a raw
 * key signs anything (clientTagGuard.test.ts).
 */
export function signHashWithKey(hash: Uint8Array, secretKey: Uint8Array): Uint8Array {
  if (hash.length !== 32) throw new Error('signHashWithKey signs a 32-byte hash')
  return schnorr.sign(hash, secretKey)
}
