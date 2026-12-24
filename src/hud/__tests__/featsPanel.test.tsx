/**
 * featsPanel.test.tsx - FEATS in the Bag's BADGES (hud/FeatsPanel.tsx): the other list behind the two headings'
 * switch, a row a feat with its tier points, what counts and the number now; nothing earned shown dimmed; no CLAIM.
 */

import { afterEach, describe, expect, it } from 'vitest'
import { mount, settled, textOf, type Host, type Mounted } from '../../test/elementRoot'
import { BagBadges, useBadgesUnseen } from '../BadgesPanel'
import { FeatsList, featCount } from '../FeatsPanel'
import { keepBadgesScroll, showBadgesView, useBadgesView } from '../badgesView'
import { FEATS, NO_FEATS, NO_NUMBERS, type FeatFacts, type FeatProgress } from '../../lib/feats/feats'
import { FEAT_LIT, featArtUrl } from '../../lib/feats/featArt'
import { useFeats } from '../../store/useFeats'
import { useLadder } from '../../store/useLadder'
import { useCyberspace } from '../../store/useCyberspace'
import { NO_PROGRESS } from '../../lib/ladder/ladder'
import { LADDER_RUNGS } from '../../lib/ladder/rungs'

const PK = 'cd'.repeat(32)
const NO_FACTS: FeatFacts = { n: NO_NUMBERS, begun: false, stats: {}, streak: 0, rareKinds: 0 }
const at = (progress: FeatProgress, facts: Partial<FeatFacts> = {}, owner = PK): void => {
  useCyberspace.setState({ identity: { ...useCyberspace.getState().identity, pubkey: PK } })
  useFeats.setState({ owner, progress, facts: { ...NO_FACTS, n: progress.n, begun: progress.begun, ...facts } })
}
const withClass = (m: Mounted, name: string): Host[] => m.all().filter((h) => String(h.props.className ?? '').split(/\s+/).includes(name))
const row = (m: Mounted, id: string): Host => withClass(m, 'feats__row').find((h) => h.props['data-feat'] === id)!
const inside = (h: Host, name: string): Host[] => {
  const out: Host[] = []
  const walk = (x: Host): void => { if (String(x.props?.className ?? '').split(/\s+/).includes(name)) out.push(x); for (const c of x.children ?? []) if (typeof c === 'object' && c) walk(c as Host) }
  walk(h)
  return out
}
let open: Mounted | null = null
const show = async (el: JSX.Element): Promise<Mounted> => { open = await mount(el); return open }

afterEach(async () => {
  await open?.unmount()
  open = null
  useFeats.setState({ owner: '', progress: NO_FEATS, facts: NO_FACTS })
  useLadder.setState({ owner: '', progress: NO_PROGRESS, decode: null })
  useBadgesView.setState({ view: 'badges', scroll: { badges: 0, feats: 0 } })
})

describe('FEATS in the Bag', () => {
  it('every feat has its picture', () => {
    for (const f of FEATS) expect(featArtUrl(f.id), f.id).toBeTruthy()
  })
  it('nothing earned: twelve rows dimmed, each with what counts and the way to its first tier, 0 / 12', async () => {
    at(NO_FEATS)
    const m = await show(<FeatsList />)
    expect(withClass(m, 'feats__row')).toHaveLength(12)
    expect(withClass(m, 'feats__row--none')).toHaveLength(12)
    expect(withClass(m, 'feats__row--earned')).toHaveLength(0)
    for (const f of FEATS) { expect(m.says(f.title)).toBe(true); expect(m.says(f.goal)).toBe(true) }
    expect(textOf(row(m, 'salvo'))).toContain('0 / 100')
    expect(withClass(m, 'badges__date')).toHaveLength(0)
  })
  it('a few: the tier points lit, the number toward the next tier, the day the tier was earned', async () => {
    const p: FeatProgress = { ...NO_FEATS, earned: { 'salvo:1': 1_797_000_000, 'salvo:2': 1_797_090_000, 'full-band:1': 1_797_000_000 } }
    at(p, { stats: { missiles: 1240 }, rareKinds: 7 })
    const m = await show(<FeatsList />)
    const salvo = row(m, 'salvo')
    expect(salvo.props['data-tier']).toBe(2)
    expect(String(salvo.props.className)).toContain('feats__row--earned')
    expect(textOf(salvo)).toContain('1,240 / 10,000')
    expect(textOf(salvo)).toContain(new Date(1_797_090_000 * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }))
    const points = m.all().filter((h) => h.type === 'polygon')
    // Four points on SALVO, two of them lit; a feat with one tier draws none.
    const lit = points.filter((h) => h.props.fill === FEAT_LIT)
    expect(lit).toHaveLength(2)
    expect(inside(row(m, 'full-band'), 'feats__points')).toHaveLength(0)
    expect(textOf(row(m, 'full-band'))).toContain('7')
    expect(textOf(row(m, 'full-band'))).not.toContain('/')
  })
  it('a tier once earned stays shown when the number has fallen, and the number runs toward the tier after it', async () => {
    at({ ...NO_FEATS, earned: { 'hoard:1': 5 } }, { n: { ...NO_NUMBERS, hoard: 10000 } })
    const m = await show(<FeatsList />)
    expect(row(m, 'hoard').props['data-tier']).toBe(1)
    expect(textOf(row(m, 'hoard'))).toContain('10,000 / 100,000')
  })
  it('another identity\'s record is never shown as yours', async () => {
    at({ ...NO_FEATS, earned: { 'salvo:1': 5 } }, { stats: { missiles: 500 } }, 'ef'.repeat(32))
    const m = await show(<FeatsList />)
    expect(withClass(m, 'feats__row--earned')).toHaveLength(0)
    expect(textOf(row(m, 'salvo'))).toContain('0 / 100')
  })
  it('the two headings are the switch: both counts on one line, one list at a time, and no CLAIM anywhere', async () => {
    useLadder.setState({ owner: PK, progress: { ...NO_PROGRESS, earned: { 'first-survey': 10 }, seen: 10 }, decode: null })
    at({ ...NO_FEATS, earned: { 'salvo:1': 5 }, seen: 10 }, { stats: { missiles: 100 } })
    const m = await show(<BagBadges />)
    const tabs = (): Host[] => withClass(m, 'bagbadges__tab')
    expect(tabs().map((t) => textOf(t).replace(/\s+/g, ''))).toEqual([`BADGES1/${LADDER_RUNGS.length}`, 'FEATS1/12'])
    expect(tabs().map((t) => t.props['aria-pressed'])).toEqual([true, false])
    // BADGES first: the ladder's rows, no feat.
    expect(withClass(m, 'feats__row')).toHaveLength(0)
    expect(withClass(m, 'badges__goal')).toHaveLength(LADDER_RUNGS.length)
    ;(tabs()[1].props.onClick as () => void)()
    await settled()
    expect(tabs().map((t) => t.props['aria-pressed'])).toEqual([false, true])
    expect(withClass(m, 'feats__row')).toHaveLength(12)
    expect(withClass(m, 'badges__goal')).toHaveLength(0)
    // Both counts stay where they were.
    expect(tabs().map((t) => textOf(t).replace(/\s+/g, ''))).toEqual([`BADGES1/${LADDER_RUNGS.length}`, 'FEATS1/12'])
    const all = m.all()
    expect(all.map(textOf).join(' ')).not.toMatch(/claim/i)
    expect(all.filter((h) => h.type === 'button').map(textOf).join(' ')).not.toMatch(/claim|award|send|publish/i)
    ;(tabs()[0].props.onClick as () => void)()
    await settled()
    expect(withClass(m, 'feats__row')).toHaveLength(0)
  })
  it('each list keeps where it was scrolled to', () => {
    useBadgesView.setState({ view: 'badges', scroll: { badges: 0, feats: 0 } })
    showBadgesView('feats', 310)
    expect(useBadgesView.getState()).toEqual({ view: 'feats', scroll: { badges: 310, feats: 0 } })
    showBadgesView('badges', 120)
    expect(useBadgesView.getState()).toEqual({ view: 'badges', scroll: { badges: 310, feats: 120 } })
    keepBadgesScroll(40)
    expect(useBadgesView.getState().scroll).toEqual({ badges: 40, feats: 120 })
  })
  it('a feat not yet seen puts the dot on the FEATS heading, and only there', async () => {
    at({ ...NO_FEATS, earned: { 'salvo:1': 30 }, seen: 20 }, { stats: { missiles: 100 } })
    const m = await show(<BagBadges />)
    const tabs = withClass(m, 'bagbadges__tab')
    expect(inside(tabs[0], 'bagbadges__dot')).toHaveLength(0)
    expect(inside(tabs[1], 'bagbadges__dot')).toHaveLength(1)
    await open?.unmount()
    at({ ...NO_FEATS, earned: { 'salvo:1': 30 }, seen: 30 }, { stats: { missiles: 100 } })
    const seen = await show(<BagBadges />)
    expect(withClass(seen, 'bagbadges__dot')).toHaveLength(0)
  })
  it('a rung not yet seen puts the dot on the BADGES heading, so it is found when the Bag opens on FEATS', async () => {
    useLadder.setState({ owner: PK, progress: { ...NO_PROGRESS, earned: { 'first-survey': 30 }, seen: 20 }, decode: null })
    at({ ...NO_FEATS, seen: 20 })
    useBadgesView.setState({ view: 'feats', scroll: { badges: 0, feats: 0 } })
    const m = await show(<BagBadges />)
    const tabs = withClass(m, 'bagbadges__tab')
    expect(inside(tabs[0], 'bagbadges__dot')).toHaveLength(1)
    expect(inside(tabs[1], 'bagbadges__dot')).toHaveLength(0)
  })
  it('the dot: a feat\'s tier earned since BADGES was last seen', async () => {
    let seen: boolean | null = null
    function Probe(): null { seen = useBadgesUnseen(); return null }
    at({ ...NO_FEATS, earned: { 'salvo:1': 20 }, seen: 20 })
    await show(<Probe />)
    expect(seen).toBe(false)
    await open?.unmount()
    at({ ...NO_FEATS, earned: { 'salvo:1': 20, 'salvo:2': 30 }, seen: 20 })
    await show(<Probe />)
    expect(seen).toBe(true)
  })
  it('featCount: toward the next tier, capped at it, and alone at the top', () => {
    const salvo = FEATS.find((f) => f.id === 'salvo')!
    expect(featCount(salvo, 0, 0)).toBe('0 / 100')
    expect(featCount(salvo, 99.9, 0)).toBe('99 / 100')
    expect(featCount(salvo, 1240, 2)).toBe('1,240 / 10,000')
    expect(featCount(salvo, 250000, 4)).toBe('250,000')
  })
})
