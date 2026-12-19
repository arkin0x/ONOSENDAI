/**
 * ladderHud.test.tsx - the milestone ladder on screen (owner, 2026-12-19): the NEXT chip says NEXT with a blue dot and
 * nothing else, keeps one size, stands aside in the tutorial, the /demo tour and BUILD, and is gone once every rung is
 * earned; a tap opens the goal card (picture, name, directions, OPEN BADGES), which ✕, Esc, the chip again or a tap
 * outside closes, and whose button takes only a fresh press; OPEN BADGES opens the Bag on BADGES. BADGES lists every
 * rung with its directions, earned ones with their day too, the goal marked NEXT, later ones locked, a reward's
 * blueprint by name; a rung's art, when it has one, is its picture.
 */

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount, settled, textOf, type Host, type Mounted } from '../../test/elementRoot'
import { NEXT_WORD, NextChip, openBadges } from '../NextChip'
import { BadgesList, BagBadges, rewardName, useBadgesUnseen } from '../BadgesPanel'
import { BadgeMedal } from '../BadgeMedal'
import { LOCKED_LOOK, badgeArtUrl } from '../../lib/ladder/badgeArt'
import { installPressGuard } from '../../hooks/usePressGuard'
import { useStatusPanel } from '../statusPanels'
import { useLadder } from '../../store/useLadder'
import { useCyberspace } from '../../store/useCyberspace'
import { useTutorial } from '../../store/useTutorial'
import { useDemo } from '../../store/useDemo'
import { useBuilder } from '../../store/useBuilder'
import { useTerrain } from '../../store/useTerrain'
import { useBagOpen } from '../../terrain/bagOpen'
import { LADDER_RUNGS, type LadderRung } from '../../lib/ladder/rungs'
import { NO_PROGRESS } from '../../lib/ladder/ladder'

const PK = 'ab'.repeat(32)
const at = (earned: Record<string, number>, seen = 0): void => {
  useCyberspace.setState({ identity: { ...useCyberspace.getState().identity, pubkey: PK } })
  useLadder.setState({ owner: PK, progress: { ...NO_PROGRESS, earned, seen }, decode: null })
}
const withClass = (m: Mounted, name: string): Host[] => m.all().filter((h) => String(h.props.className ?? '').split(/\s+/).includes(name))
const words = (m: Mounted): string => m.all().filter((h) => h.type !== '#text').slice(0, 1).map(textOf).join(' ')
let open: Mounted | null = null
const show = async (el: JSX.Element): Promise<Mounted> => { open = await mount(el); return open }

afterEach(async () => {
  await open?.unmount()
  open = null
  useTutorial.setState({ active: false })
  useDemo.setState({ active: false })
  useBuilder.setState({ active: false })
  useLadder.setState({ owner: '', progress: NO_PROGRESS, decode: null })
  useStatusPanel.setState({ open: null })
  useTerrain.setState({ sheet: false })
})

/** The chip's own button (not the card's). */
const chipOf = (m: Mounted): Host | undefined => withClass(m, 'nextchip')[0]
const tapChip = async (m: Mounted): Promise<void> => { (chipOf(m)!.props.onClick as () => void)(); await settled() }

describe('the NEXT chip', () => {
  it('says NEXT with a blue dot, nothing else: no name, no sentence, no count', async () => {
    at({ 'first-survey': 1, 'first-dig': 2 })
    const m = await show(<NextChip />)
    const chip = chipOf(m)!
    expect(textOf(withClass(m, 'nextchip__word')[0])).toBe(NEXT_WORD)
    // The blue diamond on its top right corner, where the fold arrow carries its amber one; the arrow's plate under it.
    expect(withClass(m, 'nextchip__pip')).toHaveLength(1)
    expect(withClass(m, 'nextchip__plate')[0].props.className).toBe('nextchip__plate hudplate chamfered')
    // On screen the chip says only NEXT: the goal's name is in its accessible name, the screen reader's line is empty.
    expect(textOf(chip)).toBe('NEXT')
    expect(m.says('QUARRY CHARGE')).toBe(false)
    expect(m.says('Compile the Quarry Charge')).toBe(false)
    expect(words(m)).not.toMatch(/\d+ \/ \d+/)
    expect(String(chip.props['aria-label'])).toBe('Next badge: QUARRY CHARGE')
  })
  it('keeps one size whatever the goal: no reserved name width, the same word every rung', async () => {
    at({})
    const m = await show(<NextChip />)
    expect(chipOf(m)!.props.style).toBeUndefined()
    const first = textOf(chipOf(m)!)
    at({ 'first-survey': 1, 'first-dig': 2, 'quarry-charge': 3 })
    await settled()
    expect(textOf(chipOf(m)!)).toBe(first)
  })
  it('stands aside in the tutorial, the /demo tour and BUILD, unseen but keeping its room, so the arrow never moves', async () => {
    at({})
    const m = await show(<NextChip />)
    const wrap = (): Host => withClass(m, 'nextchip-wrap')[0]
    expect(wrap().props.className).toBe('nextchip-wrap')
    for (const [on, off] of [
      [() => useTutorial.setState({ active: true }), () => useTutorial.setState({ active: false })],
      [() => useDemo.setState({ active: true }), () => useDemo.setState({ active: false })],
      [() => useBuilder.setState({ active: true }), () => useBuilder.setState({ active: false })],
    ] as const) {
      await tapChip(m)
      expect(withClass(m, 'nextcard')).toHaveLength(1)
      on()
      await new Promise((r) => setTimeout(r, 5))
      // Still laid out (the same chip, its room kept), but hidden (styles.css .is-away), out of the tab order and the
      // screen reader's reach, and its card closed.
      expect(withClass(m, 'nextchip')).toHaveLength(1)
      expect(String(wrap().props.className)).toContain('is-away')
      expect(wrap().props['aria-hidden']).toBe(true)
      expect(chipOf(m)!.props.tabIndex).toBe(-1)
      expect(withClass(m, 'nextcard')).toHaveLength(0)
      off()
      await new Promise((r) => setTimeout(r, 5))
      expect(wrap().props.className).toBe('nextchip-wrap')
      expect(chipOf(m)!.props.tabIndex).toBeUndefined()
    }
  })
  it('a rung earned on screen: the word decodes, same length all the way, then rests on NEXT', async () => {
    at({ 'first-survey': 1 })
    useLadder.setState({ decode: { from: 'first-survey', to: 'first-dig', at: performance.now() } })
    const m = await show(<NextChip />)
    const word = (): string => textOf(withClass(m, 'nextchip__word')[0])
    expect(withClass(m, 'is-decoding')).toHaveLength(1)
    expect(word()).toHaveLength(NEXT_WORD.length)
    await vi.waitFor(() => expect(useLadder.getState().decode).toBeNull(), { timeout: 3000 })
    await new Promise((r) => setTimeout(r, 5))
    expect(word()).toBe(NEXT_WORD)
    expect(withClass(m, 'is-decoding')).toHaveLength(0)
  })
  it('is gone once every rung is earned, and before the ladder knows whose it is', async () => {
    at(Object.fromEntries(LADDER_RUNGS.map((r) => [r.id, 1])))
    const m = await show(<NextChip />)
    expect(withClass(m, 'nextchip')).toHaveLength(0)
    useLadder.setState({ owner: '', progress: NO_PROGRESS })
    await new Promise((r) => setTimeout(r, 5))
    expect(withClass(m, 'nextchip')).toHaveLength(0)
  })
})

describe('the NEXT card', () => {
  it('a tap opens it: the picture, the name, the directions and OPEN BADGES; the chip again closes it', async () => {
    at({ 'first-survey': 1, 'first-dig': 2 })
    const m = await show(<NextChip />)
    expect(withClass(m, 'nextcard')).toHaveLength(0)
    await tapChip(m)
    const [card] = withClass(m, 'nextcard')
    expect(card).toBeDefined()
    expect(chipOf(m)!.props['aria-expanded']).toBe(true)
    expect(withClass(m, 'badges__medal--card')).toHaveLength(1)
    // The goal's pictogram, at the card's size.
    expect(m.all().filter((h) => h.type === 'img').map((h) => h.props.width)).toEqual([64])
    expect(textOf(withClass(m, 'nextcard__name')[0])).toBe('QUARRY CHARGE')
    expect(textOf(withClass(m, 'nextcard__goal')[0])).toBe('Compile the Quarry Charge blueprint by building its block pattern and smashing it.')
    expect(m.buttons('OPEN BADGES')).toHaveLength(1)
    // The shared ✕ on its title line.
    expect(withClass(m, 'modal-close')).toHaveLength(1)
    expect(useStatusPanel.getState().open).toBe('next')
    await tapChip(m)
    expect(withClass(m, 'nextcard')).toHaveLength(0)
  })
  it('✕ closes it, and another status panel opening closes it', async () => {
    at({})
    const m = await show(<NextChip />)
    await tapChip(m)
    ;(withClass(m, 'modal-close')[0]!.props.onClick as () => void)()
    await settled()
    expect(withClass(m, 'nextcard')).toHaveLength(0)
    await tapChip(m)
    useStatusPanel.setState({ open: 'people' })
    await settled()
    expect(withClass(m, 'nextcard')).toHaveLength(0)
  })
  it('closes when the chip stands aside, and when the last rung is earned', async () => {
    at({})
    const m = await show(<NextChip />)
    await tapChip(m)
    useBuilder.setState({ active: true })
    await settled()
    expect(useStatusPanel.getState().open).toBeNull()
    useBuilder.setState({ active: false })
    await settled()
    await tapChip(m)
    at(Object.fromEntries(LADDER_RUNGS.map((r) => [r.id, 1])))
    await settled()
    expect(withClass(m, 'nextcard')).toHaveLength(0)
    expect(useStatusPanel.getState().open).toBeNull()
  })
  it('OPEN BADGES closes the card and opens the Bag on BADGES', async () => {
    at({})
    const m = await show(<NextChip />)
    await tapChip(m)
    await m.press('OPEN BADGES')
    expect(useStatusPanel.getState().open).toBeNull()
    expect(useTerrain.getState().sheet).toBe(true)
    expect(useBagOpen.getState().tab).toBe('badges')
    expect(withClass(m, 'nextcard')).toHaveLength(0)
  })
  it('openBadges from anywhere: the Bag on BADGES, nothing picked', () => {
    useBagOpen.setState({ tab: 'make' })
    openBadges()
    expect(useBagOpen.getState()).toMatchObject({ tab: 'badges', forSlot: false, pick: null })
    expect(useTerrain.getState().sheet).toBe(true)
  })
})

/** A stand-in page for the fresh-press guard: elements that know their card, a window that dispatches in capture order. */
function page() {
  type El = { id: string; card: string | null; control: boolean; closest: (s: string) => El | null }
  const card: El = { id: 'card', card: 'card', control: false, closest: (s) => (s.includes('nextcard') ? card : null) }
  const make = (id: string, inCard: boolean, control: boolean): El => {
    const el: El = { id, card: inCard ? 'card' : null, control, closest: (s) => (s.includes('nextcard') ? (inCard ? card : null) : control && s.includes('button') ? el : null) }
    return el
  }
  const listeners: Record<string, Array<(e: Event) => void>> = {}
  const win = {
    addEventListener: (t: string, f: (e: Event) => void) => { (listeners[t] ??= []).push(f) },
    removeEventListener: (t: string, f: (e: Event) => void) => { listeners[t] = (listeners[t] ?? []).filter((g) => g !== f) },
  }
  const fire = (type: string, target: El, detail = 1): boolean => {
    let stopped = false
    const e = { type, target, detail, preventDefault: () => {}, stopImmediatePropagation: () => { stopped = true }, stopPropagation: () => {} } as unknown as Event
    for (const f of listeners[type] ?? []) f(e)
    return !stopped
  }
  return { win, fire, chip: make('chip', false, true), button: make('open', true, true), text: make('text', true, false) }
}

const installFreshPress: typeof installPressGuard = (win, inside) => installPressGuard(win, inside, undefined, { fresh: true })

describe('the fresh-press rule on the NEXT card (hooks/usePressGuard.ts useFreshPress)', () => {
  const inside = (el: Element): Element | null => el.closest('.nextcard')
  it('the press that opened the card never presses its button: its click is stopped', () => {
    const p = page()
    p.fire('pointerdown', p.chip)
    // The card opens while the finger is still down; the lift's click lands on OPEN BADGES.
    const stop = installFreshPress(p.win, inside)
    expect(p.fire('click', p.button)).toBe(false)
    stop()
  })
  it('a press begun on the button after the card opened goes through; one begun elsewhere in the card does not', () => {
    const p = page()
    const stop = installFreshPress(p.win, inside)
    p.fire('pointerdown', p.button)
    expect(p.fire('click', p.button)).toBe(true)
    p.fire('pointerdown', p.text)
    expect(p.fire('click', p.button)).toBe(false)
    stop()
  })
  it('a keyboard click (detail 0) always goes through, and clicks outside the card are never touched', () => {
    const p = page()
    const stop = installFreshPress(p.win, inside)
    expect(p.fire('click', p.button, 0)).toBe(true)
    expect(p.fire('click', p.chip)).toBe(true)
    stop()
    // Uninstalled: nothing is stopped.
    expect(p.fire('click', p.button)).toBe(true)
  })
})

describe('BADGES in the Bag', () => {
  it('every rung with its directions, earned ones with their day, the goal marked NEXT, later ones locked', async () => {
    at({ 'first-survey': 1_797_000_000 }, 1_797_000_000)
    const m = await show(<BagBadges />)
    for (const r of LADDER_RUNGS) {
      expect(m.says(r.title)).toBe(true)
      // Every row's directions, earned or not (owner, 2026-12-19).
      expect(m.says(r.goal)).toBe(true)
    }
    expect(withClass(m, 'badges__goal')).toHaveLength(LADDER_RUNGS.length)
    expect(withClass(m, 'badges__row--earned')).toHaveLength(1)
    expect(withClass(m, 'badges__row--goal')).toHaveLength(1)
    expect(withClass(m, 'badges__row--later')).toHaveLength(LADDER_RUNGS.length - 2)
    expect(m.says(new Date(1_797_000_000 * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }))).toBe(true)
    // The earned row keeps both: its directions and its day.
    const earned = withClass(m, 'badges__row--earned')[0]!
    expect(textOf(earned)).toContain('Survey a chunk.')
    expect(textOf(earned)).toContain('2026')
    expect(m.says('NEXT')).toBe(true)
    expect(m.says(`1 / ${LADDER_RUNGS.length}`)).toBe(true)
  })
  it('a reward\'s blueprint by name', async () => {
    at({ 'first-survey': 10 }, 10)
    const m = await show(<BadgesList />)
    expect(m.says('BLUEPRINT: QUARRY CHARGE')).toBe(true)
    expect(m.says('BLUEPRINT: MISSILES')).toBe(true)
  })
  it('useBadgesUnseen: true while a badge was earned since BADGES was last seen', async () => {
    let seen: boolean | null = null
    function Probe(): null { seen = useBadgesUnseen(); return null }
    at({ 'first-survey': 10 }, 10)
    await show(<Probe />)
    expect(seen).toBe(false)
    at({ 'first-survey': 10, 'first-dig': 11 }, 10)
    await settled()
    expect(seen).toBe(true)
  })
  it('rewardName: the game blueprint\'s title, or nothing', () => {
    expect(rewardName(LADDER_RUNGS.find((r) => r.id === 'first-dig')!)).toBe('Quarry Charge')
    expect(rewardName(LADDER_RUNGS.find((r) => r.id === 'glowcore')!)).toBeNull()
  })
})

describe('a badge\'s picture (the art slot)', () => {
  const base: LadderRung = { ...LADDER_RUNGS[0]!, art: undefined }
  it('every rung has its pictogram (the approved flat set, by id); locked further on is its own picture greyed (option B)', async () => {
    expect(LOCKED_LOOK).toBe('dim')
    for (const r of LADDER_RUNGS) expect(r.art, r.id).toBeDefined()
    const r = LADDER_RUNGS[1]!
    const m = await show(<>{(['earned', 'goal', 'later'] as const).map((st) => <BadgeMedal key={st} rung={r} state={st} />)}</>)
    const imgs = m.all().filter((h) => h.type === 'img')
    expect(imgs).toHaveLength(3)
    expect(imgs.map((h) => h.props.width)).toEqual([36, 36, 36])
    expect(imgs.map((h) => String(h.props.className).includes('badges__art--locked'))).toEqual([false, false, true])
    expect(new Set(imgs.map((h) => h.props.src)).size).toBe(1)
  })
  it('without art: the Award, earned or the goal; a lock further on', async () => {
    const m = await show(<>{(['earned', 'goal', 'later'] as const).map((st) => <BadgeMedal key={st} rung={base} state={st} />)}</>)
    const medals = withClass(m, 'badges__medal')
    expect(medals.map((h) => h.props['data-art'])).toEqual(['none', 'none', 'none'])
    expect(medals.map((h) => String((h.children[0] as Host).props.className))).toEqual([
      expect.stringContaining('lucide-award'), expect.stringContaining('lucide-award'), expect.stringContaining('lucide-lock'),
    ])
  })
  it('with art: the rung\'s own picture, at the size asked', async () => {
    const drawn: number[] = []
    function Pictogram({ size }: { size: number }): JSX.Element { drawn.push(size); return <svg className="pictogram" width={size} height={size} /> }
    const rung: LadderRung = { ...base, art: Pictogram }
    const m = await show(<><BadgeMedal rung={rung} state="earned" /><BadgeMedal rung={rung} state="goal" size="card" /></>)
    expect(withClass(m, 'pictogram')).toHaveLength(2)
    expect(withClass(m, 'badges__medal').map((h) => h.props['data-art'])).toEqual(['own', 'own'])
    expect(drawn).toContain(36)
    expect(drawn).toContain(64)
    // The padlock badge (option A) ships too, one constant away.
    expect(badgeArtUrl('locked')).toBeTruthy()
  })
})

describe('NEXT on the fold arrow\'s row (owner, 2026-12-19: "same size vertically as the fold chip ... sit left of the fold chip ... match the CHAIN text")', () => {
  const CSS = readFileSync(fileURLToPath(new URL('../../styles.css', import.meta.url)), 'utf8')
  const APP = readFileSync(fileURLToPath(new URL('../../App.tsx', import.meta.url)), 'utf8')
  /** One rule's declarations, by its exact selector, as a map. */
  const rule = (sel: string): Record<string, string> => {
    const at = CSS.indexOf(`\n${sel} {`)
    expect(at, sel).toBeGreaterThanOrEqual(0)
    const body = CSS.slice(CSS.indexOf('{', at) + 1, CSS.indexOf('}', at))
    return Object.fromEntries(body.split(';').map((d) => d.replace(/\/\*[\s\S]*?\*\//g, '').trim()).filter(Boolean).map((d) => [d.slice(0, d.indexOf(':')).trim(), d.slice(d.indexOf(':') + 1).trim()]))
  }
  it('is rendered left of the arrow, on one row, and folds away with the chips', () => {
    const row = APP.slice(APP.indexOf('<div className="foldrow">'))
    expect(row.indexOf('<NextChip />')).toBeGreaterThan(0)
    expect(row.indexOf('<NextChip />')).toBeLessThan(row.indexOf('<ChipFold '))
    expect(row.slice(0, row.indexOf('<NextChip />'))).toContain("chipPhase !== 'hidden'")
    // Not under the status row any more.
    expect(APP.match(/<NextChip \/>/g)).toHaveLength(1)
  })
  it('is the arrow\'s height and chamfer, and its words are the CHAIN chip\'s', () => {
    const next = rule('.nextchip')
    const fold = rule('.chipfold')
    const chain = rule('.explorer__toggle--compact')
    expect(next.height).toBe(fold['--cf-h'])
    expect(rule('.nextchip__plate')['--chamfer']).toBe(rule('.chipfold__plate')['--chamfer'])
    for (const k of ['font-family', 'font-size', 'line-height', 'letter-spacing', 'color', 'text-shadow']) expect(next[k], k).toBe(chain[k])
    expect(next['font-weight']).toBe(chain['font-weight'])
  })
  it('wears the arrow\'s pip on its top right, in cyan', () => {
    const pip = rule('.nextchip__pip')
    const fold = rule('.chipfold__pip')
    for (const k of ['position', 'top', 'right', 'width', 'height', 'rotate', 'pointer-events']) expect(pip[k], k).toBe(fold[k])
    expect(pip.background).toContain('--accent')
  })
  it('with its card open, every other chip, the arrow and the lines under it are out of sight', () => {
    // The owner's 2026-12-05 rule (styles.css "One chip open"): the stack hidden, the open chip and its card kept.
    const block = CSS.slice(CSS.indexOf('/* ---------- One chip open'), CSS.indexOf('/* ---------- The CHAIN explorer\'s scrubber'))
    expect(block).toContain('.instruments:has(.nextcard) { visibility: hidden; }')
    expect(block).toContain('.instruments:has(.nextcard) :is(.nextchip-wrap, .nextchip, .nextcard),')
  })
})
