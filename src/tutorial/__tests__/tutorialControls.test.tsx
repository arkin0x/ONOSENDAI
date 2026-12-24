/**
 * tutorialControls.test.tsx - the tutorial only names what is really in the app (owner, 2026-12-22: "the tutorial has
 * controls/ui that isnt in the app anymore"):
 *
 * - every control in tutorial/controls.ts is found on the app's own components, mounted as they run: its place on the
 *   page, the word on it, and the key printed on it. Rename a button, move its key or drop it, and this goes red;
 * - every word in capitals the tutorial, its notes and /demo say is a control in that table or is drawn by the component
 *   named here;
 * - the names that went with the old pad stay gone.
 */

import { readFileSync } from 'node:fs'
import { ROOT_PARTS } from '../../newcomer/reveal'
import { createElement, type ReactElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  const m = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    get length() { return m.size },
    clear: () => m.clear(),
    getItem: (k: string) => m.get(k) ?? null,
    key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => { m.delete(k) },
    setItem: (k: string, v: string) => { m.set(k, String(v)) },
  }
  ;(globalThis as { WebSocket?: unknown }).WebSocket = class {
    static OPEN = 1
    readyState = 0
    send(): void {}
    close(): void {}
    addEventListener(): void {}
    removeEventListener(): void {}
  }
})
vi.mock('../../lib/workers', () => ({ postProof: vi.fn(), cancelProof: vi.fn(), setProofHandler: vi.fn() }))
vi.mock('../../lib/relay', async (orig) => ({ ...(await orig() as object), publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), relaySet: () => ['wss://relay.test'] }))
vi.mock('../../lib/chains', async (orig) => ({ ...(await orig<typeof import('../../lib/chains')>()), fetchChainEvents: vi.fn(async () => []), confirmChainEvents: vi.fn(async () => []), watchAuthor: vi.fn(() => () => {}) }))
vi.mock('../../hooks/useCover', async (orig) => ({ ...(await orig<typeof import('../../hooks/useCover')>()), useCover: () => () => {}, useGuard: () => () => {} }))
vi.mock('../../terrain/HeldCompiler', () => ({ HeldCompiler: () => null }))

import { mount, textOf, type Host, type Mounted } from '../../test/elementRoot'
import { keyWindow } from '../../test/keyWindow'
import { TouchControls } from '../../hud/TouchControls'
import { TerrainView } from '../../terrain/TerrainView'
import { TerrainDock } from '../../terrain/TerrainDock'
import { useCyberspace } from '../../store/useCyberspace'
import { useTerrain } from '../../store/useTerrain'
import { useNudge } from '../../store/nudge'
import { useShip } from '../../store/useShip'
import { SAILFIN } from '../../lib/ships/shipDef'
import { useFollowView } from '../../store/followView'
import { useWalk } from '../../store/useWalk'
import { useSurveyHold } from '../../terrain/surveyHold'
import { useNewcomer } from '../../newcomer/useNewcomer'
import { placeSpawn } from '../../store/fixtures/placeSpawn'
import { emptyInventory, withShip } from '../../lib/terrain/terrainDb'
import { TUTORIAL_SCRIPT } from '../script'
import { DEMO_SCRIPT } from '../../demo/script'
import * as controls from '../controls'
import { alreadyNote, outOfBlocks, pickABlock } from '../terrainRoute'
import { BUILD_STAGE_IDS, buildPointer } from '../buildRoute'

const { CONTROLS, CROSS, FINER_KEY, MINE_KEY, PAD_ARROWS, SEAT_SLOT } = controls
type Name = keyof typeof CONTROLS

const S = () => useCyberspace.getState()
let on: Mounted | null = null

beforeEach(async () => {
  const w = keyWindow()
  vi.stubGlobal('window', w.window)
  vi.stubGlobal('document', w.document)
  // The newcomer's screen, all of it reached: the buttons a player in the tutorial sees.
  useNewcomer.setState({ record: { stage: 'newcomer', seen: TUTORIAL_SCRIPT.steps.map((s) => s.id) } })
  await placeSpawn()
})
afterEach(async () => {
  await on?.unmount()
  on = null
  useFollowView.setState({ on: false, away: false })
  useNudge.setState({ open: false })
  useSurveyHold.setState({ since: null, key: null, offer: false })
  useTerrain.setState({ active: false, inventory: emptyInventory() })
  useWalk.setState({ gravity: false })
  useCyberspace.setState({ walking: false })
  S().clearFocus()
  useNewcomer.setState({ record: { seen: [] } })
  vi.unstubAllGlobals()
})

const show = async (el: ReactElement): Promise<void> => { on = await mount(el) }

/** VIEW as a player has it, the cursor `away` from the avatar or home. */
async function inView(away: boolean): Promise<void> {
  S().viewHere()
  if (away) { const c = S().cursor; useCyberspace.setState({ cursor: { ...c, x: c.x + 2n } }) }
  await show(createElement(TouchControls))
}
/** MAIN: its tools and hotbar, its bottom row, or the walk pad's thumb. */
async function inMain(el: ReactElement): Promise<void> {
  useCyberspace.setState({ walking: true })
  useTerrain.setState({ active: true, loading: false, sheet: false })
  await show(el)
}

const PUT: Record<Name, () => Promise<void>> = {
  hop: () => inView(true),
  nudge: () => inView(true),
  recall: () => inView(true),
  view: () => { useFollowView.setState({ on: true }); return inMain(createElement(TerrainDock)) },
  go: () => inMain(createElement(TerrainDock)),
  // On screen while a chunk is open to survey: a hold under way keeps it up here.
  survey: () => { useSurveyHold.setState({ since: performance.now(), key: null, mode: 'survey', offer: false }); return inMain(createElement(TerrainView)) },
  place: () => inMain(createElement(TerrainView)),
  gravity: () => inMain(createElement(TerrainView)),
  down: () => inMain(createElement(TouchControls)),
  jump: () => inMain(createElement(TouchControls)),
}

/** Every element on the page a selector of this file's kind finds: classes, and a descendant space. */
function find(selector: string): Host[] {
  const has = (h: Host, simple: string): boolean => simple.split('.').filter(Boolean).every((c) => String(h.props.className ?? '').split(' ').includes(c))
  const out: Host[] = []
  const walk = (h: Host | string, path: Host[]): void => {
    if (typeof h === 'string') return
    for (const one of selector.split(',').map((s) => s.trim().split(/\s+/))) {
      let i = one.length - 1
      if (!has(h, one[i]!)) continue
      i--
      for (let p = path.length - 1; p >= 0 && i >= 0; p--) if (has(path[p]!, one[i]!)) i--
      if (i < 0) { out.push(h); break }
    }
    for (const c of h.children) walk(c, [...path, h])
  }
  const all = on!.all()
  const inner = new Set(all.flatMap((h) => h.children.filter((c): c is Host => typeof c !== 'string')))
  for (const top of all) if (!inner.has(top)) walk(top, [])
  return out
}

describe('every control the tutorial names is on the app\'s own page', () => {
  for (const name of Object.keys(CONTROLS) as Name[]) {
    const c = CONTROLS[name]
    it(`${c.word} (${c.key})`, async () => {
      await PUT[name]()
      const [button] = find(c.at)
      expect(button, `nothing on the page at ${c.at}`).toBeDefined()
      expect(String(button!.props.className), 'on the page but hidden').not.toMatch(/nc-veiled|touchops__away/)
      const said = `${textOf(button!)} ${String(button!.props['aria-label'] ?? '')} ${String(button!.props.title ?? '')}`
      // Held, SURVEY reads Surveying: its word at rest is in its source.
      if (name === 'survey') expect(source('terrain/TerrainView.tsx')).toContain(`'${c.word}'`)
      else expect(textOf(button!)).toContain(c.word)
      // The key as it is printed on it, or as its tooltip gives it where the button is a finger's.
      const keys = `${said} ${String(button!.props['aria-keyshortcuts'] ?? '')}`
      expect(keys.toUpperCase(), `its key is not ${c.key}`).toMatch(new RegExp(`(^|[^A-Z])${c.key.toUpperCase()}([^A-Z]|$)`))
    })
  }

  it('NUDGE\'s six arrows and its finer key, and MAIN\'s cross', async () => {
    useNudge.setState({ open: true })
    useCyberspace.setState({ scaleExp: 3 })
    await inView(true)
    for (const arrow of PAD_ARROWS.split(', ')) expect(find(arrow), arrow).toHaveLength(1)
    expect(find(FINER_KEY)).toHaveLength(1)
    await on!.unmount()
    S().clearFocus()
    await inMain(createElement(TerrainView))
    expect(find(CROSS)).toHaveLength(1)
  })

  it('the slot of the ship you sit in, and the ring over that same slot, last in the bar', async () => {
    const was = useTerrain.getState().inventory
    useTerrain.setState({ inventory: { ...withShip({ ...emptyInventory(), hotbar: [0, 0, 5, 0, 0, 0, 0, 0, 0] }, SAILFIN), slot: 0 } })
    const i = useTerrain.getState().inventory.hotbar.indexOf(SAILFIN.itemId)
    useTerrain.setState((t) => ({ inventory: { ...t.inventory, slot: i } }))
    try {
      await inMain(createElement(TerrainView))
      expect([find(SEAT_SLOT).length, find('.terrain-seatring').length]).toEqual([0, 0])
      await on!.unmount()
      useShip.setState({ seated: SAILFIN })
      await inMain(createElement(TerrainView))
      expect(find(SEAT_SLOT).map((h) => h.props['data-hotbar-slot'])).toEqual([i])
      const [ring] = find('.terrain-seatring')
      expect(ring!.props.style).toEqual({ '--seat': i })
      expect(find('.terrain-hotbar')[0]!.children.at(-1)).toBe(ring)
    } finally {
      useShip.setState({ seated: null })
      useTerrain.setState({ inventory: was })
    }
  })

  it('Q mines, as the tutorial says', () => {
    const keys = readFileSync(new URL('../../hud/Hud.tsx', import.meta.url), 'utf8')
    expect(keys).toContain(`['Click / ${MINE_KEY}', 'mine']`)
  })
})

/** Words in capitals that are no control of the pad's, and the component that draws each (the panel titles in the case they are written, in capitals by the stylesheet). */
const DRAWN: Record<string, string> = {
  BAG: 'terrain/TerrainView.tsx',
  BOARD: 'hud/HyperspacePanel.tsx',
  COPY: 'hud/AgentsPanel.tsx',
  EQUIP: 'terrain/SlotStrip.tsx',
  EXPLAIN: 'hud/Explanation.tsx',
  HIDE: 'hud/DeployBar.tsx',
  'ITEM FEED': 'hud/ChestCompose.tsx',
  ITEMS: 'hud/Hud.tsx',
  'KEY ITEMS': 'hud/InventoryPanel.tsx',
  LEAVE: 'hud/DeployBar.tsx',
  LIVE: 'hud/LiveSwitch.tsx',
  LOCAL: 'hud/LiveSwitch.tsx',
  OPEN: 'hud/ItemRows.tsx',
  NEXT: 'hud/TutorialCoach.tsx',
  'OTHER LOOT': 'hud/InventoryPanel.tsx',
  'PLACE HERE': 'terrain/Hotbar.tsx',
  RIDE: 'hud/HyperspacePanel.tsx',
  SKIP: 'hud/TutorialCoach.tsx',
  SPAWN: 'hud/DemoCoach.tsx',
  SPECTATE: 'hud/TargetsPanel.tsx',
  'TAKE ALL': 'hud/ItemRows.tsx',
  TARGETS: 'hud/TargetsPanel.tsx',
  TUTORIAL: 'hud/Hud.tsx',
}
/** Names, and words said loud, that are no button. HOP is the move itself. */
const NOT_BUTTONS = new Set(['AI', 'HOP', 'HOPS', 'HOSAKA', 'ID', 'JSON', 'KB', 'ONOSENDAI', 'PNG', 'SHA', 'TARGET', 'TAKE', 'CSPRNG', 'LCA', 'XOR', 'PORT', 'NFC', 'GPS', 'URL', 'QR'])

/** The words of a source file as the page shows them: no comments. */
const source = (path: string): string => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1')

const tutorialSays = (): string[] => [
  ...TUTORIAL_SCRIPT.steps.flatMap((s) => [s.caption, s.captionFinger, s.captionDone, s.hint, s.hintFinger, s.explain]),
  controls.KEEP_HOLDING, controls.HOP_FROM_BEHIND,
  ...[true, false].flatMap((touch) => [controls.hopFromMainNote(touch), controls.viewNextNote(touch), controls.ownEyesNote(touch), controls.backToChestNote(touch)]), controls.FREE_MOUSE, controls.FREE_MOUSE_NEXT,
  ...[true, false].flatMap((touch) => [alreadyNote('you', touch), alreadyNote('someone', touch), outOfBlocks(touch), pickABlock(touch), ...BUILD_STAGE_IDS.map((st) => buildPointer(st, 'Thing', 1, touch).note)]),
].filter((t): t is string => !!t)
const demoSays = (): string[] => DEMO_SCRIPT.steps.flatMap((s) => { const w = s as { caption?: string; hint?: string; explain?: string }; return [w.caption, w.hint, w.explain] }).filter((t): t is string => !!t)

describe('every word in capitals the tutorial and /demo say is something in the app', () => {
  const pad = new Set<string>(Object.values(CONTROLS).map((c) => c.word))
  // The tutorial's own buttons, drawn from its script.
  const own = new Set(TUTORIAL_SCRIPT.steps.flatMap((s) => [s.action?.label, s.go, ...(s.choices ?? []).map((c) => c.label)]).filter((w): w is string => !!w))
  const words = (line: string): string[] => line.match(/\b[A-Z][A-Z]+(?: [A-Z][A-Z]+)*\b/g) ?? []

  it.each([['the tutorial', tutorialSays], ['/demo', demoSays]] as const)('%s', (_n, says) => {
    for (const line of says()) for (const word of words(line)) {
      if (pad.has(word) || own.has(word) || NOT_BUTTONS.has(word)) continue
      const file = DRAWN[word]
      expect(file, `"${word}" is no control the tutorial knows (tutorial/controls.ts, or DRAWN here), in: ${line}`).toBeDefined()
      expect(source(file!), `${word} is not drawn by ${file} any more, in: ${line}`).toMatch(new RegExp(`(^|[^A-Za-z])${word}([^A-Za-z]|$)`, word === 'TARGETS' || word === 'ITEMS' || word === 'TUTORIAL' ? 'i' : ''))
    }
  })

  it('names nothing of the old pad', () => {
    const gone = /\bCOMMIT\b|\bCONTROLS\b|BLOCK TOOLS|\bBUILD\b(?! SOMETHING)|\bTERRAIN\b|\bWALK\b|LOOK AROUND|BACK TO ME|FIND HIDDEN|\bMOVE\b|\bBUILD mode/
    for (const line of [...tutorialSays(), ...demoSays()]) expect(line).not.toMatch(gone)
    for (const s of TUTORIAL_SCRIPT.steps) expect(s.scene?.highlight ?? '', s.id).not.toMatch(/is-hop|touchops__walk|is-build/)
  })

  it('a finger is never told a key or a click, and a mouse never a thumb button MAIN does not draw for it', () => {
    for (const s of TUTORIAL_SCRIPT.steps) {
      const touch = `${s.captionFinger ?? s.caption} ${s.hintFinger ?? s.hint ?? ''}`
      expect(touch, s.id).not.toMatch(/\((?:or )?(?:[A-Z]|Space)\)|\b[Cc]lick\b|\bEsc\b/)
      const mouse = `${s.caption} ${s.hint ?? ''}`
      expect(mouse, s.id).not.toMatch(/\bSURVEY\b|\bDOWN\b|with PLACE|\bJUMP\b/)
    }
  })
})

it('the staged parts are hidden on the root the player sees: App marks its own, and styles.css has a rule for each', () => {
  const app = source('App.tsx')
  expect(app).toMatch(/className=\{`app\$\{[^\n]*data-veil=\{veiledParts\}>/)
  const css = readFileSync(new URL('../../styles.css', import.meta.url), 'utf8')
  for (const part of ROOT_PARTS) expect(css, part).toContain(`.app[data-veil~="${part}"]`)
})
