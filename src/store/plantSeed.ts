/**
 * plantSeed.ts - what COMMIT does for a seed before its bag is written
 * (DECK-0008 §7, §8.1, §8.2), for the deploy in useShards.
 *
 * 1. The DNA: the one already signed for this text and these caps (this
 *    session, or one of yours on the relays), else a new one signed now. It
 *    goes to the relays first when it is not there yet: publishing a DNA is
 *    free, and a finder must be able to fetch it. LOCAL keeps it on this
 *    device, and BROADCAST sends it with the bag later (useShards).
 * 2. The seed at the clock block (NTH's newest anchor, already 6 deep, §4.1, §4.2), at the build
 *    cursor's point, its work mined in workers at its DNA's price with the
 *    committed target equal to that price. The deploy bar shows how far the
 *    mining is and about how long is left, and CANCEL stops it.
 *
 * The signer then signs the mined template unchanged, and the deploy checks
 * the work still holds on what came back.
 */

import { describeDuration, expectedTries, nonceTagged, type MineTemplate } from '../lib/avatarMine'
import { MineCancelled, mineInWorker, type AvatarMiner, type MineProgress } from '../lib/avatarWorker'
import { publishMany, query, relaySet } from '../lib/relay'
import { TOUR_BUILDS_NOTHING, tourBuildsNothing } from './tourBuilds'
import { attributed } from '../lib/client'
import type { EventTemplate, NostrEvent } from '../lib/events'
import type { Plane } from 'cyberspace-core'
import type { Position } from '../lib/space'
import { dnaMatches, dnaTemplate, draftPrice, dnaTextRefusal, readDnaText, seedTemplate, type SeedDraft } from '../lib/seeds/plant'
import { checkDna, idbDnaCache } from '../lib/seeds/dnaStore'
import { dnaResolver, nthTipThisVisit, refreshTrustedTip } from '../lib/seeds/seedSources'
import { clockAtAnchor } from '../lib/seeds/seedClock'
import { DNA_KIND, type SeedStand } from '../lib/seeds/seedItem'
import { knownPublicDna, listedDnaName } from '../lib/seeds/heldDna'
import { bindingOf, onSpeakeasySwitch } from '../lib/speakeasyRoute'

/** The name a seed draft goes by: its DNA's, or its title. Parsed once per text (plant.ts readDnaText). */
export function seedDraftName(draft: SeedDraft): string {
  if (draft.title.trim()) return draft.title.trim()
  const read = readDnaText(draft.text)
  return read.ok ? read.name : 'seed'
}

/** The miner: the NIP-13 workers (lib/avatarWorker.ts). Replaced in tests, where there is no Worker. */
let miner: AvatarMiner = mineInWorker
export function setSeedMiner(m: AvatarMiner | null): void {
  miner = m ?? mineInWorker
}

/** The planting being mined, if one is, and how to stop it. */
let mining: { pending: object; cancel: () => void } | null = null

/** Whether this pending deploy's seed is being mined now: CANCEL may stop it. */
export function isMining(pending: object | null): boolean {
  return pending !== null && mining?.pending === pending
}

/** Stop the mining, if any. The deploy's promise rejects with MineCancelled. */
export function cancelMining(): void {
  const m = mining
  mining = null
  m?.cancel()
}

/** "Mining the seed: 40%, about 3 s left" (or "any moment" past the expected work). */
export function miningNote(p: MineProgress, bits: number): string {
  const expected = expectedTries(bits)
  const pct = Math.min(99, Math.floor((p.tries / expected) * 100))
  if (p.tries >= expected || p.elapsedMs <= 0) return `Mining the seed: ${pct}%, any moment now`
  const rate = p.tries / (p.elapsedMs / 1000)
  return `Mining the seed: ${pct}%, ${describeDuration((expected - p.tries) / rate)} left`
}

/** DNAs signed or found this session, by author, caps and text: every later planting of the same DNA names the same one. */
const kept = new Map<string, NostrEvent>()
const keyOf = (owner: string, d: SeedDraft): string => `${owner}|${d.caps.vertices}.${d.caps.symbols}.${d.caps.generations}|${d.text}`

/** The first relay that takes an event, or null. */
async function publishTo(ev: NostrEvent): Promise<string | null> {
  // The tour publishes nothing (store/tourBuilds.ts): a seed's deploy is refused before this; nothing gets past it.
  if (tourBuildsNothing()) throw new Error(TOUR_BUILDS_NOTHING)
  const urls = relaySet()
  if (urls.length === 0) return null
  const sent = await publishMany(urls, ev)
  return sent.ok ? sent.accepted?.[0] ?? urls[0] : null
}

/** Why a held DNA no relay holds is not planted: a finder could not grow its seeds (DECK-0008 §8.2). */
export const HELD_DNA_PRIVATE = "This DNA isn't on the relays, so nobody else could grow its seeds."

/** The DNA this seed plants, on the relays when live, and the relay hint its `dna` tag names. */
export async function dnaFor(draft: SeedDraft, owner: string, live: boolean, createdAt: number, sign: (t: EventTemplate) => Promise<NostrEvent>): Promise<{ event: NostrEvent; hint: string }> {
  // A DNA by id: an original DNA the owner has published, that event for every seed of it (owner ruling 2026-11-10),
  // or one held in ITEMS (lib/seeds/heldDna.ts).
  if (draft.dnaId) {
    const v = await dnaResolver.resolve(draft.dnaId)
    if (v.state !== 'ok' || !dnaMatches(v.event, draft.text, draft.caps)) throw new Error('That DNA is not on your relays yet. Try again in a moment.')
    // No relay named that this client has not seen take it: the hint MAY be empty (§8.2). Every client ships the listed DNAs.
    if (listedDnaName(v.event.id) !== null) return { event: v.event, hint: '' }
    // A held DNA (one out of a chest) only when a relay holds it, LOCAL or not: a finder fetches it there. One hidden
    // in a chest is protected (§8.1 `-`), so no relay takes it from anyone but its author; carrying it in the seed's
    // bag instead is the owner's to rule (handoff, 2026-12-09).
    if (!knownPublicDna(v.event.id) && !(await onRelays(v.event.id))) throw new Error(HELD_DNA_PRIVATE)
    // Kept here, so this device grows its seed after a reload as well.
    void idbDnaCache.save(v.event)
    return { event: v.event, hint: '' }
  }
  const key = keyOf(owner, draft)
  let ev: NostrEvent | undefined = kept.get(key)
  // One of yours this device signed before, LOCAL or not, kept in IndexedDB: no second copy after a reload.
  if (!ev) {
    const stored = await idbDnaCache.all().catch(() => [] as NostrEvent[])
    const fits = stored.filter((e) => e.pubkey === owner && dnaMatches(e, draft.text, draft.caps) && checkDna(e, e.id).state === 'ok').sort((a, b) => a.created_at - b.created_at)
    // SPEAKEASY MODE: one signed inside a speakeasy stays there (lib/speakeasyRoute.ts bindingOf), and one the device
    // cannot say of (its bindings unread) is treated so too: outside, only one known to be bound nowhere is named again.
    for (const e of fits) if ((await bindingOf(owner, e.id)) === null) { ev = e; break }
  }
  if (!ev && live) {
    // One of yours already out there with this text and these caps: no second copy.
    const yours = await query({ kinds: [DNA_KIND], authors: [owner], limit: 200 }).catch(() => [] as NostrEvent[])
    ev = yours.filter((e) => dnaMatches(e, draft.text, draft.caps) && checkDna(e, e.id).state === 'ok').sort((a, b) => a.created_at - b.created_at)[0]
  }
  if (!ev) ev = await sign(dnaTemplate(draft.text, draft.caps, createdAt))
  kept.set(key, ev)
  // Grown here at once, and after a reload, LOCAL or not.
  dnaResolver.note(ev)
  void idbDnaCache.save(ev)
  if (!live) return { event: ev, hint: '' }
  const there = await query({ ids: [ev.id] }).catch(() => [] as NostrEvent[])
  // Already out there, on some relay of yours; which one is not known, so no hint (§8.2 lets it be empty).
  if (there.some((e) => e.id === ev!.id)) return { event: ev, hint: '' }
  const took = await publishTo(ev)
  if (!took) throw new Error('No relay took the DNA. Try again when one is reachable.')
  return { event: ev, hint: took }
}

/** Whether a relay of yours holds event `id`. A read that fails counts as no. */
export async function onRelays(id: string): Promise<boolean> {
  // Every relay, hung ones too, as the DNA resolver asks (lib/seeds/seedSources.ts).
  const there = await query({ ids: [id], kinds: [DNA_KIND] }, { evenHung: true }).catch(() => [] as NostrEvent[])
  return there.some((e) => e.id === id)
}

/** What the deploy passes in. */
export interface PlantContext {
  at: Position
  plane: Plane
  createdAt: number
  owner: string
  live: boolean
  sign: (t: EventTemplate) => Promise<NostrEvent>
  /** Whether this planting is still the deploy lined up: once another replaces it, its mining stops. */
  current: () => boolean
  /** How the bloom stands, from the deploy bar's TURN, SNAP TO EARTH and FINE ROTATION (§5.7), as the tags write it. */
  stand?: SeedStand
  note: (n: string) => void
  mining: (on: boolean) => void
}

/**
 * The seed's template with its work: the DNA ready, the planted block the
 * clock's, the nonce mined at the DNA's price. Throws MineCancelled on CANCEL.
 */
export async function plantedTemplate(pending: { type: 'seed'; seed: SeedDraft }, o: PlantContext): Promise<EventTemplate> {
  const draft = pending.seed
  const refusal = dnaTextRefusal(draft.text)
  const price = draftPrice(draft)
  if (refusal || price === null) throw new Error(refusal ?? 'Its size limit is out of range.')
  o.note('Getting the DNA ready')
  const dna = await dnaFor(draft, o.owner, o.live, o.createdAt, o.sign)
  // The writer's clock block (§4.2): the tip this client trusts, NTH's newest verified anchor, asked
  // for now (a tab left idle may hold an old one). NTH publishes a block only once it is 6 deep, so
  // that anchor is the clock block itself (seedClock clockAtAnchor, §4.1), not 6 more below it.
  // NTH's own answer this visit, never the tip kept from an earlier one (seedSources nthTipThisVisit).
  await refreshTrustedTip(null, Date.now(), true)
  const tip = nthTipThisVisit()
  if (tip === null) throw new Error('No block yet to plant at. Try again in a moment.')
  if (!o.current()) throw new MineCancelled()
  // Attributed before it is mined (lib/client.ts): the signer adds no client tag to a
  // template that names one, so the work, done over every tag, still holds on what it signs.
  const template = attributed(seedTemplate({ dnaId: dna.event.id, relayHint: dna.hint, planted: clockAtAnchor(tip), scale: draft.scale, at: o.at, plane: o.plane, title: draft.title, createdAt: o.createdAt, ...(o.stand ? { stand: o.stand } : {}) }))
  o.note('Mining the seed')
  o.mining(true)
  const mineable: MineTemplate = { pubkey: o.owner, created_at: template.created_at, kind: template.kind, tags: template.tags, content: template.content }
  const job = miner(mineable, price, (p) => {
    // Replaced by another deploy (BUILD stays up while it mines): stop, and say nothing on the new one's bar.
    if (!o.current()) { job.cancel(); return }
    o.note(miningNote(p, price))
  })
  mining = { pending, cancel: job.cancel }
  try {
    const found = await job.done
    return nonceTagged(template, found.nonce, price)
  } finally {
    if (mining?.pending === pending) mining = null
    o.mining(false)
  }
}

// SPEAKEASY MODE: the DNAs kept this session are the last source's: entering, switching or EXIT forgets them.
onSpeakeasySwitch(() => { kept.clear() })

/** For tests: forget the DNAs kept this session. */
export function forgetKeptDnas(): void {
  kept.clear()
}
