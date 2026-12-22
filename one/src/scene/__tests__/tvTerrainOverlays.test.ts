/**
 * tvTerrainOverlays.test.ts - TERRAIN's words on Cyberspace TV (the TERRAIN
 * plan, step 7): the chiron says what a BUILDING beat did, a first survey
 * gets its card, a blueprint record its NEW BLUEPRINT card.
 *
 * - The chiron: SURVEYING, MINING · 37 BLOCKS, BUILDING · 12 BLOCKS, BUILDING
 *   before it is known; only for a beat that played.
 * - The survey card: only while a first survey's beat that played is the last
 *   played, in its TERRAIN shot; the ground's name, its hardness and the date,
 *   or PLOT for a developed one; painted on the segment's panel.
 * - The blueprint card: read from a record only with TERRAIN on TV, never one
 *   tagged no-broadcast or malformed, never its prize; painted with its name,
 *   box and maker.
 */

import { describe, expect, it, vi } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)) }, removeItem: (k: string) => { mem.delete(k) }, clear: () => mem.clear() }
}
vi.mock('../../lib/relay', () => ({ query: async () => [], queryEach: async () => [], queryAny: async () => [], publish: async () => ({ ok: true }), publishMany: async () => ({ ok: true }), relaySet: () => [] }))

import type { Filter } from 'nostr-tools'
import { TvPainter, chironDoing, stayLabel, surveyItem, type TvAssets, type TvPicture } from '../tvPainter'
import type { Beat, Shot, StayEdit, TapeItem } from '../../lib/tv/director'
import { TapeReader, itemOf } from '../../lib/tv/tape'
import { BLUEPRINT_RECORD_KIND, PRIZE_MARK, RECORD_MAX_BYTES, recordRefusal, serializedLength, sheetShape } from '../../lib/blueprint/format'
import { makeBlueprint, recordFits } from '../../lib/blueprint/make'
import { holdBroadcastWhile, withNoBroadcast } from '../../lib/noBroadcast'
import type { NostrEvent } from '../../lib/events'
import type { RelayAnswer } from '../../lib/relayOutcome'

const P = { x: 1n, y: 2n, z: 3n }
const beat = (at: number, o: Partial<Beat> = {}): Beat => ({ id: `${at}`.padStart(64, '0'), pubkey: 'ann', at, action: { type: 'hop', name: 'hop', role: 'base', position: P, plane: 0 } as never, from: { position: P, plane: 0 }, ...o })
const trip = (beats: Beat[]): Shot => ({ id: beats[0].id, kind: 'trip', pubkey: 'ann', beats, start: beats[0].at, end: beats[beats.length - 1].at, offsets: beats.map((_, i) => 1.2 + i), length: beats.length + 4 })
const stay = (at: number, edit?: StayEdit): Beat => beat(at, { stay: true, accepted: true, ...(edit ? { edit } : {}) })

describe('the chiron for TERRAIN work', () => {
  it('says what the layer did, with counts, and BUILDING before it is known', () => {
    expect(stayLabel({})).toBe('BUILDING')
    expect(stayLabel({ edit: { kind: 'survey', placed: 0, removed: 0 } })).toBe('SURVEYING')
    expect(stayLabel({ edit: { kind: 'mine', placed: 0, removed: 37 } })).toBe('MINING · 37 BLOCKS')
    expect(stayLabel({ edit: { kind: 'build', placed: 1, removed: 0 } })).toBe('BUILDING · 1 BLOCK')
    expect(stayLabel({ edit: { kind: 'build', placed: 1234, removed: 0 } })).toBe('BUILDING · 1,234 BLOCKS')
    const s = trip([beat(100), stay(130, { kind: 'mine', placed: 2, removed: 40 })])
    expect(chironDoing(s, 2, true)).toBe('MINING · 40 BLOCKS')
    // Not played (not the TERRAIN scene): the move before it speaks.
    expect(chironDoing(s, 2, false)).toMatch(/^HOP/)
  })
})

const facts = { ground: 'Temperate', rock: 4, hardness: 12, surveyed: 1_790_000_000, developed: false }

describe('the survey card', () => {
  it('only while a first survey that played is the last beat played, in its TERRAIN shot', () => {
    const s = trip([beat(100), stay(130, { kind: 'survey', placed: 0, removed: 0, survey: facts }), beat(150)])
    const pic = (played: number, terrain: boolean): Pick<TvPicture, 'shot' | 'played' | 'terrain'> => ({ shot: s, played, terrain: terrain ? { shot: s.id } : null })
    expect(surveyItem(pic(2, true))).toMatchObject({ kind: 'survey', ground: 'Temperate', hardness: 12 })
    expect(surveyItem(pic(1, true))).toBeNull()
    expect(surveyItem(pic(3, true))).toBeNull()
    expect(surveyItem(pic(2, false))).toBeNull()
    const notAccepted = trip([beat(100), beat(130, { stay: true, edit: { kind: 'survey', placed: 0, removed: 0, survey: facts } })])
    expect(surveyItem({ shot: notAccepted, played: 2, terrain: { shot: notAccepted.id } })).toBeNull()
  })

  it('is painted with the ground, its hardness and the date, or as a PLOT', () => {
    const texts = paintTexts(trip([beat(100), stay(130, { kind: 'survey', placed: 0, removed: 0, survey: facts })]), 2)
    expect(texts).toContain('SURVEYED')
    expect(texts).toContain('TEMPERATE')
    expect(texts.some((t) => /^HARDNESS 12 OF 16 · \d+ [A-Z]{3} \d{4}$/.test(t))).toBe(true)
    const plot = paintTexts(trip([beat(100), stay(130, { kind: 'survey', placed: 0, removed: 0, survey: { ...facts, ground: 'Open', rock: null, hardness: null, developed: true } })]), 2)
    expect(plot).toContain('PLOT')
    expect(plot).toContain('DEVELOPED')
    expect(plot.some((t) => /^\d+ [A-Z]{3} \d{4}$/.test(t))).toBe(true)
    // A plot has no ground to name.
    expect(plot).not.toContain('OPEN')
  })
})

/** A record as the maker publishes it (lib/blueprint/format.ts recordTemplate): a 2x1x1 box, one cell revealed and one smoke. */
function record(o: { tags?: string[][]; title?: string } = {}): NostrEvent {
  const sheet = { ...sheetShape({ size: [2, 1, 1], cells: new Uint16Array([4, 4]) }, (i) => i === 0), lock: 'standard', prize: { reveal: 'hidden' } }
  return {
    id: 'b'.repeat(64), pubkey: 'c'.repeat(64), created_at: 1_790_000_100, kind: BLUEPRINT_RECORD_KIND,
    tags: [['d', 'd'.repeat(64)], ['version', '1'], ['encrypted', 'aes-256-gcm', 'AAAA', PRIZE_MARK], ['title', o.title ?? 'Tower'], ['alt', 'A Cyberspace blueprint.'], ...(o.tags ?? [])],
    content: JSON.stringify(sheet), sig: '0'.repeat(128),
  }
}

describe('a blueprint sealed in the tutorial', () => {
  it('carries the no-broadcast tag and still passes every reader check, its size measured with room for the tag', async () => {
    const off = holdBroadcastWhile(() => true)
    try {
      const a = { size: [1, 1, 1] as [number, number, number], cells: Uint16Array.from([1]) }
      const made = await makeBlueprint({ arrangement: a, shown: () => true, title: 'Lamp', prize: { type: 'sno', payload: { v: 2 } }, reveal: 'hidden', lock: 'standard' },
        async (t) => ({ ...withNoBroadcast(t), id: 'f'.repeat(64), pubkey: 'b'.repeat(64), sig: 'c'.repeat(128) }))
      if ('refused' in made) throw new Error(made.refused)
      expect(made.record.tags.some((t) => t[0] === 'no-broadcast')).toBe(true)
      expect(recordRefusal(made.record)).toBeNull()
      // And TV never shows it.
      expect(itemOf(made.record as unknown as NostrEvent)).toBeNull()
    } finally { off() }
  }, 60_000)

  it('a template that fits only without the tag does not fit (recordFits keeps room for it)', () => {
    const base = { kind: BLUEPRINT_RECORD_KIND, created_at: 1_790_000_000, tags: [['d', 'd'.repeat(64)]], content: '' }
    const empty = serializedLength({ ...base, id: '0'.repeat(64), pubkey: '0'.repeat(64), sig: '0'.repeat(128) })
    const justUnder = { ...base, content: 'x'.repeat(RECORD_MAX_BYTES - empty) }
    expect(serializedLength({ ...justUnder, id: '0'.repeat(64), pubkey: '0'.repeat(64), sig: '0'.repeat(128) })).toBe(RECORD_MAX_BYTES)
    expect(recordFits(justUnder)).toBe(false)
    expect(recordFits({ ...base, content: 'x'.repeat(RECORD_MAX_BYTES - empty - 40) })).toBe(true)
  })
})

describe('the NEW BLUEPRINT card', () => {
  it('a record reads as its name, box and what a finder sees; never one tagged no-broadcast or malformed, and never the prize', () => {
    const item = itemOf(record()) as Extract<TapeItem, { kind: 'blueprint' }>
    expect(item).toMatchObject({ kind: 'blueprint', title: 'Tower', size: [2, 1, 1] })
    expect(item.cells).toEqual([4, null])
    expect(JSON.stringify(item)).not.toContain('AAAA')
    expect(itemOf(record({ tags: [['no-broadcast']] }))).toBeNull()
    expect(itemOf({ ...record(), content: '{"size":' })).toBeNull()
  })

  it('the tape asks for records only with TERRAIN on TV', async () => {
    const asked: Filter[] = []
    const ask = async (f: Filter): Promise<RelayAnswer[]> => { asked.push(f); return [{ url: 'wss://relay.test', outcome: 'answered', events: [] }] }
    await new TapeReader(1_790_000_000, ask, () => 1_790_000_010).read()
    expect(asked.some((f) => f.kinds?.includes(BLUEPRINT_RECORD_KIND))).toBe(false)
    asked.length = 0
    await new TapeReader(1_790_000_000, ask, () => 1_790_000_010, true, true).read()
    expect(asked.some((f) => f.kinds?.includes(BLUEPRINT_RECORD_KIND))).toBe(true)
  })

  it('is painted with its name, its box and its maker', () => {
    const item = itemOf(record()) as TapeItem
    const shot: Shot = { id: item.id, kind: 'blueprint', item, pubkey: item.pubkey, beats: [], start: item.at, end: item.at, offsets: [], length: 7 }
    const texts = paintTexts(shot, 0)
    expect(texts).toContain('NEW BLUEPRINT')
    expect(texts).toContain('TOWER')
    expect(texts.some((t) => t.startsWith('2×1×1 · FROM '))).toBe(true)
  })
})

/** Every string the painter writes for one frame of `shot`, `played` beats in (the TERRAIN scene on for it). */
function paintTexts(shot: Shot, played: number): string[] {
  const texts: string[] = []
  const ctx = new Proxy({ measureText: (t: string) => ({ width: Array.from(t).length * 7 }), createLinearGradient: () => ({ addColorStop: () => {} }), createRadialGradient: () => ({ addColorStop: () => {} }), fillText: (t: string) => { texts.push(t) } } as Record<string, unknown>, {
    get: (target, key) => (key in target ? target[key as string] : () => {}),
    set: () => true,
  })
  const canvas = { width: 0, height: 0, getContext: () => ctx } as unknown as HTMLCanvasElement
  const assets: TvAssets = { name: (pk) => pk.slice(0, 6).toUpperCase(), picture: () => null, logo: null, spin: null, segmentShard: null, color: () => '#fff' }
  const p = new TvPainter(canvas)
  p.size(1600, 900, 1)
  const pic: TvPicture = { status: 'playing', shot, played, tapeTime: shot.start, scaleExp: 0, cutAt: -100_000, skipped: 0, meanwhile: false, census: null, chains: {}, arrivals: [], reactions: [], avatars: {}, terrain: { shot: shot.id } }
  p.paint(pic, assets, 0, 1, false)
  return texts
}
