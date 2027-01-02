/**
 * nameRecord.test.ts - public name records (DECK-0010 §8.19.12) against decks/marker-names-vectors.json at cyberspace
 * master: the lookups where a viewer stands and across near faces, every record case of §8.19.12.6 with its verdict
 * key, which name a viewer sees (the Stack, verified in order), the two-step fetch paging past junk and the cap, what
 * a relay accepts, the signs in a Grid bag and when they are drawn, the 64 signs bound, the mute and the size bound.
 * The real Lattice record's proof is checked for real (Level 1, nameProof.ts); stand-in records carry their verdicts.
 */

import { describe, expect, it } from 'vitest'
import { getEventHash } from 'nostr-tools/pure'
import v from './fixtures/marker-names-vectors.json'
import type { NostrEvent } from '../../events'
import type { Position } from '../../space'
import { checkMarkerTags, type Marker } from '../markerEntry'
import { checkNamePrice, classifyNameFailures, verifyNameLevel1 } from '../nameProof'
import {
  ALT_MAX_BYTES, CLOCK_SLACK_S, FACE_REACH, FETCH_BUDGET, MAX_PAID_FAILURES, MAX_SIGNS, NAME_RECORD_KIND, NAME_RELAY_CAP_BYTES, PAGE_LIMIT,
  STRANGER_LIMIT, altProblem, checkNameRecord, drawSigns, escapedMessageBytes, eventJsonBytes, eventMessageBytes, fetchNameRecords, knownQuery,
  nameLookup, nameLookupsAt, nameMuteTag, nameRecordTemplate, namesWhereStanding, nearFaceNames, ownerRecordFor, pickName, regionBaseHex,
  relayAccepts, signDrawn, strangerCheck, verdictKey, type NameFilter, type NameMutes, type NameRecord, type NameVerdict,
} from '../nameRecord'
import { PUBLIC_TIERS, SIGN_ROOM_HEIGHT, TIER_NAMES } from '../markerTiers'

type Ev = NostrEvent & { verdict?: string; sig_ok?: boolean }
const pos = (p: { x: string; y: string; z: string }): Position => ({ x: BigInt(p.x), y: BigInt(p.y), z: BigInt(p.z) })
const AT = pos(v.lookups.at)
const T = 1798761600
const NOW = T + 3600
const rec = Object.fromEntries(v.records.map((r) => [r.name, r]))
const byId = new Map<string, Ev>(v.records.map((r) => [r.event.id, r.event as Ev]))
const OWNER = v.proof_h20.pubkey
const here = namesWhereStanding(AT)
const D20 = here[0].d
const sigOk = (e: NostrEvent): boolean => (e as Ev).sig_ok ?? true
const withSig = (e: Omit<Ev, 'sig'>): Ev => ({ sig: '', ...e }) as Ev

/** Level 1 of a real record, once per verdict key, as a reader caches it. */
const cache = new Map<string, NameVerdict>()
const realVerdict = (e: NostrEvent): NameVerdict => {
  const k = verdictKey(e)
  if (!cache.has(k)) {
    const t = (n: string) => e.tags.find((x) => x[0] === n)?.[1]
    cache.set(k, classifyNameFailures(verifyNameLevel1({ pubkey: e.pubkey, tier: Number(t('tier')), baseHex: t('base')!, title: t('title')!, proof: t('proof'), mn: t('mn'), mp: t('mp') })))
  }
  return cache.get(k)!
}
const realPrice = (r: NameRecord): string[] => checkNamePrice({ pubkey: r.owner, tier: r.tier, baseHex: r.base, title: r.title, proof: r.proof, mn: r.mn, mp: r.mp })

describe('constants', () => {
  it('match the vectors', () => {
    const c = v.constants
    expect(c.record_kind).toBe(NAME_RECORD_KIND)
    expect(c.public_tiers.map(Number)).toEqual([...PUBLIC_TIERS])
    for (const [t, n] of Object.entries(c.tier_names)) expect(TIER_NAMES[Number(t) as 20]).toBe(n)
    expect(c.sign_room_height).toBe(SIGN_ROOM_HEIGHT)
    expect(c.max_paid_failures).toEqual({ 20: MAX_PAID_FAILURES[20], 24: MAX_PAID_FAILURES[24], 30: MAX_PAID_FAILURES[30] })
    expect([c.stranger_limit, c.page_limit, c.fetch_budget, c.max_signs, c.alt_max_bytes, c.clock_slack_seconds, c.face_reach_gibsons])
      .toEqual([STRANGER_LIMIT, PAGE_LIMIT, FETCH_BUDGET, MAX_SIGNS, ALT_MAX_BYTES, CLOCK_SLACK_S, FACE_REACH])
  })
})

describe('lookups', () => {
  it('names the three regions where a viewer stands', () => {
    expect(here.map((r) => ({ tier: String(r.tier), name: r.name, base: r.base, d: r.d }))).toEqual(v.lookups.here.map((r) => ({ tier: r.tier, name: r.name, base: r.base, d: r.d })))
    for (const r of v.lookups.here) expect(regionBaseHex(pos(r), Number(r.tier))).toBe(r.base)
    expect(nearFaceNames(AT)).toEqual([])
    expect(nameLookupsAt(AT)).toEqual(v.lookups.query['#d'])
  })
  it('asks across a face within 64 gibsons, and never past the end of an axis', () => {
    const near = pos(v.lookups.near_faces.at)
    expect(nearFaceNames(near).map((f) => ({ ...f, tier: String(f.tier) }))).toEqual(v.lookups.near_faces.far)
    expect(nameLookupsAt(near)).toEqual(v.lookups.near_faces.query['#d'])
    expect(nearFaceNames(pos(v.lookups.axis_end.at))).toEqual([])
  })
})

describe('records (§8.19.12.6 checks 1, 3, 4)', () => {
  for (const r of v.records) {
    it(`${r.name}`, () => {
      const c = checkNameRecord(r.event as NostrEvent, NOW, () => true)
      expect(c.ok, r.note).toBe(r.valid)
      if (c.ok) expect(c.standing).toBe(r.standing)
      else expect(c.reason).toBe(r.reason)
      expect(verdictKey(r.event as NostrEvent)).toBe(r.verdict_key)
      if ('proof' in r && r.proof) expect(realVerdict(r.event as NostrEvent) === 'pass' ? 'accept' : 'reject').toBe(r.proof)
    })
  }

  it('drops a record whose id or signature fails (check 1)', () => {
    const e = rec['standing'].event as NostrEvent
    expect(checkNameRecord({ ...e, content: 'changed' }, NOW, () => true)).toEqual({ ok: false, reason: 'id' })
    expect(checkNameRecord(e, NOW, () => false)).toEqual({ ok: false, reason: 'signature' })
  })

  it('writes the record the vectors hold, tag for tag', () => {
    const e = rec['standing'].event as NostrEvent
    const t = (n: string) => e.tags.find((x) => x[0] === n)![1]
    const tpl = nameRecordTemplate({ tier: 20, baseHex: t('base'), title: t('title'), description: e.content, placed: T, createdAt: T, proof: { proof: t('proof'), mn: t('mn'), mp: t('mp') } })
    expect(tpl.tags).toEqual(e.tags)
    expect(getEventHash({ ...tpl, pubkey: e.pubkey })).toBe(e.id)
    const out = nameRecordTemplate({ tier: 20, baseHex: t('base'), title: t('title'), description: e.content, placed: T, createdAt: T + 900, out: true, alt: null })
    expect(out.tags.map((x) => x[0])).toEqual(['d', 'version', 'tier', 'base', 'title', 'placed', 'status'])
  })
})

// Stand-in records, as marker-names-vectors.mjs makes them (section 9).
const L20 = v.lookups.here[0], L30 = v.lookups.here[2]
const stand = (owner: string, placed: number, title: string, o: { created?: number; verdict?: string; out?: boolean; sig?: boolean; tier?: number } = {}): Ev => {
  const tier = o.tier ?? 20
  const R = tier === 30 ? L30 : L20
  const e = {
    kind: NAME_RECORD_KIND, pubkey: owner, created_at: o.created ?? placed, content: '',
    tags: [['d', R.d], ['version', '1'], ['tier', String(tier)], ['base', R.base], ['title', title], ['placed', String(placed)],
      ...(o.out ? [['status', 'out']] : [['proof', 'stand-in'], ['mn', 'stand-in'], ['mp', 'stand-in']])],
  }
  const id = getEventHash(e)
  return withSig({ ...e, id, verdict: o.verdict ?? 'ok', sig_ok: o.sig ?? true })
}
const standVerdict = async (r: NameRecord): Promise<NameVerdict> => {
  const s = (r.event as Ev).verdict
  return s === 'ok' ? 'pass' : s === 'residue' || s === 'path' ? 'paid-fail' : 'free-fail'
}
const viewOf = (x: { viewer: string; follows?: string[]; mutedOwners?: string[]; mutedRecords?: string[]; setAside?: string[] }, d = D20) => ({
  viewer: x.viewer, follows: new Set(x.follows ?? []), off: new Set(x.setAside ?? []),
  mutes: { owners: new Set(x.mutedOwners ?? []), records: new Set((x.mutedRecords ?? []).map((o) => `${o}:${d}`)) } as NameMutes,
})

describe('which name a viewer sees (§8.19.12.7)', () => {
  for (const c of v.order) {
    it(c.name, async () => {
      const recs = c.records.map((r) => ({ sig: '', ...r }) as Ev)
      const picked = await pickName(recs, { ...viewOf(c.viewer), nowS: NOW, verifySig: sigOk, verify: standVerdict })
      expect(picked.seen ? { owner: picked.seen.owner, title: picked.seen.title } : null, c.note).toEqual(c.seen)
      expect(picked.order.map((r) => r.owner)).toEqual(c.order)
      expect(picked.tried.map((t) => ({ owner: t.owner, ok: t.verdict === 'pass' }))).toEqual(c.tried.map((t) => ({ owner: t.owner, ok: t.ok })))
    })
  }
})

// The fetch (section 9 of the generator): a relay answers newest first, then the lower id, at most limit, none newer than until.
const pk = (i: number): string => i.toString(16).padStart(64, '0')
const relayOf = (recs: Ev[], clamp = Infinity) => {
  const sorted = [...recs].sort((a, b) => b.created_at - a.created_at || (a.id < b.id ? -1 : 1))
  return async (f: NameFilter): Promise<Ev[]> => {
    if (f.authors) return recs.filter((e) => f.authors!.includes(e.pubkey) && f['#d'].includes(e.tags[0][1]))
    return sorted.filter((e) => f['#d'].includes(e.tags[0][1]) && (f.until === undefined || e.created_at <= f.until)).slice(0, Math.min(f.limit ?? Infinity, clamp))
  }
}
const standPrice = (r: NameRecord): string[] => {
  const s = (r.event as Ev).verdict
  return s === 'form' ? ['form:mp'] : s === 'price' ? ['price'] : []
}
const many = (n: number, from: number, o: { verdict?: string; tier?: number; created?: (i: number) => number; placed?: (i: number) => number; out?: boolean } = {}): Ev[] =>
  Array.from({ length: n }, (_, k) => {
    const i = from + k
    return stand(pk(i), (o.placed ?? ((j) => T + 100 + j))(i), `Owner ${i}`, { verdict: o.verdict, tier: o.tier, created: (o.created ?? ((j) => T + 100 + j))(i), out: o.out })
  })
const honest = stand(pk(99999), T, 'Honest Stranger', { created: T })
const back = { tier: 30, verdict: 'residue', placed: (i: number) => T - 1000 + i }
const good30 = stand(pk(999), T, 'Late But Real', { tier: 30, created: T })
const fetchRecs: Record<string, [Ev[], number?]> = {
  'junk ahead, paged past': [[honest, ...many(300, 1, { verdict: 'price' }), ...many(20, 301, { created: () => NOW + 86400 }), ...many(40, 321, { out: true })]],
  'a relay that answers 100 at most': [[honest, ...many(600, 1, { verdict: 'price' })], 100],
  'junk past the budget': [[honest, ...many(1100, 1, { verdict: 'form' })]],
  'a flood that pays the price': [[honest, ...many(300, 1, { verdict: 'residue', placed: (i) => T - 1000 + i })]],
  'the same flood, following the honest owner': [[honest, ...many(300, 1, { verdict: 'residue', placed: (i) => T - 1000 + i })]],
  '70 paid failures ahead': [[...many(70, 1, back), good30]],
  '300 cheap failures and 63 paid ones ahead': [[...many(150, 1, { ...back, verdict: 'form' }), ...many(150, 151, { ...back, verdict: 'price' }), ...many(63, 301, back), good30]],
  'following the good record\'s owner': [[...many(70, 1, back), good30]],
}
const V = 'f'.repeat(64)

describe('fetching strangers\' records, and the cap (§8.19.12.2, §8.19.12.7)', () => {
  it('asks its own and its follows\' records first, with no limit, then pages of 256', async () => {
    expect(knownQuery(nameLookupsAt(AT), v.fetches.viewer, v.fetches.follows)).toEqual(v.fetches.known_query)
    const asked: NameFilter[] = []
    await fetchNameRecords({ ds: [D20], viewer: V, follows: [], check: () => 'held', query: async (f) => { asked.push(f); return [] } })
    expect(asked[1]).toEqual(v.fetches.stranger_page)
  })

  for (const c of [...v.fetches.cases, ...v.cap.cases] as { name: string; follows: string[]; relay_records: number; relay_page_clamp?: number; pages: number; downloaded: number; ended: string; dropped: Record<string, number>; held: number; honest_held?: boolean; tried: number; paid_failures: number; seen: { owner: string; title: string } | null }[]) {
    it(c.name, async () => {
      const [recs, clamp] = fetchRecs[c.name]
      expect(recs.length).toBe(c.relay_records)
      expect(clamp).toBe(c.relay_page_clamp)
      const d = recs[recs.length - 1].tags[0][1]
      const view = viewOf({ viewer: V, follows: c.follows }, d)
      const got = await fetchNameRecords({ ds: [d], viewer: V, follows: c.follows, query: relayOf(recs, clamp), check: strangerCheck({ nowS: NOW, verifySig: sigOk, mutes: view.mutes, price: standPrice }) })
      const w = got.regions.get(d)!
      expect({ pages: w.pages, downloaded: w.downloaded, ended: w.ended, held: w.held.length, dropped: w.dropped }).toEqual({ pages: c.pages, downloaded: c.downloaded, ended: c.ended, held: c.held, dropped: c.dropped })
      if (c.honest_held !== undefined) expect(w.held.includes(honest)).toBe(c.honest_held)
      const picked = await pickName([...got.known, ...w.held], { ...view, nowS: NOW, verifySig: sigOk, verify: standVerdict })
      expect(picked.tried.length).toBe(c.tried)
      expect(picked.paidFailures).toBe(c.paid_failures)
      expect(picked.seen ? { owner: picked.seen.owner, title: picked.seen.title } : null).toEqual(c.seen)
    })
  }
})

describe('what a relay accepts (§8.19.12.9)', () => {
  // The one record the vectors name by id alone: the standing record with its mp one block short.
  const short = (() => {
    const e = rec['standing'].event as NostrEvent
    const s = { ...e, tags: e.tags.map((t) => (t[0] === 'mp' ? ['mp', t[1].slice(0, -128)] : t)) }
    return { ...s, id: getEventHash(s) }
  })()
  for (const c of v.relay) {
    it(c.name, () => {
      const ev = byId.get(c.event) ?? (short.id === c.event ? short : undefined)
      expect(ev).toBeDefined()
      const r = relayAccepts(ev!, NOW, () => c.holds_a_record, realPrice)
      expect(r.ok, c.note).toBe(c.ok)
      if (!r.ok) expect(r.reason).toBe(c.reason)
    })
  }
})

describe('signs (§8.19.12.4)', () => {
  const C_AT = (v.signs[0].entry.tags.find((t) => t[0] === 'C') as string[])[1]
  const readSign = (e: object, h = 12): Marker | null => checkMarkerTags(e as NostrEvent, { bagPubkey: (e as NostrEvent).pubkey, bagCreatedAt: T, roomBase: AT, roomHeight: h, nowS: T })
  for (const s of v.signs) {
    it(`sign: ${s.name}`, () => {
      const m = readSign(s.entry, s.bag_height)
      expect(m !== null, s.note).toBe(s.valid)
      if (m) { expect(m.tier).toBe(Number(s.tier)); expect(!m.out).toBe(s.standing) }
    })
  }

  for (const c of v.draw) {
    it(`draw: ${c.name}`, () => {
      const sign = readSign(c.sign)!
      const recs = c.records.map((id) => byId.get(id)!)
      const mv = c.mutes as { mutedOwners?: string[]; mutedRecords?: Record<string, string[]> }
      const mutes: NameMutes = { owners: new Set(mv.mutedOwners ?? []), records: new Set(Object.entries(mv.mutedRecords ?? {}).flatMap(([d, os]) => os.map((o) => `${o}:${d}`))) }
      const record = ownerRecordFor(sign, recs)
      const r = signDrawn(sign, record, record ? realVerdict(record) : null, { nowS: NOW, mutes })
      expect(r.draw, c.note).toBe(c.draw)
      if (r.draw) expect({ title: r.title, description: r.description }).toEqual({ title: c.title, description: c.description })
      else expect(r.reason).toBe(c.reason)
    })
  }

  it('checks at most 64 signs of a tier in a Grid, follows first', () => {
    const signOf = (owner: string): Marker => {
      const e = { kind: 3346, pubkey: owner, created_at: T, content: 'Where the long rides end.\nKeep your lights low.', tags: [['version', '1'], ['tier', '20'], ['C', C_AT], ['title', 'Straylight'], ['placed', String(T)], ['-']] }
      return readSign({ ...e, id: getEventHash(e) })!
    }
    const signs = [...Array.from({ length: 70 }, (_, i) => ({ sign: signOf(pk(i + 1)), bag: { created_at: T + i, id: pk(i + 1) } })), { sign: signOf(pk(500)), bag: { created_at: T + 999, id: pk(500) } }]
    const records = signs.map(({ sign }) => stand(sign.owner, T, `Name ${parseInt(sign.owner, 16)}`))
    const bound = drawSigns(signs, {
      viewer: V, follows: new Set([pk(500)]), nowS: NOW,
      recordOf: (s) => ownerRecordFor(s, records), verdictOf: (r) => ((r as Ev).verdict === 'ok' ? 'pass' : 'free-fail'),
    })
    const b = v.sign_bound
    expect({ checked: bound.checked, drawn: bound.drawn.length, first: bound.drawn[0].owner, last: bound.drawn.at(-1)!.owner }).toEqual({ checked: b.checked, drawn: b.drawn, first: b.first_drawn, last: b.last_drawn })
  })
})

describe('the mute and the size bound', () => {
  it('mutes one owner\'s name of one region with a private marker tag', () => {
    expect(nameMuteTag(OWNER, D20)).toEqual(v.mute.tag)
    expect(JSON.stringify([nameMuteTag(OWNER, D20)])).toBe(v.mute.private_items_plaintext)
  })

  it('keeps the longest Sector record under the relay cap', () => {
    const R30 = v.lookups.here[2]
    const e = {
      id: 'f'.repeat(64), pubkey: 'f'.repeat(64), created_at: 9999999999, kind: NAME_RECORD_KIND,
      tags: [['d', 'f'.repeat(64)], ['version', '1'], ['tier', '30'], ['base', 'f'.repeat(64)], ['title', '😀'.repeat(32)], ['placed', '9999999999'],
        ['proof', 'f'.repeat(64)], ['mn', 'f'.repeat(16)], ['mp', 'f'.repeat(v.size_bound.mp_length)], ['alt', '"'.repeat(280)]],
      content: '😀'.repeat(280), sig: 'f'.repeat(128),
    }
    const s = v.size_bound
    expect(eventJsonBytes(e)).toBe(s.event_json_bytes)
    expect(eventMessageBytes(e)).toBe(s.event_message_bytes)
    expect(escapedMessageBytes(e)).toBe(s.escaped_event_message_bytes)
    expect(s.relay_cap_bytes).toBe(NAME_RELAY_CAP_BYTES)
    expect(escapedMessageBytes(e)).toBeLessThan(NAME_RELAY_CAP_BYTES)
    expect(altProblem('"'.repeat(280))).toBeNull()
    const real = { ...e, created_at: NOW, tags: e.tags.map((t) => (t[0] === 'd' ? ['d', nameLookup(30, R30.base)] : t[0] === 'base' ? ['base', R30.base] : t[0] === 'placed' ? ['placed', String(NOW)] : t)) }
    expect(checkNameRecord({ ...real, id: getEventHash(real) }, NOW, () => true)).toMatchObject({ ok: true, standing: true })
  })
})
