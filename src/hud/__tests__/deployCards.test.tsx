/**
 * The deploy bar as cards (owner, 2026-11-30: "each adjustable thing got its
 * own card, and scrolling would flip between the cards in the overlay - one
 * card at a time"): the deck's flipping, the status line's priority, the
 * cards each mode shows and in what order, and the bar's fixed size.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { cardIndex, flipTo } from '../deploy/DeployCards'
import { stripFor, type StripInput } from '../deploy/strip'
import { CARD_ART } from '../deploy/cardArt'

const SRC = join(__dirname, '..', '..')
const BAR = readFileSync(join(SRC, 'hud', 'DeployBar.tsx'), 'utf8')
const CSS = readFileSync(join(SRC, 'styles.css'), 'utf8')
const ART_CSS = readFileSync(join(SRC, 'hud', 'deploy', 'cardArt.css'), 'utf8')

const QUIET: StripInput = { lookRefusal: null, objectRefusal: null, bagRefusal: null, placedHere: false, roomName: null, chestName: null, cardsLocal: null, leftRegion: false, cut: null, outside: null, shallow: true, shallowTitle: 'shallow', pastTitle: 'past' }

describe('flipping', () => {
  it('one card at a time, held inside the deck', () => {
    expect(flipTo(0, 1, 5)).toBe(1)
    expect(flipTo(4, 1, 5)).toBe(4)
    expect(flipTo(0, -1, 5)).toBe(0)
    expect(flipTo(2, -1, 5)).toBe(1)
  })

  it('the card in view is kept by its id when a card joins in front of it (ROOM as the cursor enters your room)', () => {
    expect(cardIndex(['step', 'scale', 'height'], 'height', 2)).toBe(2)
    expect(cardIndex(['room', 'step', 'scale', 'height'], 'height', 2)).toBe(3)
  })

  it('a card that leaves hands its place to its neighbour, not to the first card', () => {
    expect(cardIndex(['step', 'scale', 'height'], 'earth', 5)).toBe(2)
    expect(cardIndex(['step', 'scale', 'height', 'walk'], 'room', 1)).toBe(1)
  })
})

describe('the status line', () => {
  it('says who can find it: anyone viewing here, or whoever knows the spot past discovery', () => {
    expect(stripFor(QUIET)).toMatchObject({ tone: 'amber', label: 'FOUND BY', text: 'anyone viewing here', title: 'shallow' })
    expect(stripFor({ ...QUIET, shallow: false })).toMatchObject({ tone: 'dim', label: 'FOUND BY', text: 'whoever knows this spot', title: 'past' })
  })

  it('in a room, whoever opens its door, in the room\'s red', () => {
    expect(stripFor({ ...QUIET, roomName: 'Vault' })).toMatchObject({ tone: 'room', text: 'whoever opens Vault', go: 'room' })
  })

  it('red wins: the bag, the shard and the look refused, each naming the card that fixes it', () => {
    const bag = stripFor({ ...QUIET, roomName: 'Vault', bagRefusal: { line: 'This room is too full for it.', detail: '262,000 of 240,000 bytes' } })
    expect(bag).toMatchObject({ tone: 'red', label: 'BAG FULL', text: 'leave it outside', go: 'room' })
    expect(bag.title).toContain('This room is too full for it.')
    expect(stripFor({ ...QUIET, bagRefusal: { line: 'x', detail: '' } })).toMatchObject({ go: 'height', text: 'try another height' })
    expect(stripFor({ ...QUIET, objectRefusal: 'Too big to hide whole: 1 of 2 bytes.' })).toMatchObject({ tone: 'red', label: 'TOO BIG' })
    expect(stripFor({ ...QUIET, lookRefusal: 'too large to wear' })).toMatchObject({ tone: 'red', go: 'model' })
  })

  it('left OUTSIDE a room at its own height with nowhere else to go: says so, in red, and points at ROOM', () => {
    expect(stripFor({ ...QUIET, outsideStuck: 'Vault' })).toMatchObject({ tone: 'red', label: 'BESIDE THE DOOR', go: 'room' })
  })

  it('the rest, in order: placed here, for a chest, kept on this device, comments left, cut off', () => {
    expect(stripFor({ ...QUIET, placedHere: true, chestName: 'Cache' }).label).toBe('PLACED HERE')
    expect(stripFor({ ...QUIET, chestName: 'Cache', cardsLocal: { note: 'n' } })).toMatchObject({ label: 'FOR CHEST', text: 'Cache' })
    expect(stripFor({ ...QUIET, cardsLocal: { note: 'Kept on this device until blueprints go live.' } })).toMatchObject({ label: 'STAYS ON THIS DEVICE' })
    expect(stripFor({ ...QUIET, leftRegion: true, cut: 'cut' }).label).toBe('COMMENTS')
    expect(stripFor({ ...QUIET, cut: 'Sits across a region edge' })).toMatchObject({ tone: 'amber', label: 'CUT OFF', go: 'height' })
  })

  it('is a few words, never a sentence: the sentence is its tooltip', () => {
    for (const s of [QUIET, { ...QUIET, roomName: 'Vault' }, { ...QUIET, cut: 'x' }, { ...QUIET, leftRegion: true }, { ...QUIET, cardsLocal: { note: 'x' } }]) {
      const line = stripFor(s)
      expect(`${line.label} ${line.text}`.split(' ').length).toBeLessThanOrEqual(8)
      expect(`${line.label} ${line.text}`).not.toMatch(/[.—]/)
    }
  })
})

describe('the cards in the bar', () => {
  it('each mode\'s order, most used first: TURN, SCALE, HEIGHT, STEP lead (owner, 2026-12-02), then the proposal\'s table', () => {
    expect(BAR).toContain('? [turnCard, scaleCard, stepCard, walkCard, earthCard, spinCard]')
    expect(BAR).toContain('? [turnCard, scaleCard, heightCard, stepCard, roomCard, roomSizeCard, lookCard, walkCard]')
    // A portal build's PORTAL and PORTAL NAME after the four and ROOM (hud/deploy/portalCards.tsx; none for any other shard).
    // Known when the deck opens, there; arriving later (a part that makes it a portal), at the end of the item cards (§3.3).
    expect(BAR).toContain('? [turnCard, scaleCard, heightCard, stepCard, roomCard, ...(portalFirst ? portalCards : []), linkCard, walkCard, earthCard, spinCard, ...(portalFirst ? [] : portalCards)]')
    // Audio opens on FADE START then FADE END, before the four (owner, 2026-12-02).
    expect(BAR).toContain('? [...audioLead, heightCard, stepCard, roomCard, ...audioRest]')
    expect(BAR).toContain('? [turnCard, heightCard, stepCard, roomCard, earthCard, spinCard]')
    expect(BAR).toContain(': [heightCard, stepCard, roomCard]')
  })

  it('every card names an animation that exists', () => {
    const arts = [...BAR.matchAll(/art: '([a-z-]+)'/g)].map((m) => m[1])
    expect(arts.length).toBeGreaterThan(15)
    for (const a of arts) expect(Object.keys(CARD_ART)).toContain(a)
    for (const c of ['off', 'all', 'opaque']) expect(Object.keys(CARD_ART)).toContain(`walk-${c}`)
  })

  it('keeps no paragraph: no note line, no old warning chip, no × on the room', () => {
    for (const gone of ['deploybar__hint', 'deploybar__warn', 'deploybar__shallow', 'deploybar__fitnote', 'deploybar__doorchip', 'SEAL IN ROOM ·']) expect(BAR).not.toContain(gone)
  })
})

describe('the room\'s height and HOSAKA\'s yes (review of #1030, round 2)', () => {
  it('the automatic height steps off the room\'s height within discovery\'s reach, never past it; a tap may go past', () => {
    expect(BAR).toContain('clearOf(want, avoid, autoMax)')
    expect(BAR).toContain('clearOf(height, avoid, ceiling)')
  })

  it('HOSAKA\'s yes is deaf for a moment on the bar and in the chest composer alike', () => {
    const chest = readFileSync(join(SRC, 'hud', 'ChestCompose.tsx'), 'utf8')
    expect(BAR).toContain('if (armed()) useShards.getState().confirmDeploy()')
    expect(chest).toContain('if (askArmed()) useShards.getState().confirmDeploy()')
  })
})

describe('the bar\'s size and look', () => {
  /** The declarations of the first rule whose selector list is exactly `selector`. */
  const rule = (selector: string): string => {
    const start = CSS.indexOf(`\n${selector} {`)
    expect(start, selector).toBeGreaterThan(-1)
    return CSS.slice(start, CSS.indexOf('}', start))
  }

  it('one fixed height in every mode, so nothing jumps', () => {
    expect(rule('.deploybar')).toContain('height: 294px')
    expect(CSS).toMatch(/@media \(min-width: 900px\) \{\s*\.deploybar \{ max-width: 600px; height: 278px; \}/)
  })

  it('draws no border of its own anywhere: every cut corner is the house chamfer', () => {
    const from = CSS.indexOf('.deploybar__head { flex: none;')
    const section = rule('.deploybar') + CSS.slice(from, CSS.indexOf('@media (prefers-reduced-motion: reduce) {\n  .deploybar__spin', from))
    expect(section.length).toBeGreaterThan(5000)
    expect(section).not.toMatch(/\bborder:\s*1px|border-radius:(?!\s*50%)|clip-path:\s*polygon|outline:\s*1px/)
    expect(BAR).toContain('className="deploybar__deploy chamfered"')
    expect(BAR).toContain('className="deploybar__deploy deploybar__decline chamfered"')
  })

  it('animates only the card in view, and holds still under reduced motion', () => {
    expect(ART_CSS).toContain('.dcard:not(.is-current) .dcart * { animation-play-state: paused !important; }')
    for (const name of Object.keys(CARD_ART)) expect(ART_CSS).toContain(`@media (prefers-reduced-motion:reduce){.dcart--${name} *{animation:none!important}`)
  })

  it('every animation is drawn here, inline: no file is fetched', () => {
    const art = readFileSync(join(SRC, 'hud', 'deploy', 'cardArt.tsx'), 'utf8')
    expect(art).not.toMatch(/fetch\(|src=|href=|import\(/)
    for (const C of Object.values(CARD_ART)) expect(renderToStaticMarkup(<C />)).toMatch(/^<svg class="dcart dcart--[a-z-]+" viewBox="0 0 96 96"/)
  })
})

