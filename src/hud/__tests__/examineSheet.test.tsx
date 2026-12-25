/**
 * examineSheet.test.tsx: EXAMINE's drafting sheet (hud/blueprint/ExamineSheet)
 * says only what a finder may know. PRIZE names the prize only when its
 * maker chose to show the name, never with the blueprint's title; an outline
 * or pictures that did not come say so in plain words instead of "0 views";
 * and a maker examining their own gets FINDER and MAKER, FINDER first, the
 * sheet redrawn in place. Every blueprint, whatever its shape and whoever
 * made it, has the same sections in the same order on a phone and a desktop,
 * and each layer its own list of blocks. Mounted with no DOM: the canvases have no context
 * and are left blank.
 */
import { describe, expect, it } from 'vitest'

;(globalThis as { window?: unknown }).window ??= globalThis

import { createElement } from 'react'
import { cellIndex, fullView, type FinderView, type PrizeReveal } from '../../lib/blueprint/format'
import { mount, textOf, type Host } from '../../test/elementRoot'
import { COMPILER_CARD_ID, FLARE_CARD_ID, GAME_CONSTRUCTION, GAME_CONSTRUCTION_SHEET, GAME_CONSTRUCTION_SHORT, GAME_NO_DEPLOY, MISSILE_CARD_ID, POD_CARD_ID, QUARRY_CARD_ID, QUARRY_NO_DEPLOY, gamePrizeName, gameRequires } from '../../lib/blueprint/gameCard'
import { MISSILE_COUNT } from '../../lib/swarm/swarmRules'
import { GAME_GIFTS } from '../../lib/blueprint/gameBlueprint'
import { COMPILER_GIFT, SHIP_GIFTS } from '../../lib/blueprint/gameBlueprint'
import { SAILFIN } from '../../lib/ships/shipDef'
import { MISSILE_BATTERY_RECIPE } from '../../lib/blueprint/recipes'
import { BLOCK_PX, ExamineSheet, MYSTERY_PRIZE, NAME_HIDDEN, NO_PICTURES, constructionShort, constructionWords, materialsWords, prizeShort, prizeWords, shareInSight, type ExamineBlueprint, type ExamineMaker } from '../blueprint/ExamineSheet'

/** Two blocks side by side, a Gridstone and a Glowcore; a finder is shown the Glowcore alone. */
const FULL: FinderView = fullView({ size: [2, 1, 1], cells: Uint16Array.from([1, 42]) })
const FINDER: FinderView = { size: [2, 1, 1], occupied: [true, true], revealed: new Map([[1, 42]]) }

function blueprint(reveal: PrizeReveal, extra: Partial<ExamineBlueprint['prize']> = {}): ExamineBlueprint {
  return { name: 'Sky Shrine', maker: 'you', description: '', view: FINDER, prize: { reveal, views: {}, ...extra }, lock: 'standard', drawnAt: 1_800_000_000 }
}

const noop = (): void => {}
function under(h: Host, pick: (n: Host) => boolean): Host[] {
  const out: Host[] = []
  const walk = (n: Host | string): void => { if (typeof n === 'string') return; if (pick(n)) out.push(n); n.children.forEach(walk) }
  walk(h)
  return out
}
const SAILFIN_VIEW = fullView(SHIP_GIFTS.find((g) => g.cardId === SAILFIN.cardId)!.recipe)
const w = window as unknown as { matchMedia?: (q: string) => { matches: boolean } }
/** Runs `each` on a phone's width and on a wide screen. */
async function onBoth(each: (phone: boolean) => Promise<void>): Promise<void> {
  const had = w.matchMedia
  try {
    for (const phone of [true, false]) {
      w.matchMedia = (q: string) => ({ matches: phone && q === '(max-width: 520px)' })
      await each(phone)
    }
  } finally { w.matchMedia = had }
}
const sheetOf = (m: { all: () => Host[] }): Host => m.all().find((h) => h.props.role === 'dialog')!
const prizeBox = (m: { all: () => Host[] }): string => {
  const box = m.all().find((h) => h.props.className === 'bp-ex__box' && textOf(h).startsWith('PRIZE'))
  return box ? textOf(box) : ''
}

describe('every layer and the cutaway', () => {
  const layerLabels = (m: { all: () => Host[] }): string[] => m.all().filter((h) => h.type === 'span' && /^LAYER Y\d+$/.test(textOf(h))).map(textOf)
  const hasCut = (m: { all: () => Host[] }): boolean => m.all().some((h) => h.props.className === 'bp-ex__panel bp-ex__panel--cut')

  it('every game blueprint shows a section through each layer, bottom to top, then the front quarter cut away', async () => {
    for (const gift of GAME_GIFTS) {
      const view = fullView(gift.recipe)
      const m = await mount(createElement(ExamineSheet, { bp: { ...blueprint('render'), view, game: true }, onClose: noop }))
      expect(hasCut(m)).toBe(true)
      expect(layerLabels(m)).toEqual(Array.from({ length: view.size[1] }, (_, y) => `LAYER Y${y}`))
      expect(m.says('FRONT QUARTER CUT AWAY')).toBe(true)
      await m.unmount()
    }
  })

  it('the Missile Battery shows its four layers (owner, 2026-12-19: "the missile battery blueprint is missing the layers cutaways")', async () => {
    const m = await mount(createElement(ExamineSheet, { bp: { ...blueprint('render'), name: 'Missile Battery', view: fullView(MISSILE_BATTERY_RECIPE), game: true }, onClose: noop }))
    expect(layerLabels(m)).toEqual(['LAYER Y0', 'LAYER Y1', 'LAYER Y2', 'LAYER Y3'])
    await m.unmount()
  })

  it('a player\'s build with no inside has them all the same', async () => {
    const m = await mount(createElement(ExamineSheet, { bp: { ...blueprint('render'), view: fullView(MISSILE_BATTERY_RECIPE) }, onClose: noop }))
    expect(hasCut(m)).toBe(true)
    expect(layerLabels(m)).toEqual(['LAYER Y0', 'LAYER Y1', 'LAYER Y2', 'LAYER Y3'])
    await m.unmount()
  })
})

describe('a block is the same readable size whatever the recipe (owner, 2026-12-22: "the block layout is too small")', () => {
  const drawn = (m: { all: () => Host[] }, label: RegExp): Array<[number, number]> => m.all()
    .filter((h) => h.type === 'canvas' && label.test(String(h.props['aria-label'])))
    .map((h) => { const st = h.props.style as { width: number; height: number }; return [st.width, st.height] })

  it('28 px on a phone and 32 px on a wide screen, in the six views, every layer and both cuts, for a small build and a big one', async () => {
    await onBoth(async (phone) => {
      const px = phone ? 28 : 32
      expect(BLOCK_PX[phone ? 'phone' : 'wide']).toBe(px)
      for (const view of [fullView(COMPILER_GIFT.recipe), SAILFIN_VIEW]) {
        const [sx, sy, sz] = view.size
        const m = await mount(createElement(ExamineSheet, { bp: { ...blueprint('render'), view, game: true }, onClose: noop }))
        const [z, y, x] = [[sx * px, sy * px], [sx * px, sz * px], [sz * px, sy * px]]
        expect(drawn(m, /^The build seen/)).toEqual([z, z, y, y, x, x])
        expect(drawn(m, /^Layer \d+/)).toEqual(Array.from({ length: sy }, () => [sx * px, sz * px]))
        // Along the longer of the two level sides, then across it.
        expect(drawn(m, /^Cut /)).toEqual(sx > sz ? [z, x] : [x, z])
        await m.unmount()
      }
    })
  })

  it('every layer has its name and its compass before its drawing, from the bottom up', async () => {
    const m = await mount(createElement(ExamineSheet, { bp: { ...blueprint('render'), view: SAILFIN_VIEW, game: true }, onClose: noop }))
    const slices = m.all().filter((h) => h.props.className === 'bp-ex__slice')
    expect(slices).toHaveLength(SAILFIN_VIEW.size[1])
    slices.forEach((h, y) => {
      expect(textOf(h).startsWith(`LAYER Y${y}`)).toBe(true)
      expect(under(h, (n) => n.type === 'canvas').map((n) => String(n.props['aria-label']).split(/[:,]/)[0])).toEqual(['Compass', `Layer ${y}`])
    })
    await m.unmount()
  })

  it('hidden blocks change no size on the sheet, are counted as hidden, and none is named', async () => {
    const some: FinderView = { ...SAILFIN_VIEW, revealed: new Map([...SAILFIN_VIEW.revealed].filter(([, id]) => id === 64)) }
    const sizes: unknown[] = []
    for (const view of [SAILFIN_VIEW, some]) {
      const m = await mount(createElement(ExamineSheet, { bp: { ...blueprint('render'), view, game: true }, onClose: noop }))
      sizes.push(drawn(m, /./))
      if (view === some) {
        // KNOWN MATERIALS first, then a list under each layer: Hullplate and the smoke are all any of them says.
        const names = m.all().filter((h) => h.props.className === 'bp-ex__pname').map(textOf)
        expect(names.slice(0, 2)).toEqual(['Hullplate', 'Still hidden'])
        expect([...new Set(names)].sort()).toEqual(['Hullplate', 'Still hidden'])
        expect(m.says(`× ${SAILFIN_VIEW.revealed.size - some.revealed.size}`)).toBe(true)
      }
      await m.unmount()
    }
    expect(sizes[1]).toEqual(sizes[0])
  })
})

describe('one sheet for every blueprint (owner, 2026-12-23: "Every layer having its own list of blocks would be super helpful", "Make sure it\'s the same on desktop and phone")', () => {
  const box = (x: number, y: number, z: number, at: (x: number, y: number, z: number) => number): FinderView => {
    const cells = new Uint16Array(x * y * z)
    for (let j = 0; j < y; j++) for (let k = 0; k < z; k++) for (let i = 0; i < x; i++) cells[cellIndex([x, y, z], i, j, k)] = at(i, j, k)
    return fullView({ size: [x, y, z], cells })
  }
  const SHAPES: Array<[string, FinderView]> = [
    ['small', FULL],
    ['flat', box(5, 1, 3, (i) => (i % 2 ? 42 : 1))],
    ['solid', box(3, 3, 3, (i, j) => (i === 1 && j === 1 ? 42 : 64))],
    ['large', SAILFIN_VIEW],
  ]
  const PANELS = ['title', 'iso', 'views', 'layers', 'cut', 'prize', 'tb']
  const panels = (m: { all: () => Host[] }): string[] => m.all().filter((h) => h.type === 'section').map((h) => /bp-ex__panel--(\w+)/.exec(String(h.props.className))?.[1] ?? '?')
  const listed = (h: Host): Array<[string, number]> => under(h, (n) => n.props.className === 'bp-ex__part')
    .map((n) => [textOf(under(n, (q) => q.props.className === 'bp-ex__pname')[0]!), Number(textOf(under(n, (q) => q.props.className === 'bp-ex__pcount')[0]!).replace('× ', ''))])
  /** Everything the sheet says and draws, sizes left out. */
  const read = (m: { all: () => Host[] }): unknown => [panels(m), m.all().filter((h) => h.type === 'canvas').map((h) => h.props['aria-label']), textOf(sheetOf(m))]

  it('the same sections in the same order, small, flat, solid or large, the same words and drawings on a phone and a wide screen', async () => {
    for (const [, view] of SHAPES) {
      for (const game of [true, false]) {
        const seen: unknown[] = []
        await onBoth(async () => {
          const m = await mount(createElement(ExamineSheet, { bp: { ...blueprint('render'), view, game }, onClose: noop }))
          expect(panels(m)).toEqual(PANELS)
          seen.push(read(m))
          await m.unmount()
        })
        expect(seen[0]).toEqual(seen[1])
      }
    }
  })

  it('KNOWN MATERIALS stands first, in the title panel', async () => {
    const m = await mount(createElement(ExamineSheet, { bp: blueprint('render'), onClose: noop }))
    const title = m.all().find((h) => h.type === 'section')!
    expect(under(title, (h) => h.props.className === 'bp-ex__part')).toHaveLength(2)
    await m.unmount()
  })

  it('six views, two along each axis, and two isometric drawings from opposite corners', async () => {
    const m = await mount(createElement(ExamineSheet, { bp: { ...blueprint('render'), view: SAILFIN_VIEW }, onClose: noop }))
    const words = textOf(sheetOf(m))
    const at = ['FACING THE SUN', 'FROM THE SUN', 'FROM ABOVE', 'FROM BELOW', 'FROM +X', 'FROM −X'].map((n) => words.indexOf(n))
    expect(at.every((n) => n > 0)).toBe(true)
    expect([...at].sort((a, b) => a - b)).toEqual(at)
    expect(m.says('FROM THE OPPOSITE CORNER')).toBe(true)
    expect(m.says('CUT LENGTHWISE')).toBe(true)
    expect(m.says('CUT CROSSWISE')).toBe(true)
    await m.unmount()
  })

  it('the layers\' lists add up to KNOWN MATERIALS exactly, in its order, the unknown ones as smoke', async () => {
    const views: Array<[string, FinderView]> = [...SHAPES]
    for (const [n, v] of SHAPES) views.push([`${n}, some hidden`, { ...v, revealed: new Map([...v.revealed].filter(([i]) => i % 3 !== 1)) }])
    for (const [, view] of views) for (const game of [true, false]) {
      const m = await mount(createElement(ExamineSheet, { bp: { ...blueprint('render'), view, game }, onClose: noop }))
      const title = m.all().find((h) => h.type === 'section')!
      const known = listed(title)
      const sums = new Map<string, number>()
      m.all().filter((h) => h.props.className === 'bp-ex__slice').forEach((slice, y) => {
        const own = listed(slice)
        const order = own.map(([name]) => known.findIndex(([k]) => k === name))
        expect([...order].sort((a, b) => a - b)).toEqual(order)
        for (const [name, n] of own) sums.set(name, (sums.get(name) ?? 0) + n)
        // What a layer says is unknown is what its drawing shows as smoke, no more.
        const [sx, , sz] = view.size
        const smoke = view.occupied.filter((o, i) => o && !view.revealed.has(i) && i >= cellIndex(view.size, 0, y, 0) && i <= cellIndex(view.size, sx - 1, y, sz - 1)).length
        expect(own.find(([name]) => name === 'Still hidden')?.[1] ?? 0).toBe(smoke)
      })
      expect(known.map(([name]) => [name, sums.get(name)])).toEqual(known)
      expect(sums.size).toBe(known.length)
      await m.unmount()
    }
  })
})

describe('the layers settle once the drawing is well in sight, on any screen', () => {
  it('as far in as it goes counts as all of it, also where the strip is smaller than the drawing', () => {
    const drawing = { width: 900, height: 540 }
    for (const strip of [{ width: 552, height: 250 }, { width: 358, height: 726 }, { width: 1180, height: 525 }]) {
      const most = { width: Math.min(drawing.width, strip.width), height: Math.min(drawing.height, strip.height) }
      expect(shareInSight(most, drawing, strip)).toBe(1)
      expect(shareInSight({ width: most.width / 4, height: most.height }, drawing, strip)).toBe(0.25)
    }
    expect(shareInSight({ width: 0, height: 0 }, { width: 0, height: 0 }, { width: 0, height: 0 })).toBe(0)
  })
})

describe('PRIZE on the sheet', () => {
  it('never names the prize unless its maker chose to: no shard name, and the blueprint title does not stand in', async () => {
    for (const reveal of ['description', 'silhouette', 'render'] as const) {
      const m = await mount(createElement(ExamineSheet, { bp: blueprint(reveal, { text: 'Something small and bright.' }), onClose: noop }))
      const box = prizeBox(m)
      // "Mystery" only when the prize is kept secret; a prize that shows says its name is hidden.
      expect(box).toContain(NAME_HIDDEN)
      expect(box.toLowerCase()).not.toContain('mystery')
      expect(box).not.toContain('Sky Shrine')
      expect(m.all().filter((h) => String(h.props.className).startsWith('bp-ex__ptitle')).map(textOf)).toEqual([NAME_HIDDEN])
      await m.unmount()
    }
    // Kept secret: a mystery, the redaction, and no name.
    const m = await mount(createElement(ExamineSheet, { bp: blueprint('hidden'), onClose: noop }))
    expect(m.all().filter((h) => h.props.className === 'bp-ex__ptitle').map(textOf)).toEqual([MYSTERY_PRIZE])
    expect(prizeBox(m)).not.toContain('Sky Shrine')
    expect(prizeBox(m)).toContain('Nothing more is shown. Build it and see.')
    await m.unmount()
  })

  it('the PRIZE tag on the panel equals the summary value, and the mapping holds: outline is hints, pictures or a shown name are public', async () => {
    const cases = [
      ['hidden', undefined, 'A mystery'],
      ['description', undefined, 'Hints only'],
      ['silhouette', undefined, 'Hints only'],
      ['render', undefined, 'Public information'],
      ['silhouette', 'Lantern of Chiba', 'Public information'],
    ] as const
    for (const [reveal, name, word] of cases) {
      const m = await mount(createElement(ExamineSheet, { bp: blueprint(reveal, name ? { name } : {}), onClose: noop }))
      const tag = m.all().find((h) => h.props.className === 'bp-ex__bh' && textOf(h).startsWith('PRIZE'))
      const row = m.all().find((h) => h.type === 'dt' && textOf(h) === 'PRIZE')
      expect(tag && textOf(tag)).toBe(`PRIZE${word}`)
      expect(prizeShort(reveal, !!name)).toBe(word)
      expect(row).toBeTruthy()
      await m.unmount()
    }
  })

  it('shows the prize\'s own name when its maker chose to show it', async () => {
    const m = await mount(createElement(ExamineSheet, { bp: blueprint('description', { name: 'Lantern of Chiba' }), onClose: noop }))
    expect(m.all().filter((h) => h.props.className === 'bp-ex__ptitle').map(textOf)).toEqual(['Lantern of Chiba'])
    await m.unmount()
  })

  it('an outline with no pictures says the pictures did not come, and nothing counts 0 views', async () => {
    const m = await mount(createElement(ExamineSheet, { bp: blueprint('silhouette'), onClose: noop }))
    expect(prizeBox(m)).toContain(NO_PICTURES)
    expect(m.says('0 views')).toBe(false)
    await m.unmount()
    expect(prizeWords('silhouette', 0)).toBe('shown as an outline')
    expect(prizeWords('render', 2)).toBe('shown as pictures in 2 views')
    expect(prizeWords('silhouette', 1)).toBe('shown as an outline in 1 view')
  })
})

describe('the summary', () => {
  const rows = (m: { all: () => Host[] }): string[] => {
    const dl = m.all().find((h) => h.props.className === 'bp-ex__settings')!
    return dl.children.map((c) => textOf(c))
  }

  it('reads MATERIALS, CONSTRUCTION, PRIZE in that order, with no numbers in front', async () => {
    const m = await mount(createElement(ExamineSheet, { bp: blueprint('silhouette'), onClose: noop }))
    expect(rows(m)).toEqual(['MATERIALS1 known / 1 unknown', 'CONSTRUCTIONMay be built anywhere', 'PRIZEHints only'])
    expect(m.says('RECIPE')).toBe(false)
    expect(m.all().filter((h) => h.type === 'dt').map(textOf)).toEqual(['MATERIALS', 'CONSTRUCTION', 'PRIZE'])
    expect(m.all().filter((h) => h.type === 'span' && textOf(h) === 'LOCK')).toHaveLength(0)
    await m.unmount()
  })

  it('a game card whose prize needs something says so last: REQUIRES The Swarm Pod (the missile\'s; owner, 2026-12-17)', async () => {
    const m = await mount(createElement(ExamineSheet, { bp: { ...blueprint('render'), game: true, gamePrize: gamePrizeName(MISSILE_CARD_ID), requires: gameRequires(MISSILE_CARD_ID) }, onClose: noop }))
    expect(m.all().filter((h) => h.type === 'dt').map(textOf)).toEqual(['MATERIALS', 'CONSTRUCTION', 'PRIZE', 'REQUIRES'])
    expect(rows(m).at(-1)).toBe('REQUIRESThe Swarm Pod')
    expect(rows(m)).toContain(`PRIZE${MISSILE_COUNT} Missiles`)
    await m.unmount()
    // No other card has the row.
    for (const id of [COMPILER_CARD_ID, QUARRY_CARD_ID, FLARE_CARD_ID, POD_CARD_ID]) expect(gameRequires(id)).toBeUndefined()
  })

  it('a location lock names its height, here and in the title block', async () => {
    const m = await mount(createElement(ExamineSheet, { bp: { ...blueprint('hidden'), lock: 'location', height: 5 }, onClose: noop }))
    expect(rows(m)[1]).toBe('CONSTRUCTIONMust be built in a specific h5 region')
    const tb = m.all().find((h) => h.props.className === 'bp-ex__tbgrid')!
    expect(textOf(tb)).toContain('CONSTRUCTIONh5 region')
    expect(textOf(tb)).toContain('VOLUME2 × 1 × 1')
    expect(textOf(tb)).not.toContain('BOX')
    expect(textOf(tb)).not.toContain('LOCK')
    expect(rows(m)[2]).toBe('PRIZEA mystery')
    await m.unmount()
  })

  it('drops the old captions: no Y0 line and no paragraph by the compass; the views are named for the sun', async () => {
    const m = await mount(createElement(ExamineSheet, { bp: blueprint('render'), onClose: noop }))
    expect(m.says('Y0 at the bottom')).toBe(false)
    expect(m.says('1 block = 1 gibson · volume 2 × 1 × 1')).toBe(true)
    expect(m.says('Every view on this sheet')).toBe(false)
    expect(m.says('box')).toBe(false)
    expect(m.says('BOX')).toBe(false)
    expect(m.says('FACING THE SUN')).toBe(true)
    expect(m.says('FROM THE SUN')).toBe(true)
    expect(m.says('+Z up · the sun at the top edge')).toBe(true)
    expect(m.says('+Z on the right')).toBe(true)
    await m.unmount()
  })

  it('PRIZE\'s box is tagged with the summary\'s value; the counter above the parts already says KNOWN MATERIALS while some are unknown', async () => {
    const m = await mount(createElement(ExamineSheet, { bp: blueprint('silhouette'), onClose: noop }))
    const heads = m.all().filter((h) => h.props.className === 'bp-ex__bh').map(textOf)
    expect(heads).toEqual(['PRIZEHints only'])
    expect(m.says('BLOCKS SHOWN')).toBe(false)
    expect(m.says('THE PRIZE')).toBe(false)
    expect(m.says('OUTLINE')).toBe(false)
    await m.unmount()
    const named = await mount(createElement(ExamineSheet, { bp: blueprint('hidden', { name: 'Lantern' }), onClose: noop }))
    expect(named.all().filter((h) => h.props.className === 'bp-ex__bh').map(textOf)).toEqual(['PRIZEPublic information'])
    await named.unmount()
  })

  it('the sheet opens with the ONOSENDAI wordmark and BLUEPRINT, and keeps no big compass in the summary', async () => {
    const m = await mount(createElement(ExamineSheet, { bp: blueprint('silhouette'), onClose: noop }))
    const kicker = m.all().find((h) => h.props.className === 'bp-ex__kicker')!
    expect(under(kicker, (h) => h.type === 'img').map((h) => [h.props.src, h.props.alt])).toEqual([['/logo.png', 'ONOSENDAI']])
    expect(textOf(kicker)).toBe('BLUEPRINT')
    expect(m.says('ONOSENDAI · BLUEPRINT')).toBe(false)
    const title = m.all().find((h) => h.type === 'section' && String(h.props.className).includes('bp-ex__panel--title'))!
    expect(under(title, (h) => h.type === 'canvas')).toHaveLength(0)
    expect(m.says('ISOMETRIC VIEW')).toBe(true)
    await m.unmount()
  })

  it('the known materials box shows only while something is unknown, with UNKNOWN and what an incorrect block costs', async () => {
    const m = await mount(createElement(ExamineSheet, { bp: blueprint('silhouette'), onClose: noop }))
    const meter = m.all().find((h) => h.props.className === 'bp-ex__meter')!
    expect(textOf(meter)).toContain('UNKNOWN 1')
    expect(textOf(meter)).toContain('ANY INCORRECT BLOCK BURNS ALL 2 ON COMPILE')
    expect(textOf(meter)).not.toContain('STILL HIDDEN')
    expect(textOf(meter)).not.toContain('A MISS')
    await m.unmount()
    const all = await mount(createElement(ExamineSheet, { bp: { ...blueprint('silhouette'), view: FULL }, onClose: noop }))
    expect(all.all().filter((h) => h.props.className === 'bp-ex__meter')).toHaveLength(0)
    await all.unmount()
  })

  it('an item blueprint wears an orange ITEM chip beside its name; others do not', async () => {
    const m = await mount(createElement(ExamineSheet, { bp: { ...blueprint('render'), mark: 'tool' }, onClose: noop }))
    const row = m.all().find((h) => h.props.className === 'bp-ex__titlerow')!
    expect(textOf(row)).toBe('Sky ShrineITEM')
    await m.unmount()
    const material = await mount(createElement(ExamineSheet, { bp: { ...blueprint('render'), mark: 'material' }, onClose: noop }))
    expect(textOf(material.all().find((h) => h.props.className === 'bp-ex__titlerow')!)).toBe('Sky ShrineMATERIAL')
    await material.unmount()
    const plain = await mount(createElement(ExamineSheet, { bp: blueprint('render'), onClose: noop }))
    expect(plain.all().filter((h) => h.props.className === 'bp-item-chip')).toHaveLength(0)
    await plain.unmount()
  })

  it('PRIZE takes one of three values', () => {
    expect(prizeShort('hidden', false)).toBe('A mystery')
    expect(prizeShort('description', false)).toBe('Hints only')
    expect(prizeShort('silhouette', false)).toBe('Hints only')
    expect(prizeShort('render', false)).toBe('Public information')
    // A shown name makes it public whatever else is kept back.
    expect(prizeShort('hidden', true)).toBe('Public information')
    expect(prizeShort('description', true)).toBe('Public information')
    expect(materialsWords(5, 0)).toBe('5 known / 0 unknown')
    expect(constructionWords('standard')).toBe('May be built anywhere')
    expect(constructionWords('location', 5)).toBe('Must be built in a specific h5 region')
    expect(constructionShort('standard')).toBe('Anywhere')
    expect(constructionShort('location', 5)).toBe('h5 region')
    expect(constructionShort('location')).toBe('region')
  })
})

describe('FINDER and MAKER', () => {
  const maker: ExamineMaker = { view: FULL, prizeName: null }

  it('only a maker gets the switch', async () => {
    const m = await mount(createElement(ExamineSheet, { bp: blueprint('hidden'), onClose: noop }))
    expect(m.buttons(/^FINDER:/)).toHaveLength(0)
    expect(m.buttons(/^MAKER:/)).toHaveLength(0)
    expect(sheetOf(m).props['data-as']).toBe('finder')
    await m.unmount()
  })

  it('opens on FINDER, what others see; MAKER shows every block and is marked as the maker\'s, in place', async () => {
    const m = await mount(createElement(ExamineSheet, { bp: blueprint('hidden'), maker, onClose: noop }))
    const finderBtn = (): Host => m.buttons(/^FINDER:/)[0]!
    const makerBtn = (): Host => m.buttons(/^MAKER:/)[0]!
    expect(textOf(finderBtn())).toBe('FINDER: what others see')
    expect(textOf(makerBtn())).toBe('MAKER: everything')
    expect(finderBtn().props['aria-checked']).toBe(true)
    expect(sheetOf(m)).toMatchObject({ props: { 'data-as': 'finder', 'data-shown': 1 } })
    expect(m.says('Still hidden')).toBe(true)
    expect(m.says("MAKER'S VIEW")).toBe(false)
    const panels = m.all().filter((h) => h.type === 'section').length
    const slots = (): number => m.all().filter((h) => /^bp-ex__part( |$)/.test(String(h.props.className ?? ''))).length
    const kept = slots()

    await m.press(/^MAKER:/)
    expect(makerBtn().props['aria-checked']).toBe(true)
    expect(sheetOf(m)).toMatchObject({ props: { 'data-as': 'maker', 'data-shown': 2 } })
    expect(textOf(m.all().find((h) => h.props.className === 'bp-ex__kicker')!)).toBe("MAKER'S VIEW")
    expect(m.says('EVERY BLOCK')).toBe(true)
    // Nothing comes or goes: the same panels, and the parts list keeps its slots.
    expect(m.all().filter((h) => h.type === 'section').length).toBe(panels)
    expect(slots()).toBe(kept)
    // The finder's meter stays what a finder sees.
    expect(m.says('FINDERS SEE 1 / 2')).toBe(true)

    await m.press(/^FINDER:/)
    expect(sheetOf(m)).toMatchObject({ props: { 'data-as': 'finder', 'data-shown': 1 } })
    await m.unmount()
  })
})

describe("the game's own blueprints say how to build them isolated (owner's lost Glowcore, 2026-11-28)", () => {
  const rows = (m: { all: () => Host[] }): string[] => {
    const dl = m.all().find((h) => h.props.className === 'bp-ex__settings')!
    return dl.children.map((c) => textOf(c))
  }

  it('CONSTRUCTION is the isolation line and how to place in open air, never "May be built anywhere"; a player\'s blueprint keeps its line', async () => {
    const m = await mount(createElement(ExamineSheet, { bp: { ...blueprint('description', { text: 'A tool.' }), game: true }, onClose: noop }))
    expect(rows(m)[1]).toBe('CONSTRUCTIONair-gapped. Build must not touch any other blocks. Use Air Placement (under PLACE button).')
    expect(m.says('May be built anywhere')).toBe(false)
    expect(m.says('Anywhere')).toBe(false)
    expect(m.says(GAME_CONSTRUCTION)).toBe(true)
    expect(m.says(GAME_CONSTRUCTION_SHORT)).toBe(false)
    await m.unmount()
    expect(GAME_CONSTRUCTION).toBe('Air gapped.')
    expect(GAME_CONSTRUCTION_SHEET).toBe('air-gapped. Build must not touch any other blocks. Use Air Placement (under PLACE button).')
    expect(constructionWords('standard', undefined, true)).toBe(GAME_CONSTRUCTION)
    expect(constructionShort('standard', undefined, true)).toBe('Air gapped.')
    expect(constructionWords('standard')).toBe('May be built anywhere')
  })

  it('the cards\' own lines say it too, and no blueprint copy uses the words for upright posture', () => {
    expect(GAME_NO_DEPLOY).toBe('Everyone gets this one. The Compiler can smash a 16x16x16 blueprint build with speed and style.')
    expect(QUARRY_NO_DEPLOY).toBe('Everyone gets this one. Quarry Charges loosen all blocks in a 7x7x7 area so you can easily collect them.')
    const forbidden = /stand-alone|standalone|stand alone|\bstands?\b|\bstanding\b|—|–/i
    for (const line of [GAME_NO_DEPLOY, QUARRY_NO_DEPLOY, GAME_CONSTRUCTION, GAME_CONSTRUCTION_SHEET, GAME_CONSTRUCTION_SHORT]) expect(line).not.toMatch(forbidden)
  })
})

describe('who drew it (owner, 2026-12-25: the game\'s own wear its logo, so no player can pass for the game)', () => {
  const drawnBy = (m: { all: () => Host[] }): Host => m.all().find((h) => h.type === 'div' && textOf(h).startsWith('DRAWN BY') && h.children.length <= 2)!
  const logos = (h: Host): Host[] => under(h, (n) => n.type === 'img' && n.props.className === 'bp-gamemark')
  it('the game\'s blueprint: the logo under DRAWN BY, and by the note', async () => {
    const m = await mount(createElement(ExamineSheet, { bp: { ...blueprint('render'), maker: 'ONOSENDAI', description: 'Build it alone.', game: true }, onClose: noop }))
    expect(textOf(drawnBy(m))).toBe('DRAWN BY')
    expect(logos(drawnBy(m)).map((n) => [n.props.src, n.props.alt])).toEqual([['/logo.png', 'ONOSENDAI']])
    expect(logos(m.all().find((h) => h.props.className === 'bp-ex__note')!)).toHaveLength(1)
    await m.unmount()
  })
  it('a player who calls themselves ONOSENDAI: the name in words, never the logo', async () => {
    const m = await mount(createElement(ExamineSheet, { bp: { ...blueprint('render'), maker: 'ONOSENDAI', description: 'Build it alone.' }, onClose: noop }))
    expect(textOf(drawnBy(m))).toBe('DRAWN BYONOSENDAI')
    expect(logos(drawnBy(m))).toHaveLength(0)
    expect(textOf(m.all().find((h) => h.props.className === 'bp-ex__note')!)).toContain('~ ONOSENDAI')
    expect(logos(m.all().find((h) => h.props.className === 'bp-ex__note')!)).toHaveLength(0)
    await m.unmount()
  })
})
