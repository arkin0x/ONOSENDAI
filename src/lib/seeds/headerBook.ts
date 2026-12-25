/**
 * headerBook.ts - Bitcoin header times and hashes for the seeds clock.
 *
 * A seed's planted height is clamped by header times (DECK-0008 §4.2): the
 * median time past at the clock decides when it is settled, and the times
 * around its `created_at` decide its floor and ceiling. The hyperspace index
 * holds block hashes but no times, so the times come from two places:
 *
 *   - the header blobs (lib/hyperspace/headerSync.ts), which end where the
 *     manifest says (975,226 since nth#10).
 *     A blob's records rebuild every 80-byte header, and the chain of their
 *     hashes must end at the manifest's checkpoint for the blob's last block,
 *     itself checked against the embedded checkpoints (blobChainTimes);
 *   - kind 321 anchors from the trusted NTH publisher, which carry a `header`
 *     tag from 975,256 on (DECK-0001 §2.5). A header is used only after its
 *     double SHA-256, reversed, equals the anchor's `H`, and only from an
 *     anchor whose signature is NTH's (headerOfAnchor). The relay pool skips
 *     signature checks on 321 (lib/relay.ts getPool), so this checks it.
 *
 * Anchors are fetched by `authors` and `#B` for the heights a seed needs, never
 * through the stop index, which keeps the first anchor it saw for a height and
 * may hold one without a header. A height asked for and not found is marked
 * absent for a while, so a seed that needs it reads as waiting for blocks
 * instead of asking again on every frame.
 */

import { decodeCompactTarget, hashMeetsTarget, readRecord, reverse32, sha256d, wireHeader, HEADER_RECORD_SIZE } from '../hyperspace/headers'
import { bytesToHex, hexToBytes, type NostrEvent } from '../events'
import { verifyOnce } from '../verifiedSigs'

/** The NTH anchor publisher this client trusts for header times (DECK-0001 §2.5, "signed by a publisher the reader trusts"). */
export const NTH_PUBKEY = 'c6e74d44d41fce3b117c1129feacd182918e9fa3b3239579081de9172c4bf5e6'

/** A header checked against the `H` it hashes to. */
export interface VerifiedHeader {
  height: number
  /** Display-order block hash, 64 lowercase hex. */
  hash: string
  /** The header's `time` field, Unix seconds. */
  time: number
  /**
   * Whether the block is a landfall: its merkle root's plane bit is 0 (DECK-0001 v3 §1; a port's is 1). From the
   * header's own merkle root, so as verified as its time. Absent on a header kept before this was read.
   */
  landfall?: boolean
}

const HEX64 = /^[0-9a-f]{64}$/
const HEX160 = /^[0-9a-f]{160}$/
const DECIMAL = /^(0|[1-9][0-9]*)$/

/**
 * The least work a header's own `bits` may claim: a target with at least this
 * many leading zero bits (DECK-0001 §2.5, the proof-of-work SHOULD). Mainnet
 * has been past 72 since 2019; 64 is far below it and far above anything a
 * forger could mine for free.
 */
export const HEADER_MIN_ZERO_BITS = 64

function leadingZeroBits(bytes: Uint8Array): number {
  let n = 0
  for (const b of bytes) {
    if (b === 0) { n += 8; continue }
    return n + Math.clz32(b) - 24
  }
  return n
}

/** A wire header's `time`: bytes 68 to 71, little-endian. */
export function headerTimeOf(header: Uint8Array): number {
  return new DataView(header.buffer, header.byteOffset, header.byteLength).getUint32(68, true)
}

/**
 * Whether a wire header's block is a landfall: the plane bit of its merkle root is 0 (lib/hyperspace/stops.ts
 * planeOfMerkleRoot reads it as the last hex digit of the displayed root, which is the low bit of byte 36 here, the
 * root's first byte in the header's own order).
 */
export function headerLandfallOf(header: Uint8Array): boolean {
  return (header[36] & 1) === 0
}

/** A wire header's `bits`: bytes 72 to 75, little-endian. */
function headerBitsOf(header: Uint8Array): number {
  return new DataView(header.buffer, header.byteOffset, header.byteLength).getUint32(72, true)
}

/**
 * The header an anchor carries, verified, or null (DECK-0001 §2.5): a kind
 * 321 signed by NTH, with a decimal `B`, a 64-hex `H`, and exactly one
 * `header` tag of 160 lowercase hex whose double SHA-256, reversed, is `H`,
 * and whose hash meets the target its own `bits` encode, a target no easier
 * than HEADER_MIN_ZERO_BITS.
 */
export function headerOfAnchor(ev: Pick<NostrEvent, 'kind' | 'pubkey' | 'tags'> & Partial<NostrEvent>, verify: (ev: NostrEvent) => boolean = verifyOnce): VerifiedHeader | null {
  if (!ev || ev.kind !== 321 || ev.pubkey !== NTH_PUBKEY || !Array.isArray(ev.tags)) return null
  const first = (name: string): string | undefined => ev.tags.find((t) => Array.isArray(t) && t[0] === name && typeof t[1] === 'string')?.[1]
  const b = first('B')
  const h = first('H')
  if (b === undefined || !DECIMAL.test(b) || h === undefined || !HEX64.test(h)) return null
  const height = Number(b)
  if (!Number.isSafeInteger(height)) return null
  const headers = ev.tags.filter((t) => Array.isArray(t) && t[0] === 'header')
  if (headers.length !== 1 || typeof headers[0][1] !== 'string' || !HEX160.test(headers[0][1])) return null
  const bytes = hexToBytes(headers[0][1])
  const display = reverse32(sha256d(bytes))
  if (bytesToHex(display) !== h) return null
  const target = decodeCompactTarget(headerBitsOf(bytes))
  if (!target || leadingZeroBits(target) < HEADER_MIN_ZERO_BITS || !hashMeetsTarget(display, target)) return null
  // Last, as it is the dearest check: a Schnorr verification.
  let signed = false
  try { signed = verify(ev as NostrEvent) } catch { signed = false }
  if (!signed) return null
  return { height, hash: h, time: headerTimeOf(bytes), landfall: headerLandfallOf(bytes) }
}

/** One header blob's times and block hashes (display order, 32 bytes a block), from `start`. */
export interface BlobHeaders {
  start: number
  times: Uint32Array
  hashes: Uint8Array
  /** Each block's merkle-root plane bit, one byte a block: 0 a landfall, 1 a port (headerLandfallOf). Absent from a reader that did not read them. */
  planes?: Uint8Array
}

/**
 * Every header time and block hash of one header blob, or null when its chain
 * does not hold: each record is rebuilt into its wire header with the
 * previous block's hash, and the last block's hash must be
 * `finalHashDisplay`, the manifest's checkpoint (already checked against the
 * embedded list by the caller). The chain of hashes commits every header to
 * that checkpoint, so every time and hash in it is the real block's. Pure;
 * runs in the seeds worker.
 */
export function blobChainTimes(bytes: Uint8Array, count: number, prevHashDisplay: string, finalHashDisplay: string): { times: Uint32Array; hashes: Uint8Array; planes: Uint8Array } | null {
  if (bytes.byteLength !== count * HEADER_RECORD_SIZE || !HEX64.test(prevHashDisplay) || !HEX64.test(finalHashDisplay)) return null
  const times = new Uint32Array(count)
  const hashes = new Uint8Array(count * 32)
  const planes = new Uint8Array(count)
  let prev = reverse32(hexToBytes(prevHashDisplay))
  for (let i = 0; i < count; i++) {
    const rec = readRecord(bytes, i)
    times[i] = rec.time
    planes[i] = rec.merkleInternal[0] & 1
    prev = sha256d(wireHeader(rec, prev))
    hashes.set(reverse32(prev), i * 32)
  }
  return bytesToHex(reverse32(prev)) === finalHashDisplay ? { times, hashes, planes } : null
}

/** How long a height asked for and not found stays absent before it is asked for again. */
export const ABSENT_MS = 5 * 60_000
/** How long a height no relay answered for waits before it is asked again: not "absent", only not asked on every pass. */
export const UNANSWERED_MS = 30_000

/** Header times and hashes by height, as far as this page has them. */
export class HeaderBook {
  private times = new Map<number, number>()
  private hashes = new Map<number, string>()
  /** Whether each block NTH gave is a landfall, where its header said (VerifiedHeader landfall). */
  private landfalls = new Map<number, boolean>()
  /** Whole blobs, kept as their arrays: 50,000 heights each, never 50,000 map entries. */
  private blobs: BlobHeaders[] = []
  private absent = new Map<number, number>()
  private listeners = new Set<() => void>()
  private sinks = new Set<(header: VerifiedHeader) => void>()
  /** Rises whenever a header is added. */
  version = 0

  constructor(private now: () => number = () => Date.now()) {}

  private blobOf(height: number): BlobHeaders | undefined {
    return this.blobs.find((b) => height >= b.start && height < b.start + b.times.length)
  }

  time(height: number): number | undefined {
    const t = this.times.get(height)
    if (t !== undefined) return t
    const b = this.blobOf(height)
    return b ? b.times[height - b.start] : undefined
  }

  hash(height: number): string | undefined {
    const h = this.hashes.get(height)
    if (h !== undefined) return h
    const b = this.blobOf(height)
    return b ? bytesToHex(b.hashes.subarray((height - b.start) * 32, (height - b.start + 1) * 32)) : undefined
  }

  has(height: number): boolean { return this.times.has(height) || this.blobOf(height) !== undefined }

  /** Whether the block at a height is a landfall (VerifiedHeader landfall), or undefined while this page has no header that says. */
  landfall(height: number): boolean | undefined {
    const l = this.landfalls.get(height)
    if (l !== undefined) return l
    const b = this.blobOf(height)
    return b?.planes ? b.planes[height - b.start] === 0 : undefined
  }

  /** The highest height with a header, or null: the trusted tip, when the book is fed NTH's newest anchors. */
  top(): number | null {
    let top: number | null = null
    for (const h of this.times.keys()) if (top === null || h > top) top = h
    return top
  }

  /** True while a height was asked for and not found, less than ABSENT_MS ago. */
  isAbsent(height: number): boolean {
    const until = this.absent.get(height)
    return until !== undefined && until > this.now()
  }

  /** Asked for and not found: absent for `ms` (ABSENT_MS, or UNANSWERED_MS when no relay answered). */
  markAbsent(heights: Iterable<number>, ms = ABSENT_MS): void {
    const until = this.now() + ms
    for (const h of heights) if (!this.has(h)) this.absent.set(h, until)
  }

  /**
   * A verified header, fresh from NTH. One for a height already held with
   * another header replaces it (a newer anchor for that height), and the
   * sinks are told either way it changed (seedSources keeps it in IndexedDB).
   */
  add(header: VerifiedHeader): void {
    // The same header again changes nothing, unless it says now whether it is a landfall and the one held did not.
    const told = header.landfall !== undefined && this.landfalls.get(header.height) !== header.landfall
    if (this.times.get(header.height) === header.time && this.hashes.get(header.height) === header.hash && !told) return
    if (this.hashes.get(header.height) !== header.hash) this.landfalls.delete(header.height)
    this.times.set(header.height, header.time)
    this.hashes.set(header.height, header.hash)
    if (header.landfall !== undefined) this.landfalls.set(header.height, header.landfall)
    this.absent.delete(header.height)
    for (const s of this.sinks) s(header)
    this.bump()
  }

  /**
   * Headers kept from an earlier visit (seedsDb loadHeaders), verified when
   * they were first added. A height this page already has from NTH keeps the
   * page's own: the fresher one wins. The sinks are not told; they wrote these.
   */
  addCached(headers: readonly VerifiedHeader[]): void {
    let added = 0
    for (const h of headers) {
      if (this.times.has(h.height)) continue
      this.times.set(h.height, h.time)
      this.hashes.set(h.height, h.hash)
      if (typeof h.landfall === 'boolean') this.landfalls.set(h.height, h.landfall)
      this.absent.delete(h.height)
      added++
    }
    if (added > 0) this.bump()
  }

  /** Told of every header `add` takes in (not cached ones, not blobs, not test times). */
  onHeader(sink: (header: VerifiedHeader) => void): () => void {
    this.sinks.add(sink)
    return () => { this.sinks.delete(sink) }
  }

  /** Times from injected headers (tests), `times[i]` at `startHeight + i`. */
  addTimes(startHeight: number, times: ArrayLike<number>): void {
    for (let i = 0; i < times.length; i++) {
      this.times.set(startHeight + i, times[i])
      this.absent.delete(startHeight + i)
    }
    if (times.length > 0) this.bump()
  }

  /** A verified blob, whole (blobChainTimes). */
  addBlob(blob: BlobHeaders): void {
    if (blob.hashes.length !== blob.times.length * 32 || this.blobs.some((b) => b.start === blob.start)) return
    this.blobs.push(blob)
    for (const h of [...this.absent.keys()]) if (h >= blob.start && h < blob.start + blob.times.length) this.absent.delete(h)
    this.bump()
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  private bump(): void {
    this.version++
    for (const l of this.listeners) l()
  }
}

/** How many `#B` values one anchor query carries. */
export const B_PER_QUERY = 100

/**
 * A read of anchors, the relays' (seedSources anchorRead) or a test's: the
 * events, or the events and whether any relay answered (sent EOSE) at all.
 */
export type AnchorQuery = (filter: { kinds: number[]; authors: string[]; '#B': string[]; limit: number }) => Promise<NostrEvent[] | AnchorRead>

/** What a read of anchors brought, and whether any relay answered it (a plain list counts as answered). */
export interface AnchorRead { events: NostrEvent[]; answered: boolean }

/**
 * Fetch the headers of `heights` from NTH's anchors into `book`: by authors
 * and `#B`, a hundred heights a query, keeping only headers that verify. A
 * height that came back without one is marked absent. Heights the book
 * holds, or knows to be absent, are not asked for.
 *
 * A query that throws, or that no relay answered (seedSources anchorRead:
 * none sent EOSE in time, a relay still connecting or signing in, a refusal),
 * says nothing about whether a header exists, so its heights are held back
 * only UNANSWERED_MS, not ABSENT_MS: a pass after that asks again, rather
 * than reading as waiting for blocks for five minutes after a slow start, and
 * no pass asks on every tick while a relay is down. What it did bring is kept.
 */
export async function fetchAnchorHeaders(book: HeaderBook, heights: Iterable<number>, query: AnchorQuery, verify?: (ev: NostrEvent) => boolean, again: (height: number) => boolean = () => false): Promise<void> {
  // `again`: a height held already is asked for once more (one kept without saying whether it is a landfall).
  const want = [...new Set(heights)].filter((h) => h >= 0 && (again(h) || !book.has(h)) && !book.isAbsent(h)).sort((a, b) => a - b)
  /** False when no relay answered. */
  const ask = async (chunk: number[]): Promise<boolean> => {
    let read: AnchorRead
    try {
      const got = await query({ kinds: [321], authors: [NTH_PUBKEY], '#B': chunk.map(String), limit: chunk.length * 3 })
      read = Array.isArray(got) ? { events: got, answered: true } : got
    } catch { return false }
    for (const ev of read.events) {
      const header = headerOfAnchor(ev, verify)
      if (header && chunk.includes(header.height)) book.add(header)
    }
    return read.answered
  }
  const one = async (chunk: number[]): Promise<void> => {
    if (!(await ask(chunk))) { book.markAbsent(chunk, UNANSWERED_MS); return }
    // Asked once more, on their own, before they count as absent: several
    // anchors to a height (§2.5) can fill a query's limit before every height is in.
    const missing = chunk.filter((h) => !book.has(h))
    if (missing.length > 0 && missing.length < chunk.length && !(await ask(missing))) { book.markAbsent(missing, UNANSWERED_MS); return }
    book.markAbsent(chunk)
  }
  const chunks: number[][] = []
  for (let i = 0; i < want.length; i += B_PER_QUERY) chunks.push(want.slice(i, i + B_PER_QUERY))
  // A few queries at once: each is a round trip, and a batch is rarely more than a few hundred heights.
  for (let i = 0; i < chunks.length; i += QUERIES_AT_ONCE) await Promise.all(chunks.slice(i, i + QUERIES_AT_ONCE).map(one))
}

/** How many anchor queries fetchAnchorHeaders keeps open at once. */
export const QUERIES_AT_ONCE = 4

/**
 * NTH's newest anchors, verified, into the book. Returns the highest of them
 * this call verified, or null when NTH gave none: the tip NTH says now, never
 * one only kept from an earlier visit.
 */
export async function fetchNthTip(book: HeaderBook, query: (filter: { kinds: number[]; authors: string[]; limit: number }) => Promise<NostrEvent[]>, verify?: (ev: NostrEvent) => boolean): Promise<number | null> {
  let events: NostrEvent[] = []
  try { events = await query({ kinds: [321], authors: [NTH_PUBKEY], limit: 12 }) } catch { events = [] }
  let top: number | null = null
  for (const ev of events) {
    const header = headerOfAnchor(ev, verify)
    if (!header) continue
    book.add(header)
    if (top === null || header.height > top) top = header.height
  }
  return top
}
