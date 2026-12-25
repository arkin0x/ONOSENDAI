/**
 * spriteOffer.test.tsx - a tap on a sprite offers its card on the OPEN line,
 * as a shard's tap does (owner, 2026-12-19: "probably a chip like shards,
 * then tap the chip or press Y to view a simple modal showing the sprite's
 * details"; hud/spriteOffer.ts, hud/SpriteOfferChip.tsx, hud/SpriteModal.tsx):
 * the chip names the sprite and opens nothing; its tap, or Y, opens the card
 * and the chip goes; a shard's offer and a sprite's take each other's place;
 * any other tap on the scene clears it and a drag does not; a sprite the
 * scene no longer draws clears it; the card says every field, with the
 * engine's own values, and opens with one plain line on what a sprite is.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { mount, settled, textOf, type Host } from '../../test/elementRoot'

vi.hoisted(() => {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
})
vi.mock('../../lib/workers', async (orig) => ({ ...(await orig() as object), postProof: () => {}, cancelProof: () => {} }))
// Nothing here may reach a relay.
vi.mock('../../lib/relay', async (orig) => ({ ...(await orig() as object), publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), relaySet: () => ['wss://relay.test'] }))
// The page's block data: the DECK-0011 vectors' blocks, for a reader at clock 970,600 at one of the vectors' wall times.
const NOW_MS = vi.hoisted(() => 1791502986000)
vi.mock('../../lib/sprites/blocks', async () => {
  const f = await import('../../lib/sprites/__tests__/spritesFixture')
  return { seedBlocks: () => f.fixtureBlocks(970600) }
})
vi.mock('../../lib/worldClock', async (orig) => ({ ...(await orig() as object), worldNow: () => NOW_MS / 1000 }))

import { clearShardOffer, offerShard, SHARD_OFFER_KEY, useShardOffer } from '../shardOffer'
import { ShardOfferLine } from '../ShardOfferChip'
import { openOfferedByKey } from '../blueprintUnlockKey'
import { clearSpriteOffer, closeSpriteCard, installSpriteOfferTaps, offerSprite, openOfferedSprite, openSpriteCard, openSpriteOfferByKey, spritesListed, useSpriteCard, useSpriteOffer, type SpriteOffer } from '../spriteOffer'
import { SpriteOfferChip, useSpriteOfferWatch } from '../SpriteOfferChip'
import { awayWords, SPRITE_INTRO, STIR_RECHECK_MS, SpriteCardView, SpriteModal, spriteViewScale, TrailCardView } from '../SpriteModal'
import { spriteCss, spriteSideName, stirColourWords, stirCss } from '../spriteLook'
import { STIR_COLOURS, stirColourOf } from '../../lib/sprites/stirring'
import { setTrailSource, trailDay, trailFollowerOf, trailRouteKey, trailRouteStirs, trailSpecimenOf, type HeldHops, type TrailHop } from '../../lib/sprites/trailFollower'
import { useSpriteFollow, resetSpriteFollowForTest } from '../../store/spriteFollow'
import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import { TRAIL_DAY_S, TRAIL_SEEN_ID } from '../../lib/sprites/constants'
import { spriteDetail, spriteDetailNow, spriteFamilyName, spriteOfId } from '../../lib/sprites'
import { hash, MOVERS, spriteVectors as V, time } from '../../lib/sprites/__tests__/spritesFixture'
import { escapeTop, modalUp, pointerEscapeOpen, registerEscape, topEscape } from '../../hooks/useEscape'
import { useCyberspace } from '../../store/useCyberspace'
import { useShards } from '../../store/useShards'
import { useTv } from '../../store/useTv'

;(globalThis as { window?: unknown }).window ??= globalThis

// DECK-0011 §11's class-3 example: the drifter homebody in the cube of 8 at (16, 745024, 0) in dataspace.
const C3 = V.sprites[1]
const DRIFTER: string = C3.id
const offerOf = (id: string): SpriteOffer => { const s = spriteOfId(id)!; return { id, family: s.family, side: s.side, hardness: s.hardness, hue: s.hue } }
const A = offerOf(DRIFTER)
const B = offerOf(V.sprites[3].id)

beforeEach(() => {
  useSpriteOffer.setState({ offer: null })
  useSpriteCard.setState({ id: null })
  useShardOffer.setState({ offer: null })
  useShards.setState({ selectedSecret: null, secretByEvent: () => ({}) } as never)
})
afterEach(() => { clearSpriteOffer(); closeSpriteCard(); clearShardOffer() })

describe('a tap on a sprite', () => {
  it('offers it, and opens no card; another sprite\'s tap takes its place', () => {
    offerSprite(A)
    expect(useSpriteOffer.getState().offer).toEqual(A)
    expect(useSpriteCard.getState().id).toBeNull()
    offerSprite(B)
    expect(useSpriteOffer.getState().offer?.id).toBe(B.id)
  })

  it('the same sprite tapped again keeps the one offer (no blink)', () => {
    offerSprite(A)
    const first = useSpriteOffer.getState().offer
    offerSprite({ ...A })
    expect(useSpriteOffer.getState().offer).toBe(first)
  })

  it("takes a shard's place on the line, and a shard's takes its", async () => {
    offerShard('tower', 'Tower')
    offerSprite(A)
    expect(useShardOffer.getState().offer).toBeNull()
    expect(useSpriteOffer.getState().offer?.id).toBe(A.id)
    offerShard('tower', 'Tower')
    expect(useSpriteOffer.getState().offer).toBeNull()
    expect(useShardOffer.getState().offer?.key).toBe('tower')
    // One line, one chip: the shard's while a shard is offered, else the sprite's, else nothing at all.
    const m = await mount(createElement(ShardOfferLine))
    const lines = (): Host[] => m.all().filter((h) => h.props.className === 'shardoffer-line')
    expect(lines().length).toBe(1)
    expect(textOf(lines()[0])).toContain('Open Tower')
    offerSprite(A)
    await settled()
    expect(lines().length).toBe(1)
    expect(textOf(lines()[0])).toContain('Open drifter')
    clearSpriteOffer()
    await settled()
    expect(lines().length).toBe(0)
    await m.unmount()
  })

  it('a sprite the scene no longer draws is offered no more; one still drawn stays; a card open stays', () => {
    offerSprite(A)
    spritesListed([{ id: B.id }, { id: A.id }])
    expect(useSpriteOffer.getState().offer?.id).toBe(A.id)
    spritesListed([{ id: B.id }])
    expect(useSpriteOffer.getState().offer).toBeNull()
    offerSprite(A)
    spritesListed(null)
    expect(useSpriteOffer.getState().offer).toBeNull()
    openSpriteCard(A.id)
    spritesListed(null)
    expect(useSpriteCard.getState().id).toBe(A.id)
  })
})

describe('the chip', () => {
  it("is the shard's chip: its plate, the sprite's kind, a dot of its colour, Y as a keycap, no words of instruction", async () => {
    offerSprite(A)
    const m = await mount(createElement(SpriteOfferChip))
    const [chip] = m.all().filter((h) => h.type === 'button')
    expect(String(chip.props.className).split(' ')).toEqual(expect.arrayContaining(['statchip', 'statchip--offer', 'chamfered']))
    expect(chip.props['aria-keyshortcuts']).toBe(SHARD_OFFER_KEY)
    expect(textOf(chip)).toBe('Open drifterY')
    const dot = m.all().find((h) => h.props.className === 'spritedot')!
    expect((dot.props.style as Record<string, string>)['--sprite']).toBe(spriteCss(A.side, A.hardness, A.hue))
    const key = m.all().find((h) => String(h.props.className ?? '').includes('statchip__key'))!
    expect([key.type, textOf(key)]).toEqual(['kbd', 'Y'])
    expect(textOf(chip).toLowerCase()).not.toMatch(/press|tap|click/)
    await m.unmount()
  })

  it('its tap opens the card, and the chip goes', async () => {
    offerSprite(A)
    const m = await mount(createElement(SpriteOfferChip))
    await m.press('Open drifter')
    expect(useSpriteOffer.getState().offer).toBeNull()
    expect(useSpriteCard.getState().id).toBe(A.id)
    expect(m.all().length).toBe(0)
    await m.unmount()
  })

  it('on the Escape stack it keeps the look: Esc clears it, and it is no card for the captured mouse', async () => {
    offerSprite(A)
    const m = await mount(createElement(SpriteOfferChip))
    expect(topEscape()?.layer).toBe('chip')
    expect(pointerEscapeOpen()).toBe(false)
    expect(escapeTop()).toBe(true)
    expect(useSpriteOffer.getState().offer).toBeNull()
    expect(useSpriteCard.getState().id).toBeNull()
    await m.unmount()
  })

  it("names each family as its card's title does", async () => {
    expect(openOfferedSprite()).toBe(false)
    const said: string[] = []
    for (const family of ['drifter', 'nebula', 'core'] as const) {
      offerSprite({ ...A, family })
      const m = await mount(createElement(SpriteOfferChip))
      const [chip] = m.all().filter((h) => h.type === 'button')
      expect(chip.props['aria-label']).toBe(`Open ${spriteFamilyName(family).toLowerCase()}`)
      said.push(String(chip.props['aria-label']))
      await m.unmount()
      clearSpriteOffer()
    }
    expect(said).toEqual(['Open drifter', 'Open nebula flock', 'Open core sprite'])
  })
})

describe('Y, the offer\'s key', () => {
  it('opens the offered sprite\'s card, as the chip\'s click does, and the chip goes; a held key opens once', async () => {
    const m = await mount(createElement(ShardOfferLine))
    offerSprite(A)
    await settled()
    // The whole road the keyboard takes (hooks/useKeyboard.ts and terrain/TerrainView.tsx call openOfferedByKey).
    expect(openOfferedByKey(false)).toBe(true)
    expect(useSpriteCard.getState().id).toBe(A.id)
    expect(useSpriteOffer.getState().offer).toBeNull()
    // Nothing offered now: the key is left alone.
    expect(openOfferedByKey(false)).toBe(false)
    closeSpriteCard()
    offerSprite(B)
    await settled()
    // A repeat of a held key is taken and opens nothing.
    expect(openSpriteOfferByKey(true)).toBe(true)
    expect(useSpriteCard.getState().id).toBeNull()
    expect(useSpriteOffer.getState().offer?.id).toBe(B.id)
    await m.unmount()
  })

  it('acts only on a chip you can see, and never under a dialog', async () => {
    offerSprite(A)
    // No chip drawn (the stack is away): left alone.
    expect(openSpriteOfferByKey(false)).toBe(false)
    const m = await mount(createElement(ShardOfferLine))
    const off = registerEscape('modal', () => {})
    expect(modalUp()).toBe(true)
    expect(openSpriteOfferByKey(false)).toBe(false)
    off()
    expect(openSpriteOfferByKey(false)).toBe(true)
    expect(useSpriteCard.getState().id).toBe(A.id)
    await m.unmount()
  })

  it('with a shard offered, the shard has the key (one or the other is on the line)', async () => {
    const selectSecret = vi.fn()
    useShards.setState({ selectSecret } as never)
    offerSprite(A)
    offerShard('tower', 'Tower')
    const m = await mount(createElement(ShardOfferLine))
    expect(openOfferedByKey(false)).toBe(true)
    expect(selectSecret).toHaveBeenCalledWith('tower')
    expect(useSpriteCard.getState().id).toBeNull()
    await m.unmount()
  })
})

describe('any other tap on the scene takes the offer away', () => {
  type L = (e: unknown) => void
  const win = (): { fire: (type: string, e: unknown) => void; uninstall: () => void; count: () => number } => {
    const ls: Array<{ type: string; l: L }> = []
    const target = { addEventListener: (type: string, l: L) => { ls.push({ type, l }) }, removeEventListener: (type: string, l: L) => { const i = ls.findIndex((x) => x.type === type && x.l === l); if (i >= 0) ls.splice(i, 1) } }
    const uninstall = installSpriteOfferTaps(target as never)
    return { fire: (type, e) => { for (const x of [...ls]) if (x.type === type) x.l(e) }, uninstall, count: () => ls.length }
  }
  const canvas = { tagName: 'CANVAS', dataset: { scene: 'main' }, closest: () => null }
  const tapAt = (w: ReturnType<typeof win>, during: () => void = () => {}, move = 0, ms = 80, target: unknown = canvas): void => {
    w.fire('pointerdown', { target, clientX: 100, clientY: 100, timeStamp: 1000, isPrimary: true })
    w.fire('pointerup', { target, clientX: 100 + move, clientY: 100, timeStamp: 1000 + ms })
    during()
    w.fire('click', { target })
  }

  it('a tap on nothing clears it; a drag is the camera\'s and leaves it; a press off the scene leaves it', () => {
    const w = win()
    offerSprite(A)
    tapAt(w, undefined, 40)
    expect(useSpriteOffer.getState().offer?.id).toBe(A.id)
    tapAt(w, undefined, 0, 900)
    expect(useSpriteOffer.getState().offer?.id).toBe(A.id)
    tapAt(w, undefined, 0, 80, { tagName: 'BUTTON' })
    expect(useSpriteOffer.getState().offer?.id).toBe(A.id)
    tapAt(w)
    expect(useSpriteOffer.getState().offer).toBeNull()
    w.uninstall()
    expect(w.count()).toBe(0)
  })

  it('the tap that offered a sprite keeps its offer, and another sprite\'s tap is never cleared and offered again', () => {
    const w = win()
    tapAt(w, () => offerSprite(A))
    expect(useSpriteOffer.getState().offer?.id).toBe(A.id)
    const seen: Array<string | null> = []
    const off = useSpriteOffer.subscribe((s) => seen.push(s.offer?.id ?? null))
    tapAt(w, () => offerSprite(B))
    off()
    expect(seen).toEqual([B.id])
    w.uninstall()
  })

  it('a switch between MAIN and VIEW, or into Cyberspace TV, clears it (useSpriteOfferWatch)', async () => {
    const Watch = (): null => { useSpriteOfferWatch(); return null }
    const tv = useTv.getState().on
    const m = await mount(createElement(Watch))
    offerSprite(A)
    await settled()
    expect(useSpriteOffer.getState().offer?.id).toBe(A.id)
    useTv.setState({ on: !tv })
    await settled()
    expect(useSpriteOffer.getState().offer).toBeNull()
    useTv.setState({ on: tv })
    await m.unmount()
  })
})

describe('the card', () => {
  const ctx = { wallMs: NOW_MS, clock: 970600, time, hash }
  // The vectors' first sighting: a reader at (20, 745026, 5), in the gibson the drifter is in at NOW_MS.
  const you = { position: { x: 20n, y: 745026n, z: 5n }, plane: 0 as const }
  const rowsOf = (all: Host[], cls: string): Record<string, string> => {
    const out: Record<string, string> = {}
    for (const dl of all.filter((h) => h.type === 'dl' && h.props.className === cls)) {
      for (const row of dl.children as Host[]) {
        const dt = (row.children as Host[]).find((c) => c.type === 'dt')!
        const dd = (row.children as Host[]).find((c) => c.type === 'dd')!
        out[textOf(dt)] = textOf(dd)
      }
    }
    return out
  }

  it('opens with one plain line on what a sprite is, and says every field with the engine\'s values', async () => {
    const d = spriteDetail(DRIFTER, you, ctx)!
    const m = await mount(createElement(SpriteCardView, { detail: d, yourPlane: 0, onClose: () => {}, onView: () => {} }))
    const dialog = m.all().find((h) => h.props.role === 'dialog')!
    expect(dialog.props['aria-modal']).toBe('true')
    expect(dialog.props['aria-label']).toBe('Sprite: Wire jelly')
    // The shared close, and the house chamfer on the card.
    expect(m.all().some((h) => h.props.className === 'modal-close')).toBe(true)
    expect(String(m.all().find((h) => String(h.props.className ?? '').includes('spritecard'))!.props.className)).toContain('chamfered')
    expect(textOf(m.all().find((h) => h.type === 'h2')!)).toBe('Wire jelly')
    expect(textOf(m.all().find((h) => h.props.className === 'spritecard__intro')!)).toBe(SPRITE_INTRO)
    expect(SPRITE_INTRO).toMatch(/wildlife of cyberspace/)
    expect(SPRITE_INTRO).toMatch(/terrain and the Bitcoin chain/)

    expect(rowsOf(m.all(), 'spritecard__rows')).toEqual({
      Kind: 'Wire jelly, class 3 homebody',
      Range: '8 gibsons wide, 1 cube',
      Lights: '8, size 3 of 255',
      Color: 'Pale, from ordinary ground',
      Home: '20, 745028, 4',
      Now: '20, 745026, 5',
      Distance: '0 gibsons from you, in sight',
      Block: 'Gliding, following block 970,520',
      // Short, and the whole id is what a tap copies.
      Id: '00000000…20108000:3',
    })
    const copy = m.all().filter((h) => String(h.props.className ?? '').includes('spritecard__copy'))
    expect(String(copy[0].props.title)).toContain(DRIFTER)

    // How it is made: folded away (a <details> with no `open`), with the real numbers inside.
    const made = m.all().find((h) => h.type === 'details')!
    expect(made.props.open).toBeUndefined()
    expect(textOf((made.children as Host[]).find((c) => c.type === 'summary')!)).toBe('HOW IT IS MADE')
    const words = textOf(made)
    expect(words).toContain('rolled 1,505 and needed less than 4,096: a 1 in 1,048,576 chance')
    expect(words).toContain('terrain K 5, which is hardness 3: ordinary ground')
    expect(words).toContain('the plain odds and makes it pale')
    expect(words).toContain('Each Bitcoin block throws it a new target')
    expect(rowsOf(m.all(), 'spritecard__genome')).toEqual({
      Genome: '000005e1b0…28614ff0',
      Lights: '8',
      Size: '3 of 255',
      Hue: `${d.sprite.hue} of 255`,
      Reach: '202 of 255',
      Seeks: 'hardness 3',
      Season: '77 8 74 / 510 1446 1804 / 1 2 1',
      Lineage: '37',
      Block: '970,520',
      Hash: `${hash(970520)!.slice(0, 6)}…${hash(970520)!.slice(-10)}`,
      Target: [0, 1, 2].map((a) => C3.base[a] + Math.floor(d.step!.target[a] / 65536)).join(', '),
      'Home now': [0, 1, 2].map((a) => C3.base[a] + Math.floor(d.home!.units[a] / 65536)).join(', '),
    })
    await m.unmount()
  })

  it('shows a picture of the sprite in its head, in the CODEX\'s fixed frame, in place of a plain dot', async () => {
    const d = spriteDetail(DRIFTER, you, ctx)!
    const m = await mount(createElement(SpriteCardView, { detail: d, yourPlane: 0, onClose: () => {}, onView: () => {} }))
    const pic = m.all().find((h) => h.props.className === 'spritecard__pic')!
    expect(pic).toBeDefined()
    expect(m.all().some((h) => String(h.props.className ?? '').includes('spritedot--big'))).toBe(false)
    // The CODEX's own picture: its chamfered frame, its sprite's colour, its lights while no still is drawn.
    expect(String((pic.children as Host[])[0].props.className)).toContain('codex-frame')
    expect(m.all().some((h) => String(h.props.className ?? '').startsWith('codex-art codex-art--sprite'))).toBe(true)
  })

  it('a Stirring\'s card names its kind and its family, as the others do, with a picture of its lights', async () => {
    const m = await mount(createElement(TrailCardView, { stir: { colour: 'white', own: false }, onClose: () => {} }))
    expect(m.all().find((h) => h.props.role === 'dialog')!.props['aria-label']).toBe('Sprite: Stirring')
    expect(textOf(m.all().find((h) => h.type === 'h2')!)).toBe('Stirring')
    expect(textOf(m.all().find((h) => h.props.className === 'spritecard__badge')!)).toBe('SPRITE')
    expect(rowsOf(m.all(), 'spritecard__rows')).toEqual({ Kind: 'Stirring', Color: 'White · the most common', Family: 'Trail follower', Where: 'Routes several people travel', Stays: 'A day after the hops' })
    const intros = m.all().filter((h) => h.props.className === 'spritecard__intro').map((h) => textOf(h))
    expect(intros).toHaveLength(1)
    expect(intros[0]).toMatch(/small swarm of lights that crawls along a route/)
    expect(intros[0]).toMatch(/colour is its own: white is the most common, and rarer colours turn up less often/)
    expect(intros[0]).toMatch(/where several other people have travelled in the last day/)
    expect(intros[0]).toMatch(/now and then one follows your own trail/)
    // Never "only" other people's routes: one may follow your own trail.
    expect(intros[0]).not.toMatch(/\bonly\b/)
    expect(intros[0]).not.toMatch(/heard of other hops/)
    expect(intros[0]).not.toMatch(/Lifeship/i)
    // Its picture: a cluster of its lit gibsons.
    const pic = m.all().find((h) => h.props.className === 'spritecard__pic')!
    expect(m.all().filter((h) => h.props.className === 'codex-sprite__light').length).toBeGreaterThan(5)
    expect(pic).toBeDefined()
  })

  it('a Stirring\'s card is drawn in its own colour, with how common that is from the real odds', async () => {
    const want: Record<string, string> = {
      white: 'White · the most common',
      cyan: 'Blue · uncommon, about 1 in 4',
      violet: 'Violet · rare, about 1 in 8',
      magenta: 'Magenta · rare, about 1 in 13',
      gold: 'Gold · very rare, about 1 in 26',
      green: 'Green · the rarest, about 1 in 128',
    }
    for (const c of STIR_COLOURS) {
      expect(stirColourWords(c.id)).toBe(want[c.id])
      // The odds said are the table's own.
      expect(want[c.id].endsWith('most common') || want[c.id].endsWith(`1 in ${Math.round(256 / c.share)}`)).toBe(true)
      const m = await mount(createElement(TrailCardView, { stir: { colour: c.id, own: false }, onClose: () => {} }))
      expect(rowsOf(m.all(), 'spritecard__rows').Color).toBe(want[c.id])
      const art = m.all().find((h) => String(h.props.className ?? '').startsWith('codex-art codex-art--sprite'))!
      expect(art.props['data-colour']).toBe(stirCss(trailSpecimenOf(c.id).digest[30]))
      expect(stirColourOf(trailSpecimenOf(c.id).digest[30]).id).toBe(c.id)
    }
  })

  it('a Stirring that follows your own trail says so on its card', async () => {
    const m = await mount(createElement(TrailCardView, { stir: { colour: 'cyan', own: true }, onClose: () => {} }))
    const intros = m.all().filter((h) => h.props.className === 'spritecard__intro').map((h) => textOf(h))
    expect(intros[1]).toBe('This one follows your own trail.')
    expect(rowsOf(m.all(), 'spritecard__rows').Where).toBe('Your own trail')
  })

  it('a Stirring\'s card has ROUTE, as every sprite card does, across the whole row; it works only for the one tapped', async () => {
    const route = (m: Awaited<ReturnType<typeof mount>>): Host | undefined => m.all().find((h) => h.type === 'button' && textOf(h) === 'ROUTE')
    let pressed = 0
    const on = await mount(createElement(TrailCardView, { stir: { colour: 'white', own: false }, onClose: () => {}, onRoute: () => { pressed++ } }))
    const b = route(on)!
    expect(b).toBeDefined()
    expect(b.props.disabled).toBe(false)
    expect(String(b.props.className)).toContain('spritecard__route--alone')
    ;(b.props.onClick as () => void)()
    expect(pressed).toBe(1)
    await on.unmount()
    // From the CODEX there is no one Stirring to show: ROUTE is there, dimmed.
    const off = await mount(createElement(TrailCardView, { stir: { colour: 'white', own: false }, onClose: () => {} }))
    expect(route(off)!.props.disabled).toBe(true)
    await off.unmount()
  })

  /** A leg that rolls a Stirring, and what the page holds when it is drawn (a busy route, a day it stirs) or not (the day turned). */
  function cardLeg(): { leg: TrailHop; held: (stirs: boolean) => HeldHops } {
    let leg: TrailHop | null = null
    for (let i = 0; !leg; i++) {
      const h: TrailHop = { id: bytesToHex(sha256(new TextEncoder().encode(`card leg ${i}`))), pubkey: 'q'.repeat(64), from: { x: 1n << 40n, y: 1n << 40n, z: 1n << 40n }, to: { x: (1n << 40n) + 30n, y: 1n << 40n, z: 1n << 40n }, plane: 0, at: 1_800_000_000 }
      if (trailFollowerOf(h, () => 8)) leg = h
    }
    const h = leg
    const more = (tag: string, who: string): TrailHop => ({ ...h, id: bytesToHex(sha256(new TextEncoder().encode(`${h.id} ${tag}`))), pubkey: who.repeat(64) })
    const hops = [h, more('b', 'r'), more('c', 's')]
    let version = 10
    return {
      leg: h,
      held: (stirs) => {
        let day = trailDay(h.at)
        while (!trailRouteStirs(trailRouteKey(h), day)) day++
        if (!stirs) while (trailRouteStirs(trailRouteKey(h), day)) day++
        return { version: ++version, hops, nowS: day * TRAIL_DAY_S + 3600 }
      },
    }
  }
  const routeButton = (m: { all: () => Host[] }) => m.all().find((h) => h.type === 'button' && textOf(h) === 'ROUTE')!

  it('mounted in the app: the tapped one\'s ROUTE shows its run and closes the card; with its leg no longer held, ROUTE is dimmed', async () => {
    const { leg, held } = cardLeg()
    const id = `${TRAIL_SEEN_ID}:${leg.id}`
    const m = await mount(createElement(SpriteModal))
    try {
      setTrailSource(() => ({ version: 1, hops: [] }))
      openSpriteCard(TRAIL_SEEN_ID, { colour: 'white', own: false, id })
      await settled()
      expect(routeButton(m).props.disabled).toBe(true)
      closeSpriteCard()
      await settled()
      const drawn = held(true)
      setTrailSource(() => drawn)
      openSpriteCard(TRAIL_SEEN_ID, { colour: 'white', own: false, id })
      await settled()
      const b = routeButton(m)
      expect(b.props.disabled).toBe(false)
      ;(b.props.onClick as () => void)()
      await settled()
      expect(useSpriteFollow.getState().route).toMatchObject({ id, label: 'STIRRING ROUTE' })
      expect(useSpriteCard.getState().id).toBeNull()
    } finally {
      setTrailSource(null)
      resetSpriteFollowForTest()
      useCyberspace.getState().clearFocus()
      await m.unmount()
    }
  })

  it('a card already open for one no longer drawn, opened for one that is, has ROUTE at once', async () => {
    const { leg, held } = cardLeg()
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    const m = await mount(createElement(SpriteModal))
    try {
      const drawn = held(true)
      setTrailSource(() => drawn)
      openSpriteCard(TRAIL_SEEN_ID, { colour: 'white', own: false, id: `${TRAIL_SEEN_ID}:${'ab'.repeat(32)}` })
      await settled()
      expect(routeButton(m).props.disabled).toBe(true)
      openSpriteCard(TRAIL_SEEN_ID, { colour: 'white', own: false, id: `${TRAIL_SEEN_ID}:${leg.id}` })
      await settled()
      expect(routeButton(m).props.disabled).toBe(false)
    } finally {
      vi.useRealTimers()
      setTrailSource(null)
      closeSpriteCard()
      await m.unmount()
    }
  })

  it('a card left open as the day turns and its route stops stirring dims ROUTE, as from the CODEX', async () => {
    const { leg, held } = cardLeg()
    const id = `${TRAIL_SEEN_ID}:${leg.id}`
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    const m = await mount(createElement(SpriteModal))
    try {
      const drawn = held(true)
      setTrailSource(() => drawn)
      openSpriteCard(TRAIL_SEEN_ID, { colour: 'white', own: false, id })
      await settled()
      expect(routeButton(m).props.disabled).toBe(false)
      // The day turns: the page holds the same legs, and their route no longer stirs.
      const turned = held(false)
      setTrailSource(() => turned)
      vi.advanceTimersByTime(STIR_RECHECK_MS)
      await settled()
      expect(routeButton(m).props.disabled).toBe(true)
      expect(useSpriteCard.getState().id).toBe(TRAIL_SEEN_ID)
      // Closed, the card stops asking: no check left running behind it.
      closeSpriteCard()
      await settled()
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
      setTrailSource(null)
      closeSpriteCard()
      await m.unmount()
    }
  })

  it('a tapped Stirring carries the one tapped to its card, never more than this page\'s own name for it', () => {
    offerSprite({ id: TRAIL_SEEN_ID, family: 'trail', kindId: 'lifeship', side: 'pale', hardness: 6, hue: 0, stir: { colour: 'gold', own: false, id: `${TRAIL_SEEN_ID}:${'ab'.repeat(32)}` } })
    openOfferedSprite()
    expect(useSpriteCard.getState().stir).toEqual({ colour: 'gold', own: false, id: `${TRAIL_SEEN_ID}:${'ab'.repeat(32)}` })
    closeSpriteCard()
  })

  it('a tapped Stirring\'s colour goes from its offer to its card', () => {
    offerSprite({ id: TRAIL_SEEN_ID, family: 'trail', kindId: 'lifeship', side: 'pale', hardness: 6, hue: 0, stir: { colour: 'gold', own: false } })
    expect(useSpriteOffer.getState().offer?.stir).toEqual({ colour: 'gold', own: false })
    // Another Stirring, another colour: offered in its place, though the kind's id is the same.
    offerSprite({ id: TRAIL_SEEN_ID, family: 'trail', kindId: 'lifeship', side: 'pale', hardness: 6, hue: 0, stir: { colour: 'cyan', own: true } })
    expect(useSpriteOffer.getState().offer?.stir).toEqual({ colour: 'cyan', own: true })
    openOfferedSprite()
    expect(useSpriteCard.getState()).toMatchObject({ id: TRAIL_SEEN_ID, stir: { colour: 'cyan', own: true } })
    closeSpriteCard()
    // From a list (the CODEX): no colour of its own.
    openSpriteCard(TRAIL_SEEN_ID)
    expect(useSpriteCard.getState().stir).toBeUndefined()
    closeSpriteCard()
  })

  it('every vector sprite: its kind, range, colour and ground as the engine has them; no long dash anywhere', async () => {
    for (const v of MOVERS as typeof V.sprites) {
      const d = spriteDetail(v.id, null, { ...ctx, wallMs: v.positions[0].t_ms })!
      const m = await mount(createElement(SpriteCardView, { detail: d, yourPlane: 0, onClose: () => {}, onView: () => {} }))
      const rows = rowsOf(m.all(), 'spritecard__rows')
      expect(rows.Kind).toBe(`${d.name}, class ${v.class} ${d.className.toLowerCase()}`)
      expect(rows.Range).toBe(`${(2 ** v.class).toLocaleString('en-US')} gibsons wide, ${d.rangeWords}`)
      expect(rows.Color).toBe(`${spriteSideName(v.side)}, from ${d.ground.name}`)
      expect(rows.Lights).toBe(`${v.lights}, size ${v.size} of 255`)
      expect(rows.Block).toBe(`Gliding, following block ${v.positions[0].k.toLocaleString('en-US')}`)
      expect(rows.Distance).toBe('Not known yet')
      expect(textOf(m.all()[0]).includes(String.fromCharCode(0x2014))).toBe(false)
      await m.unmount()
    }
  })

  it('a traveller is told in its own words: its home point, the current it rides, and the block that moves it', async () => {
    const v = V.travellers[2]
    const d = spriteDetail(v.id, null, { ...ctx, wallMs: v.positions[1].t_ms })!
    const m = await mount(createElement(SpriteCardView, { detail: d, yourPlane: 0, onClose: () => {}, onView: () => {} }))
    const rows = rowsOf(m.all(), 'spritecard__rows')
    expect(rows.Kind).toBe('Dart, class 12 far ranger')
    expect(rows.Range).toBe('4,096 gibsons wide, 128 chunks')
    const words = textOf(m.all().find((h) => h.type === 'details')!)
    expect(words).toContain('one of 48 that run through all of cyberspace')
    expect(words).toContain(`rolled ${v.roll.toLocaleString('en-US')} for current 12.2 and needed less than ${v.threshold.toLocaleString('en-US')}: a 1 in 4,096 chance`)
    const made = rowsOf(m.all(), 'spritecard__genome')
    expect(made.Current).toBe('12.2')
    expect(made.Block).toBe('970,520')
    expect(Object.keys(made)).not.toContain('Seeks')
    expect(Object.keys(made)).not.toContain('Season')
    expect(Object.keys(made)).not.toContain('Reach')
    await m.unmount()
  })

  it('VIEW on its home and on where it is now; the close mark and a tap outside close it', async () => {
    const d = spriteDetail(DRIFTER, you, ctx)!
    const viewed: unknown[] = []
    const onClose = vi.fn()
    const m = await mount(createElement(SpriteCardView, { detail: d, yourPlane: 0, onClose, onView: (at, home) => { viewed.push([at, home]) } }))
    const views = m.buttons('VIEW')
    expect(views.map(textOf)).toEqual(['VIEW HOME', 'VIEW SPRITE'])
    ;(views[0].props.onClick as () => void)()
    ;(views[1].props.onClick as () => void)()
    expect(viewed).toEqual([[{ x: 20n, y: 745028n, z: 4n }, true], [{ x: 20n, y: 745026n, z: 5n }, false]])
    expect(viewed).toEqual([[d.homePoint, true], [d.now!.at, false]])
    ;(m.all().find((h) => h.props.className === 'modal-close')!.props.onClick as () => void)()
    ;(m.all().find((h) => h.props.role === 'dialog')!.props.onPointerDown as () => void)()
    expect(onClose).toHaveBeenCalledTimes(2)
    await m.unmount()
  })

  it('ROUTE beside the VIEWs: a press asks for the route; with nowhere known yet it waits as VIEW SPRITE does', async () => {
    const d = spriteDetail(DRIFTER, you, ctx)!
    const onRoute = vi.fn()
    const m = await mount(createElement(SpriteCardView, { detail: d, yourPlane: 0, onClose: () => {}, onView: () => {}, onRoute }))
    const route = m.buttons('ROUTE')
    expect(route.map(textOf)).toEqual(['ROUTE'])
    expect(route[0].props.disabled).toBe(false)
    ;(route[0].props.onClick as () => void)()
    expect(onRoute).toHaveBeenCalledTimes(1)
    await m.unmount()
    const unknown = await mount(createElement(SpriteCardView, { detail: spriteDetail(DRIFTER, you, { ...ctx, clock: null })!, yourPlane: 0, onClose: () => {}, onView: () => {}, onRoute }))
    expect(unknown.buttons('ROUTE')[0].props.disabled).toBe(true)
    await unknown.unmount()
  })

  it("ROUTE on every sprite's card, a swarm's and a wall dweller's too (owner: ROUTE for all sprites)", async () => {
    const d = spriteDetail(DRIFTER, you, ctx)!
    for (const detail of [{ ...d, landfall: { height: 900_000, state: 'here' as const } }, { ...d, wall: { axis: 0, height: 40 } }]) {
      const m = await mount(createElement(SpriteCardView, { detail, yourPlane: 0, onClose: () => {}, onView: () => {}, onRoute: () => {} }))
      expect(m.buttons('ROUTE').length).toBe(1)
      await m.unmount()
    }
  })

  it('with no block known yet it says so in place, every row still there, and VIEW SPRITE waits', async () => {
    const d = spriteDetail(DRIFTER, you, { ...ctx, clock: null })!
    const m = await mount(createElement(SpriteCardView, { detail: d, yourPlane: 0, onClose: () => {}, onView: () => {} }))
    const rows = rowsOf(m.all(), 'spritecard__rows')
    expect(Object.keys(rows)).toEqual(['Kind', 'Range', 'Lights', 'Color', 'Home', 'Now', 'Distance', 'Block', 'Id'])
    expect([rows.Now, rows.Distance, rows.Block]).toEqual(['Not known yet', 'Not known yet', 'Not known yet'])
    expect(m.buttons('VIEW').map((b) => b.props.disabled)).toEqual([undefined, true])
    await m.unmount()
  })

  it('how far, in words; and the zoom a VIEW opens at draws its class', () => {
    // §11: (29, 745026, 5) is past a homebody's sight.
    const d = spriteDetail(DRIFTER, { position: { x: 29n, y: 745026n, z: 5n }, plane: 0 }, ctx)!
    expect(awayWords(d, 0)).toBe('9 gibsons from you')
    expect(awayWords(d, 1)).toBe('In dataspace, the other plane')
    expect(awayWords(spriteDetail(DRIFTER, { position: { x: 21n, y: 745026n, z: 5n }, plane: 0 }, ctx)!, 0)).toBe('1 gibson from you, in sight')
    // Far away (a sprite opened from the CODEX): said as the app says a distance, short enough for the row.
    const far = { ...d, away: { gibsons: 999_999n, inSight: false } }
    expect(awayWords(far, 0)).toBe('999,999 gibsons from you')
    expect(awayWords({ ...d, away: { gibsons: 10_625_283_610_620_162_130_452_231n, inSight: false } }, 0)).toMatch(/^[\d.,]+ \S+ from you$/)
    expect(awayWords({ ...d, away: { gibsons: 10_625_283_610_620_162_130_452_231n, inSight: false } }, 0).length).toBeLessThan(30)
    // 150 million AU or so: the app's figure, with its thousands marked.
    expect(awayWords({ ...d, away: { gibsons: (17_500n * 149_597_870_700n) << 33n, inSight: false } }, 0)).toBe('17,500 AU from you')
    // A resident's region about eight cells across; a traveller close, at a zoom that draws it.
    expect([3, 4, 10, 11, 12, 13, 14, 15].map(spriteViewScale)).toEqual([0, 1, 0, 0, 1, 1, 2, 2])
  })

  it('mounted in the app: nothing until a card is asked for, then the sprite by its id from the page\'s own blocks; Escape closes it', async () => {
    useCyberspace.setState({ position: { x: 20n, y: 745026n, z: 5n }, headPlane: 0 } as never)
    const m = await mount(createElement(SpriteModal))
    expect(m.all().length).toBe(0)
    openSpriteCard(DRIFTER)
    await settled()
    // §11: at 1791502986000 ms its centre is [277996, 184737, 354021].
    expect(spriteDetailNow(DRIFTER, you)!.now!.units).toEqual([277996, 184737, 354021])
    expect(m.says('Gliding, following block 970,520')).toBe(true)
    expect(m.says('0 gibsons from you, in sight')).toBe(true)
    expect(topEscape()?.layer).toBe('modal')
    expect(escapeTop()).toBe(true)
    await settled()
    expect(useSpriteCard.getState().id).toBeNull()
    expect(m.all().length).toBe(0)
    // A text that never was a sprite's id opens nothing (one that is gone has a card of its own: bagCodexSprites.test.tsx).
    openSpriteCard(`${'0'.repeat(64)}:2`)
    await settled()
    expect(useSpriteCard.getState().id).toBeNull()
    await m.unmount()
  })
})
