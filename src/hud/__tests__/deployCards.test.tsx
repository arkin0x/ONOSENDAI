/**
 * The deploy bar as cards (owner, 2026-11-30: "each adjustable thing got its
 * own card, and scrolling would flip between the cards in the overlay - one
 * card at a time"): the deck's flipping, the status line's priority, the
 * cards each mode shows and in what order, and the bar's fixed size.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { AIM_MS, DECK_KEYS, OPTION_KEYS, aimMs, pointerBlur, DECK_KEYS_TIP, cardIndex, deckKey, deckKeyDown, flipTo, nextFocus, settledCard, type DeckEnv } from '../deploy/DeployCards'
import { stripFor, type StripInput } from '../deploy/strip'
import { CARD_ART } from '../deploy/cardArt'
import { keyPress } from '../../hooks/useRepeatable'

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

describe('a flip slides once (owner, 2026-12-03: the current and next card "both blink on and off twice")', () => {
  const STEP = 300
  it('while a flip slides, the scroll on the way picks no card: the light stays on the card it goes to', () => {
    const aim = { i: 3, until: 1000 + AIM_MS }
    // From card 2 to 3: a quarter of the way the old code read card 2 again (round), and lit it.
    expect(settledCard(2.25 * STEP, STEP, 10 * STEP, aim, 1000)).toEqual({ index: null, aim })
    expect(settledCard(2.75 * STEP, STEP, 10 * STEP, aim, 1100)).toEqual({ index: null, aim })
    // Arrived: that card, and the wait is over.
    expect(settledCard(3 * STEP, STEP, 10 * STEP, aim, 1200)).toEqual({ index: 3, aim: null })
  })

  it('the last card arrives where the track stops, short of its start', () => {
    const aim = { i: 9, until: 1000 + AIM_MS }
    const max = 9 * STEP - 14
    expect(settledCard(max, STEP, max, aim, 1000)).toEqual({ index: 9, aim: null })
  })

  it('with no flip sliding, or one cut short past its wait, the scroll picks the card as a swipe does', () => {
    expect(settledCard(2.6 * STEP, STEP, 10 * STEP, null, 0)).toEqual({ index: 3, aim: null })
    expect(settledCard(2.2 * STEP, STEP, 10 * STEP, { i: 5, until: 500 }, 600)).toEqual({ index: 2, aim: null })
  })

  it('a longer slide (the status line\'s arrow across the deck) is waited for longer, within a ceiling', () => {
    expect(aimMs(1)).toBe(AIM_MS)
    expect(aimMs(0)).toBe(AIM_MS)
    expect(aimMs(5)).toBeGreaterThan(aimMs(2))
    expect(aimMs(2)).toBeGreaterThan(AIM_MS)
    expect(aimMs(-5)).toBe(aimMs(5))
    expect(aimMs(100)).toBe(3000)
  })

  it('the deck notes a flip\'s slide and lets a finger on the track take over', () => {
    const DECK = readFileSync(join(SRC, 'hud', 'deploy', 'DeployCards.tsx'), 'utf8')
    expect(DECK).toContain('aim.current = slide ? { i, until: Date.now() + aimMs(Math.ceil(Math.abs(i - from))) } : null')
    // The step from the card's real width, not offsetWidth's rounding.
    expect(DECK).toContain('first.getBoundingClientRect().width + gap')
    expect(DECK).not.toContain('first.offsetWidth')
    expect(DECK).toContain('settledCard(t.scrollLeft, step, t.scrollWidth - t.clientWidth, aim.current, Date.now())')
    expect(DECK).toContain('onPointerDown={onTrackPointer} onTouchStart={onTrackPointer}')
  })
})

describe('the deck\'s keys (paging without Shift, review of #1109)', () => {
  const key = (code: string, mods: { shiftKey?: boolean; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean } = {}) => ({ code, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, ...mods })
  it('PageUp / PageDown the card before / after; - / = the option before / after (Shift has no use in VIEW, owner 2026-12-04); Ctrl+Enter the main button', () => {
    expect(deckKey(key('PageUp'))).toEqual({ kind: 'flip', by: -1 })
    expect(deckKey(key('PageDown'))).toEqual({ kind: 'flip', by: 1 })
    expect(deckKey(key('Minus'))).toEqual({ kind: 'focus', by: -1 })
    expect(deckKey(key('Equal'))).toEqual({ kind: 'focus', by: 1 })
    expect(deckKey(key('NumpadSubtract'))).toEqual({ kind: 'focus', by: -1 })
    expect(deckKey(key('NumpadAdd'))).toEqual({ kind: 'focus', by: 1 })
    expect(deckKey(key('Enter', { ctrlKey: true }))).toEqual({ kind: 'hide' })
    expect(deckKey(key('NumpadEnter', { ctrlKey: true }))).toEqual({ kind: 'hide' })
    expect(deckKey(key('Enter', { metaKey: true }))).toEqual({ kind: 'hide' })
  })

  it('no Shift key is the deck\'s any more (Shift+W A S D fly as W A S D in VIEW), nor [ and ] (the chain\'s), nor W A S D, Enter alone, or with Alt', () => {
    for (const k of [key('KeyW', { shiftKey: true }), key('KeyS', { shiftKey: true }), key('KeyA', { shiftKey: true }), key('KeyD', { shiftKey: true }), key('Minus', { shiftKey: true }), key('Equal', { shiftKey: true }), key('PageUp', { shiftKey: true }), key('BracketLeft'), key('BracketRight'), key('KeyW'), key('KeyD'), key('Enter'), key('Space', { shiftKey: true }), key('PageDown', { altKey: true }), key('PageDown', { ctrlKey: true }), key('Enter', { ctrlKey: true, shiftKey: true })]) expect(deckKey(k)).toBeNull()
  })

  it('the focus ring goes round the card\'s options, starting at the first going forward and the last going back', () => {
    expect(nextFocus(-1, 1, 3)).toBe(0)
    expect(nextFocus(-1, -1, 3)).toBe(2)
    expect(nextFocus(0, 1, 3)).toBe(1)
    expect(nextFocus(2, 1, 3)).toBe(0)
    expect(nextFocus(0, -1, 3)).toBe(2)
    expect(nextFocus(-1, 1, 0)).toBe(-1)
  })

  const env = (over: Partial<DeckEnv> = {}): DeckEnv & { flip: ReturnType<typeof vi.fn>; focus: ReturnType<typeof vi.fn> } => ({ modalUp: () => false, flip: vi.fn(), focus: vi.fn(), hide: vi.fn(), ...over }) as never
  const down = (code: string, mods: Record<string, unknown> = {}, target: unknown = { tagName: 'CANVAS' }) => {
    const e = { code, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, repeat: false, target, defaultPrevented: false, preventDefault() { e.defaultPrevented = true }, ...mods }
    return e
  }

  it('acts and takes the key from everything else', () => {
    const v = env()
    const s = down('PageDown')
    expect(deckKeyDown(s as never, v)).toBe(true)
    expect(s.defaultPrevented).toBe(true)
    expect(v.flip).toHaveBeenCalledWith(1)
    deckKeyDown(down('Equal') as never, v)
    expect(v.focus).toHaveBeenCalledWith(1)
    deckKeyDown(down('Minus') as never, v)
    expect(v.focus).toHaveBeenCalledWith(-1)
    deckKeyDown(down('Enter', { ctrlKey: true }) as never, v)
    expect(v.hide).toHaveBeenCalledTimes(1)
    // A held Ctrl+Enter presses once; a held PageDown flips on.
    deckKeyDown(down('Enter', { ctrlKey: true, repeat: true }) as never, v)
    expect(v.hide).toHaveBeenCalledTimes(1)
    deckKeyDown(down('PageDown', { repeat: true }) as never, v)
    expect(v.flip).toHaveBeenCalledTimes(2)
  })

  it('nothing while typing in a field, with a modal over the bar, or when the keys are not the bar\'s', () => {
    for (const tagName of ['INPUT', 'TEXTAREA', 'SELECT']) {
      const v = env()
      for (const [code, mods] of [['PageDown', {}], ['Equal', {}], ['Enter', { ctrlKey: true }]] as const) {
        const e = down(code, mods, { tagName })
        expect(deckKeyDown(e as never, v)).toBe(false)
        expect(e.defaultPrevented).toBe(false)
      }
      expect(v.flip).not.toHaveBeenCalled()
      expect(v.focus).not.toHaveBeenCalled()
      expect(v.hide).not.toHaveBeenCalled()
    }
    expect(deckKeyDown(down('PageDown', {}, { tagName: 'DIV', isContentEditable: true }) as never, env())).toBe(false)
    expect(deckKeyDown(down('PageDown') as never, env({ modalUp: () => true }))).toBe(false)
    const off = env({ off: () => true })
    expect(deckKeyDown(down('PageUp') as never, off)).toBe(false)
    expect(off.flip).not.toHaveBeenCalled()
    // With no main button (HOSAKA's ask has its row), Ctrl+Enter is left alone.
    const e = down('Enter', { ctrlKey: true })
    expect(deckKeyDown(e as never, env({ hide: undefined }))).toBe(false)
    expect(e.defaultPrevented).toBe(false)
  })

  it('Space on a stepper in the ring presses it once; a pointer\'s click after its own press does not press again', () => {
    const act = vi.fn()
    keyPress(act)({ detail: 0 })
    expect(act).toHaveBeenCalledTimes(1)
    keyPress(act)({ detail: 1 })
    expect(act).toHaveBeenCalledTimes(1)
    const SRC_REPEAT = readFileSync(join(SRC, 'hooks', 'useRepeatable.ts'), 'utf8')
    // Only the scroll-safe buttons (the deploy bar's): the pad's Space stays COMMIT's.
    expect(SRC_REPEAT.match(/onClick: keyPress\(action\)/g)?.length).toBe(1)
    expect(BAR).toContain('useRepeatable({ scrollSafe: true })')
  })

  it('a mouse click or a tap leaves no button focused out of sight, so a later Space places', () => {
    const blur = vi.fn()
    const button = { tagName: 'BUTTON', blur } as unknown as Element
    const inside = (): boolean => true
    expect(pointerBlur({ pointerType: 'mouse' }, button, inside)).toBe(true)
    expect(pointerBlur({ pointerType: 'touch' }, button, inside)).toBe(true)
    expect(blur).toHaveBeenCalledTimes(2)
    // Not a button outside the deck, not a field (FADE's typed value keeps its caret), nothing focused.
    expect(pointerBlur({ pointerType: 'mouse' }, button, () => false)).toBe(false)
    expect(pointerBlur({ pointerType: 'mouse' }, { tagName: 'INPUT', blur } as unknown as Element, inside)).toBe(false)
    expect(pointerBlur({ pointerType: 'mouse' }, null, inside)).toBe(false)
    expect(blur).toHaveBeenCalledTimes(2)
    const DECK = readFileSync(join(SRC, 'hud', 'deploy', 'DeployCards.tsx'), 'utf8')
    expect(DECK).toContain('onPointerUp={onDeckPointerUp} onPointerCancel={onDeckPointerUp}')
  })

  it('FADE\'s typed value, not chamfered, wears the house white 2px line as an outline', () => {
    expect(CSS).toContain('button.dcard__typed:focus-visible { outline: 2px solid #fff; outline-offset: 1px; }')
  })

  it('printed beside the card\'s place on a wide screen, spelled out in its tooltip', () => {
    expect(DECK_KEYS).toBe('PGUP PGDN')
    expect(DECK_KEYS_TIP).toContain('PageUp / PageDown')
    expect(DECK_KEYS_TIP).toContain('- / =: pick an option')
    expect(DECK_KEYS_TIP).not.toMatch(/Shift/)
    expect(OPTION_KEYS).toBe('- =')
    expect(DECK_KEYS_TIP).toContain('Space')
    expect(DECK_KEYS_TIP).toContain('Ctrl+Enter: HIDE')
    expect(DECK_KEYS_TIP).not.toMatch(/\u2014/)
  })

  it('not printed over MAIN, whose own keys hold them (review of #1135: dead prints)', () => {
    const cards = readFileSync(join(SRC, 'hud', 'deploy', 'DeployCards.tsx'), 'utf8')
    expect(cards).toContain('const overMain = useCyberspace((s) => s.placeAim !== null)')
    expect(cards).toContain('{!overMain && <span className="dcard__keys"')
    // MAIN walks, and walking the deck's keys are off: the prints would promise nothing.
    expect(BAR).toContain('return useCyberspace.getState().walking || useWorkshop.getState().open')
  })

  it('the focus ring is the house one: a white 2px chamfer line, shown for the keyboard only', () => {
    expect(CSS).toContain('.dcard__btn:focus-visible, .dcards__tile:focus-visible')
    expect(CSS).toMatch(/\.dcard__btn:focus-visible[^{]*\{ outline: none; --border-w: 2px; --border-c: #fff; \}/)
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

