/**
 * director.test.ts - running the tutorial stages the guide's things and
 * sends none of them anywhere (first-arrival tutorial design, 2026-11-10,
 * D1; §8 "No guide-key event ever reaches a relay. Verify with a network log
 * in a test").
 *
 * The relay module is replaced so every publish and every query is logged:
 * the real store, the real director and the real stager run.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  const m = new Map<string, string>()
  ;(globalThis as { localStorage?: Storage }).localStorage = {
    get length() { return m.size },
    clear: () => m.clear(),
    getItem: (k: string) => m.get(k) ?? null,
    key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => { m.delete(k) },
    setItem: (k: string, v: string) => { m.set(k, String(v)) },
  }
})

const log = vi.hoisted(() => ({ published: [] as Array<{ pubkey: string; kind: number }>, queried: [] as unknown[] }))
vi.mock('../../lib/relay', async (orig) => {
  const real = await orig<typeof import('../../lib/relay')>()
  return {
    ...real,
    publish: vi.fn(async (e: { pubkey: string; kind: number }) => { log.published.push(e); return { ok: true, accepted: [] } }),
    publishMany: vi.fn(async (_r: unknown, e: { pubkey: string; kind: number }) => { log.published.push(e); return { ok: true, accepted: [] } }),
    query: vi.fn(async (f: unknown) => { log.queried.push(f); return [] }),
    // Seeds read NTH's anchors relay by relay (seedSources anchorRead): no relay here either.
    queryEach: vi.fn(async (f: unknown) => { log.queried.push(f); return [] }),
  }
})

const menu = vi.hoisted(() => ({ calls: [] as boolean[] }))
vi.mock('../../hooks/useMenuOpen', async (orig) => {
  const real = await orig<typeof import('../../hooks/useMenuOpen')>()
  return { ...real, setMenuOpen: vi.fn((open: boolean) => { menu.calls.push(open) }) }
})

import { useCyberspace } from '../../store/useCyberspace'
import { runTutorialEffect, useTutorial, watchFirstArrival } from '../../store/useTutorial'
import { spawnPlace } from '../../store/useDemo'
import { noteLanding, setTutorialSwitch } from '../gate'
import { PANEL_LAYOUT_KEY, defaultOrder, usePanelLayout, type PanelId } from '../../store/usePanelLayout'
import { useShards } from '../../store/useShards'
import { useOpenedChests, openedKey } from '../../store/useOpenedChests'
import { useInventory } from '../../store/useInventory'
import { boxFrameDistance, boxReach, courseFrame, cursorOnTarget, useTutorialStage } from '../director'
import { FOV, FOV_VERTICAL_MAX } from '../../scene/camera'
import { noteLensFov, noteSceneSize, sceneFov } from '../../store/portraitFov'
import { guideBagsFor, setGuideBags } from '../guideBags'
import { GUIDE_KEY } from '../guide'
import { TUTORIAL_SCRIPT } from '../script'
import { CONTROLS, FINER_KEY, PAD_ARROWS } from '../controls'
import { useNudge } from '../../store/nudge'
import { useTerrain } from '../../store/useTerrain'
import { PLOT_STAND, START_STAND, TARGET, courseToWorld, targetAt } from '../course'
import { arrivalCell, chestCell, digChunk, holdsTutorial, inDigChunk, inRegion, regionBase, toWorld } from '../layout'
import { TUTORIAL_DNA_EVENT } from '../dna'
import { useWalk } from '../../store/useWalk'
import { clearTutorialZoom, noteZoomFrom, setTutorialFrame, setTutorialRestore, setTutorialZoom, takeTutorialRestore, useTutorialCam } from '../../store/useTutorialCam'

const pubkey = (): string => useCyberspace.getState().identity.pubkey
/** The window's width over its height, as the director reads it; 1 with no window. */
const aspectNow = (): number => (typeof window === 'undefined' || !(window.innerHeight > 0) ? 1 : window.innerWidth / window.innerHeight)
/** Until the stage is in (staging computes two region keys and signs a few events). */
async function staged(): Promise<void> {
  for (let i = 0; i < 200 && !useTutorialStage.getState().stage; i++) await new Promise((r) => setTimeout(r, 10))
  expect(useTutorialStage.getState().stage).not.toBe(null)
}

beforeEach(() => {
  log.published.length = 0
  log.queried.length = 0
  useTutorial.setState({ script: TUTORIAL_SCRIPT })
})
afterEach(() => { useTutorial.getState().pause() })

/** The moon blossom's DNA in ITEMS, as TAKE files it out of the welcome chest (item 8). */
function holdDna(): void {
  useInventory.setState({ items: { ...useInventory.getState().items, [TUTORIAL_DNA_EVENT.id]: { id: TUTORIAL_DNA_EVENT.id, type: 'dna', event: TUTORIAL_DNA_EVENT } as never } })
}

describe('the director', () => {
  it('stages under a guide key of its own on start, hands the bags to discovery, and takes them back on stop', async () => {
    useTutorial.getState().start({ restart: true })
    await staged()
    const stage = useTutorialStage.getState().stage!
    expect(stage.player).toBe(pubkey())
    expect(stage.guide).not.toBe(pubkey())
    expect(localStorage.getItem(GUIDE_KEY)).toMatch(/^[0-9a-f]{64}$/)
    const lookups = stage.bags.map((b) => b.tags.find((t) => t[0] === 'd')![1])
    expect(guideBagsFor(lookups)).toHaveLength(3)
    useTutorial.getState().pause()
    expect(guideBagsFor(lookups)).toEqual([])
    expect(useTutorialStage.getState().stage).toBe(null)
  })

  it('takes what the guide sealed off the screen when the tutorial goes away', async () => {
    useTutorial.getState().start({ restart: true })
    await staged()
    const stage = useTutorialStage.getState().stage!
    const theirs = { eventId: stage.ids.chest, author: stage.guide } as never
    const other = { eventId: 'x'.repeat(64), author: 'y'.repeat(64) } as never
    useShards.setState({ discovered: { [stage.ids.chest]: theirs, ['x'.repeat(64)]: other } })
    useTutorial.getState().pause()
    expect(Object.keys(useShards.getState().discovered)).toEqual(['x'.repeat(64)])
  })

  it('keeps what the guide sealed on screen when the tutorial finishes, local only (feedback item 9)', async () => {
    useTutorial.getState().start({ restart: true })
    await staged()
    const stage = useTutorialStage.getState().stage!
    const theirs = { eventId: stage.ids.chest, author: stage.guide } as never
    useShards.setState({ discovered: { [stage.ids.chest]: theirs } })
    const lookups = stage.bags.map((b) => b.tags.find((t) => t[0] === 'd')![1])
    // FINISH keeps the finds and the bags; nothing was ever published.
    useTutorial.getState().end('finished')
    expect(Object.keys(useShards.getState().discovered)).toContain(stage.ids.chest)
    expect(guideBagsFor(lookups)).toHaveLength(3)
    expect(log.published).toEqual([])
    // A RESTART then drops the old run's kept find before staging a new chest, so none is orphaned.
    useTutorial.getState().start({ restart: true })
    await staged()
    expect(Object.keys(useShards.getState().discovered)).not.toContain(stage.ids.chest)
    useTutorial.getState().end('skipped')
    useShards.setState({ discovered: {} })
  })

  it('lines the first move up level with the chest, two gibsons in front of it, one empty gibson between (feedback 2026-11-12, item 1)', async () => {
    useTutorial.getState().start({ restart: true })
    await staged()
    const layout = useTutorialStage.getState().layout!
    useTutorial.getState().start({ at: 'box' })
    await staged()
    const cursor = useCyberspace.getState().cursor
    const a = arrivalCell(layout)
    expect(cursor).toEqual(toWorld(layout.frame, a.f, a.r, a.u))
    // Same height as the chest, and two apart along exactly one axis.
    const c = chestCell(layout)
    const chest = toWorld(layout.frame, c.f, c.r, c.u)
    expect(cursor.y).toBe(chest.y)
    const off = [cursor.x - chest.x, cursor.y - chest.y, cursor.z - chest.z].map((d) => (d < 0n ? -d : d))
    expect(off.filter((d) => d !== 0n)).toEqual([2n])
  })

  it('never lets a staging a RESTART overtook overwrite the kept stage', async () => {
    useTutorial.getState().start({ restart: true })
    useTutorial.getState().start({ restart: true })
    await staged()
    for (let i = 0; i < 50; i++) await new Promise((r) => setTimeout(r, 10))
    const shown = useTutorialStage.getState().stage!
    const kept = JSON.parse(localStorage.getItem(`onosendai:tutorial:stage:${pubkey()}`)!) as { ids: { chest: string } }
    expect(kept.ids.chest).toBe(shown.ids.chest)
  })

  it('reuses the kept stage on a resume, and stages a new chest on RESTART', async () => {
    useTutorial.getState().start({ restart: true })
    await staged()
    const first = useTutorialStage.getState().stage!
    useTutorial.getState().pause()
    useTutorial.getState().start({ at: 'box' })
    await staged()
    expect(useTutorialStage.getState().stage!.ids).toEqual(first.ids)
    useTutorial.getState().start({ restart: true })
    await staged()
    expect(useTutorialStage.getState().stage!.ids.chest).not.toBe(first.ids.chest)
  })

  it('never publishes anything, and never asks a relay about the guide', async () => {
    useTutorial.getState().start({ restart: true })
    await staged()
    const guide = useTutorialStage.getState().stage!.guide
    expect(log.published.filter((e) => e.pubkey === guide)).toEqual([])
    expect(log.published).toEqual([])
    expect(JSON.stringify(log.queried)).not.toContain(guide)
  })

  it('counts the chest found, opened by hand and taken from, and nothing before', async () => {
    useTutorial.getState().start({ restart: true })
    await staged()
    const stage = useTutorialStage.getState().stage!
    const at = (id: string): number => useTutorial.getState().script.steps.findIndex((s) => s.id === id)
    // The box step: done only once the scan has found the chest.
    expect(useTutorial.getState().index).toBe(0)
    useTutorial.getState().next()
    expect(useTutorial.getState().index).toBe(at('box'))
    expect(useTutorial.getState().done).toBe(false)
    useShards.setState({ discovered: { ...useShards.getState().discovered, [stage.ids.chest]: {} as never } })
    expect(useTutorial.getState().done).toBe(true)
    useTutorial.getState().next()
    expect(useTutorial.getState().index).toBe(at('open'))
    expect(useTutorial.getState().done).toBe(false)
    useOpenedChests.setState({ opened: { [openedKey(pubkey(), stage.ids.chest)]: [] } })
    expect(useTutorial.getState().done).toBe(true)
    useTutorial.getState().next()
    expect(useTutorial.getState().index).toBe(at('take'))
    expect(useTutorial.getState().done).toBe(false)
    // Something else taken is not enough: the step waits for the moon blossom's DNA (feedback 2026-11-12, item 8).
    useInventory.setState({ items: { [stage.ids.chestContents[1]]: { id: stage.ids.chestContents[1] } as never } })
    expect(useTutorial.getState().done).toBe(false)
    expect(stage.ids.chestContents).toContain(TUTORIAL_DNA_EVENT.id)
    holdDna()
    expect(useTutorial.getState().done).toBe(true)
    useInventory.setState({ items: {} })
  })

  it("a chest's card goes once everything in it is taken, not before; one opened again empty, or any other card, stays (2026-12-30)", async () => {
    useTutorial.getState().start({ restart: true })
    await staged()
    const { ids } = useTutorialStage.getState().stage!
    const card = (): string | null => useShards.getState().selectedSecret
    const entry = (id: string) => ({ id, body: { type: 'note' } }) as never
    const hold = (...held: string[]): void => useInventory.setState({ items: Object.fromEntries(held.map((id) => [id, { id, type: 'note' } as never])) })
    for (const chest of [ids.chest, ids.finishChest]) {
      hold()
      useOpenedChests.setState({ opened: { [openedKey(pubkey(), chest)]: [entry('one'), entry('two')] } })
      useShards.getState().selectSecret(chest)
      hold('one')
      expect(card()).toBe(chest)
      hold('one', 'two')
      expect(card()).toBeNull()
      // Looked at again, empty, while something else comes in.
      useShards.getState().selectSecret(chest)
      hold('one', 'two', 'three')
      expect(card()).toBe(chest)
    }
    hold()
    useShards.getState().selectSecret('another')
    hold('one', 'two')
    expect(card()).toBe('another')
    // Out of the tutorial the card is left alone.
    hold()
    useShards.getState().selectSecret(ids.chest)
    useTutorial.getState().pause()
    hold('one', 'two')
    expect(card()).toBe(ids.chest)
    useShards.getState().selectSecret(null)
    hold()
  })

  it('counts the course: the target reached, WALK and GRAVITY on, the finish chest found and taken from', async () => {
    useTutorial.getState().start({ restart: true })
    await staged()
    const { stage, layout } = useTutorialStage.getState()
    const go = (id: string): void => useTutorial.getState().start({ at: id })
    go('to-course')
    await staged()
    expect(useTutorial.getState().done).toBe(false)
    const want = targetAt(layout!.frame)
    // Standing somewhere else on the chain: not yet; on the start square below the target: not yet; on the target: done.
    const head = (at: { x: bigint; y: bigint; z: bigint }): void => useCyberspace.setState({ events: [{ id: 'e', tags: [] } as never], position: at, headPlane: layout!.plane })
    head({ ...want, z: want.z + 40n })
    expect(useTutorial.getState().done).toBe(false)
    head(courseToWorld(layout!.frame, START_STAND))
    expect(useTutorial.getState().done).toBe(false)
    head(want)
    expect(useTutorial.getState().done).toBe(true)
    // MAIN, as the pad reads it (its block tools on, walking): GRAVITY and RUN need it.
    const main = (is: boolean): void => { useTerrain.setState({ active: is }); useCyberspace.setState({ walking: is, focus: null }) }
    useWalk.setState({ gravity: false })
    main(true)
    go('gravity')
    await staged()
    expect(useTutorial.getState().done).toBe(false)
    useWalk.setState({ gravity: true })
    expect(useTutorial.getState().done).toBe(true)
    main(false)
    go('run')
    await staged()
    // RUN needs MAIN: resumed without it, the tutorial goes back to the WALK step.
    expect(useTutorial.getState().script.steps[useTutorial.getState().index].id).toBe('walk')
    main(true)
    go('run')
    await staged()
    expect(useTutorial.getState().script.steps[useTutorial.getState().index].id).toBe('run')
    // Found but not standing on the deck (a bounce flew through its region): not yet.
    useShards.setState({ discovered: { ...useShards.getState().discovered, [stage!.ids.finishChest]: {} as never } })
    expect(useTutorial.getState().done).toBe(false)
    head(courseToWorld(layout!.frame, [0, 10, 31]))
    expect(useTutorial.getState().done).toBe(true)
    main(false)
    go('finish')
    await staged()
    expect(useTutorial.getState().done).toBe(false)
    useInventory.setState({ items: { [stage!.ids.finishContents[2]]: { id: stage!.ids.finishContents[2] } as never } })
    expect(useTutorial.getState().done).toBe(true)
    useCyberspace.setState({ events: [], position: useCyberspace.getState().position })
    useWalk.setState({ gravity: false })
  })

  it('the course step never aims the cursor: the player moves it onto the target, NUDGE and its arrows glow until it is there, then HOP HERE (owner, 2026-11-13)', async () => {
    useTutorial.getState().start({ restart: true })
    await staged()
    const layout = useTutorialStage.getState().layout!
    // A head of their own, inside the cover, at a coarser zoom than 2^0.
    const at = toWorld(layout.frame, PLOT_STAND.f, PLOT_STAND.r, PLOT_STAND.u)
    useCyberspace.setState({ events: [{ id: 'e', tags: [] } as never], position: at, cursor: { ...at, x: at.x + 3n }, headPlane: layout.plane, plane: layout.plane, walking: false })
    useCyberspace.getState().adjustScale(2 - useCyberspace.getState().scaleExp)
    useTutorial.getState().start({ at: 'to-course' })
    await staged()
    const t = (): ReturnType<typeof useTutorial.getState> => useTutorial.getState()
    expect(t().script.steps[t().index].id).toBe('to-course')
    // Not aimed: the cursor is home on the player (the scene's 'self'), not on the target or the start square; at 2^0.
    const target = targetAt(layout.frame)
    expect(useCyberspace.getState().cursor).toEqual(at)
    expect(useCyberspace.getState().cursor).not.toEqual(courseToWorld(layout.frame, START_STAND))
    expect(useCyberspace.getState().scaleExp).toBe(0)
    expect(cursorOnTarget()).toBe(false)
    // The camera frames the player and the target together, so the target is on screen whichever way the layout faces:
    // the hop from them to it, reached a little past each end along its line.
    const shot = useTutorialCam.getState().frame!
    expect(shot).toEqual(courseFrame(at, target))
    const along = (p: { x: bigint; y: bigint; z: bigint }): number => Number(p.x - at.x) * Number(target.x - at.x) + Number(p.y - at.y) * Number(target.y - at.y) + Number(p.z - at.z) * Number(target.z - at.z)
    expect(along(shot.from)).toBeLessThan(0)
    expect(along(shot.to)).toBeGreaterThan(along(target))
    // NUDGE glows while its arrows are shut, then the arrows; never HOP HERE yet.
    expect(t().script.steps[t().index].scene?.highlight).toBe(CONTROLS.nudge.at)
    useNudge.setState({ open: false })
    expect(t().stepHighlight).toBe(CONTROLS.nudge.at)
    useNudge.setState({ open: true })
    expect(t().stepHighlight).toBe(PAD_ARROWS)
    // Near the target's cube is not in it: two under (the start square's top), two beside (owner, 2026-11-23: the target is a 3-gibson cube).
    for (const near of [{ ...target, y: target.y - 2n }, { ...target, x: target.x + 2n }, courseToWorld(layout.frame, START_STAND)]) {
      useCyberspace.setState({ cursor: near })
      expect(cursorOnTarget()).toBe(false)
      expect(t().stepHighlight).toBe(PAD_ARROWS)
    }
    // On it: HOP HERE glows. The step is not done by the cursor alone; it waits for the HOP to land.
    useCyberspace.setState({ cursor: { ...target } })
    expect(cursorOnTarget()).toBe(true)
    expect(t().stepHighlight).toBe(CONTROLS.hop.at)
    expect(t().done).toBe(false)
    // At a coarser scale the arrows move 2 or more a press: the finer-scale key glows, the way back to 2^0.
    useCyberspace.getState().adjustScale(1)
    expect(cursorOnTarget()).toBe(false)
    expect(t().stepHighlight).toBe(FINER_KEY)
    useCyberspace.getState().adjustScale(-1)
    useCyberspace.setState({ cursor: { ...target } })
    expect(t().stepHighlight).toBe(CONTROLS.hop.at)
    // Off it again: back to the arrows.
    useCyberspace.setState({ cursor: { ...target, z: target.z + 2n } })
    expect(t().stepHighlight).toBe(PAD_ARROWS)
    useCyberspace.setState({ cursor: { ...target } })
    // Landed on it: done, the frame lets go and the camera eases in close; the next step points where its own scene says.
    useCyberspace.setState({ position: { ...target } })
    expect(t().done).toBe(true)
    expect(useTutorialCam.getState().frame).toBe(null)
    expect(useTutorialCam.getState().zoom).not.toBe(null)
    t().next()
    expect(t().script.steps[t().index].id).toBe('walk')
    expect(t().stepHighlight).toBe(null)
    expect(TARGET[1]).toBe(START_STAND[1] + 2)
    useCyberspace.setState({ events: [] })
  })

  it('the course step\'s frame lets go when the step goes, and is not asked again once the player took the camera', async () => {
    useTutorial.getState().start({ restart: true })
    await staged()
    const layout = useTutorialStage.getState().layout!
    const at = toWorld(layout.frame, PLOT_STAND.f, PLOT_STAND.r, PLOT_STAND.u)
    useCyberspace.setState({ events: [{ id: 'e', tags: [] } as never], position: at, cursor: { ...at }, headPlane: layout.plane, plane: layout.plane, walking: false })
    useTutorial.getState().start({ at: 'to-course' })
    await staged()
    expect(useTutorialCam.getState().frame).not.toBe(null)
    // The player grabs the camera (the rig stands the shot down): moving the cursor never brings it back.
    useTutorialCam.setState({ frame: null })
    useCyberspace.setState({ cursor: { ...at, x: at.x + 1n } })
    expect(useTutorialCam.getState().frame).toBe(null)
    // Framed again on a fresh entry; a hop that missed the target lands elsewhere and is framed again from there.
    useTutorial.getState().start({ at: 'to-course' })
    await staged()
    const first = useTutorialCam.getState().frame!
    const missed = { ...at, x: at.x + 2n }
    useCyberspace.setState({ position: missed, cursor: { ...missed } })
    const again = useTutorialCam.getState().frame!
    expect(again).not.toBe(first)
    expect(again).toEqual(courseFrame(missed, targetAt(layout.frame)))
    // Off 2^0 the shot lets go and is not asked again this step: the rig follows the cursor.
    useCyberspace.getState().adjustScale(1)
    expect(useTutorialCam.getState().frame).toBe(null)
    useCyberspace.getState().adjustScale(-1)
    useCyberspace.setState({ position: at, cursor: { ...at } })
    expect(useTutorialCam.getState().frame).toBe(null)
    // Framed again on a fresh entry, and let go when the step goes.
    useTutorial.getState().start({ at: 'to-course' })
    await staged()
    expect(useTutorialCam.getState().frame).not.toBe(null)
    useTutorial.getState().next()
    expect(useTutorialCam.getState().frame).toBe(null)
    useCyberspace.setState({ events: [] })
  })

  it('counts the workshop once it was opened and closed again, and OPEN WORKSHOP opens it only when tapped', async () => {
    const { useWorkshop } = await import('../../store/useWorkshop')
    const { runTutorialEffect } = await import('../../store/useTutorial')
    useWorkshop.setState({ open: false })
    useTutorial.getState().start({ restart: true })
    useTutorial.getState().start({ at: 'workshop' })
    expect(useTutorial.getState().done).toBe(false)
    expect(useWorkshop.getState().open).toBe(false)
    runTutorialEffect('open-workshop')
    expect(useWorkshop.getState().open).toBe(true)
    expect(useTutorial.getState().done).toBe(false)
    useWorkshop.getState().closeWorkshop()
    expect(useTutorial.getState().done).toBe(true)
  })

  it('copies the shards found into the workshop on the tutorial\'s workshop step, once, filed under Tutorial, and opens it on a course piece with its MENU up (feedback 2026-11-12, item 10)', async () => {
    const { useWorkshop } = await import('../../store/useWorkshop')
    const { useShardFolders } = await import('../../store/useShardFolders')
    const { copyTutorialShards, TUTORIAL_SHARD_ID, TUTORIAL_FOLDER } = await import('../director')
    const { fromPayload } = await import('sno-core/shards')
    const trampoline = fromPayload((await import('../pieces/trampoline-4.json')).default, 't')!
    const platform = fromPayload((await import('../pieces/plat-square-6.json')).default, 'p')!
    const trophy = fromPayload((await import('../pieces/trophy.json')).default, 'w')!
    useWorkshop.setState({ open: false, shards: [], currentId: null, openPanel: null })
    useTutorial.getState().start({ restart: true })
    await staged()
    useTutorial.getState().start({ at: 'workshop' })
    await staged()
    const stage = useTutorialStage.getState().stage!
    const mine = (): string[] => useWorkshop.getState().shards.map((m) => m.id).filter((id) => id.startsWith(TUTORIAL_SHARD_ID)).sort()
    expect(mine()).toEqual([])
    // Found: two course pieces in the world (one twice), a shard someone else hid, and the trophy taken from the welcome chest.
    useShards.setState({ discovered: {
      a: { author: stage.guide, type: 'shard', shard: trampoline } as never,
      b: { author: stage.guide, type: 'shard', shard: platform } as never,
      c: { author: stage.guide, type: 'shard', shard: platform } as never,
      d: { author: 'f'.repeat(64), type: 'shard', shard: { ...platform, name: 'Not ours' } } as never,
    } })
    useInventory.setState({ items: { w: { id: 'w', type: 'shard', shard: trophy, from: { chestId: stage.ids.chest, chestName: 'x' } } as never } })
    // Nothing is copied until the workshop step asks: OPEN WORKSHOP copies them, and opens on the trampoline with the MENU asked for.
    expect(mine()).toEqual([])
    runTutorialEffect('open-workshop')
    expect(mine()).toEqual([`${TUTORIAL_SHARD_ID}platform-6`, `${TUTORIAL_SHARD_ID}trampoline`, `${TUTORIAL_SHARD_ID}trophy`])
    expect(useWorkshop.getState().open).toBe(true)
    expect(useWorkshop.getState().currentId).toBe(`${TUTORIAL_SHARD_ID}trampoline`)
    expect(useWorkshop.getState().openPanel).toBe('menu')
    // Once: running it again adds nothing.
    expect(copyTutorialShards()).toBe(`${TUTORIAL_SHARD_ID}trampoline`)
    expect(mine()).toHaveLength(3)
    // Filed in the Tutorial folder.
    const tree = useShardFolders.getState().tree
    const folder = Object.entries(tree.folders).find(([, f]) => f.name === TUTORIAL_FOLDER)?.[0]
    expect(folder).toBeDefined()
    for (const id of mine()) expect(tree.assign[id]).toBe(folder)
    // Only the first opening is set up: back from a DEPLOY's CANCEL, or a REMIX, keeps the shard it names.
    useWorkshop.setState({ open: false, openPanel: null })
    useWorkshop.getState().openWorkshop(`${TUTORIAL_SHARD_ID}trophy`)
    expect(useWorkshop.getState().currentId).toBe(`${TUTORIAL_SHARD_ID}trophy`)
    expect(useWorkshop.getState().openPanel).toBe(null)
    useWorkshop.setState({ open: false, openPanel: null })
    // A fresh workshop step: its first opening by another way (the menu's button) is set up the same.
    useTutorial.getState().start({ at: 'workshop' })
    await staged()
    useWorkshop.setState({ open: false, openPanel: null, currentId: `${TUTORIAL_SHARD_ID}trophy` })
    useWorkshop.getState().openWorkshop()
    expect(useWorkshop.getState().currentId).toBe(`${TUTORIAL_SHARD_ID}trampoline`)
    expect(useWorkshop.getState().openPanel).toBe('menu')
    useWorkshop.setState({ open: false, openPanel: null })
    useShards.setState({ discovered: {} })
    useInventory.setState({ items: {} })
  })

  it('NEXT on the ITEMS step closes the menu it opened; BACK does not (feedback 2026-11-12, item 15)', async () => {
    useTutorial.getState().start({ restart: true })
    menu.calls.length = 0
    useTutorial.getState().start({ at: 'inventory' })
    expect(menu.calls).toEqual([true])
    useTutorial.getState().back()
    expect(useTutorial.getState().script.steps[useTutorial.getState().index].id).toBe('city-first')
    expect(menu.calls).toEqual([true])
    useTutorial.getState().goTo('inventory')
    expect(menu.calls).toEqual([true, true])
    useTutorial.getState().next()
    expect(menu.calls).toEqual([true, true, false])
    expect(useTutorial.getState().script.steps[useTutorial.getState().index].id).toBe('to-chunk')
  })

  it('lines the hop out to the dig chunk up and counts it reached; the way back lines up the plot by the course and counts that (owner, 2026-12-01)', async () => {
    useTutorial.getState().start({ restart: true })
    await staged()
    const { layout } = useTutorialStage.getState()
    const dig = digChunk(layout!)!
    expect(dig).not.toBe(null)
    // Never where the course is, and inside the tutorial's covering region.
    expect(holdsTutorial(layout!.frame, dig.base)).toBe(false)
    expect(inRegion(dig.stand, layout!.cover.base, layout!.cover.height)).toBe(true)
    useTutorial.getState().start({ at: 'to-chunk' })
    await staged()
    // In the dig chunk, wherever in it the ground is best to land (tutorial/digPocket.ts).
    const landing = useCyberspace.getState().cursor
    expect(inDigChunk(dig, landing)).toBe(true)
    expect(useTutorial.getState().done).toBe(false)
    useCyberspace.setState({ events: [{ id: 'e', tags: [] } as never], position: { ...landing }, headPlane: layout!.plane })
    expect(useTutorial.getState().done).toBe(true)
    // Back: the plot by the course, one COMMIT away.
    useTutorial.getState().start({ at: 'back-to-course' })
    await staged()
    const stand = toWorld(layout!.frame, PLOT_STAND.f, PLOT_STAND.r, PLOT_STAND.u)
    expect(useCyberspace.getState().cursor).toEqual(stand)
    expect(useTutorial.getState().done).toBe(false)
    useCyberspace.setState({ position: stand })
    expect(useTutorial.getState().done).toBe(true)
    useCyberspace.setState({ events: [] })
  })

  it('waits on a workshop already open, and on a shard DEPLOY lined up to place, before the next card comes', async () => {
    const { useWorkshop } = await import('../../store/useWorkshop')
    useWorkshop.setState({ open: true })
    useTutorial.getState().start({ restart: true })
    useTutorial.getState().start({ at: 'workshop' })
    expect(useTutorial.getState().done).toBe(false)
    // DEPLOY: the workshop closes and a placement is lined up.
    useShards.setState({ pending: { type: 'shard' } as never })
    useWorkshop.setState({ open: false })
    expect(useTutorial.getState().done).toBe(false)
    useShards.setState({ pending: null })
    expect(useTutorial.getState().done).toBe(true)
  })

  it('shows Earth without moving the player into another plane', async () => {
    const { runTutorialEffect } = await import('../../store/useTutorial')
    useCyberspace.setState({ plane: 1, headPlane: 1, anchorPlane: 1 } as never)
    runTutorialEffect('view-earth')
    expect(useCyberspace.getState().focus?.label).toBe('EARTH')
    expect(useCyberspace.getState().headPlane).toBe(1)
    useCyberspace.getState().clearFocus(true)
    expect(useCyberspace.getState().plane).toBe(1)
  })

  it('the box step eases the camera in on the green box, close on a phone held upright (owner item #53a, 2026-12-10), and only while the card is up', async () => {
    useTutorial.getState().start({ restart: true })
    await staged()
    const layout = useTutorialStage.getState().layout!
    const me = useCyberspace.getState().position
    const a = arrivalCell(layout)
    const lined = toWorld(layout.frame, a.f, a.r, a.u)
    // Lined up, the box reaches about 10 cells from the cursor; with the cursor still on the player, about 15.
    const near = boxReach(layout, lined, me)
    const before = boxReach(layout, me, me)
    expect(near).toBeGreaterThan(8)
    expect(near).toBeLessThan(11)
    expect(before).toBeGreaterThan(near)
    // A phone held upright at the widest portrait angle (120 degrees up): the usual 26 cells showed the box as a speck.
    const phone = boxFrameDistance(FOV_VERTICAL_MAX, 390 / 844, 0.2, near)
    expect(phone).toBeGreaterThan(12)
    expect(phone).toBeLessThan(17)
    // A wide screen at the scene's 55 degrees: the 26 it always had.
    expect(boxFrameDistance(FOV, 1440 / 900, 0.2, near)).toBe(26)
    // The card asks for it once the first move is lined up, at this screen's angle and shape; the player's zoom (2^0)
    // is not touched.
    useTutorialCam.setState({ zoom: null, from: null })
    useTutorial.getState().start({ at: 'box' })
    await staged()
    expect(useTutorial.getState().script.steps[useTutorial.getState().index].id).toBe('box')
    expect(useCyberspace.getState().cursor).toEqual(lined)
    expect(useTutorialCam.getState().zoom).toBeCloseTo(boxFrameDistance(sceneFov(), aspectNow(), 0.2, boxReach(layout, lined, useCyberspace.getState().position)))
    expect(useTutorialCam.getState().from).toBe(null)
    expect(useCyberspace.getState().scaleExp).toBe(0)
    // The player's own cursor moves after that ask nothing more.
    useTutorialCam.setState({ zoom: null })
    useCyberspace.setState({ cursor: { ...lined, x: lined.x + 3n } })
    expect(useTutorialCam.getState().zoom).toBe(null)
    useCyberspace.setState({ cursor: lined })
    // An ease not yet done goes with the card (BACK here: the box card's NEXT waits for the box); later cards ask their
    // own (the first hop's frame, the chest shot, the course's zoom).
    useTutorial.getState().start({ at: 'box' })
    await staged()
    expect(useTutorialCam.getState().zoom).not.toBe(null)
    useTutorial.getState().back()
    expect(useTutorial.getState().script.steps[useTutorial.getState().index].id).toBe('welcome')
    expect(useTutorialCam.getState().zoom).toBe(null)
  })


  it('the box card skipped, paused or finished puts the camera back where it was before its zoom; after the first hop, a pause for the tour or TV, or on to the next card, nothing is put back (reviews of #1226)', async () => {
    const lineUp = async (): Promise<void> => {
      useTutorial.getState().start({ at: 'box' })
      await staged()
      expect(useTutorialCam.getState().zoom).not.toBe(null)
      // The rig takes the ask up from 26 cells out, then gets there.
      noteZoomFrom(26)
      clearTutorialZoom()
    }
    useTutorial.getState().start({ restart: true })
    await staged()
    for (const close of [() => useTutorial.getState().end('skipped'), () => useTutorial.getState().pause(), () => useTutorial.getState().end('finished')]) {
      setTutorialRestore(null)
      await lineUp()
      close()
      expect(useTutorial.getState().active).toBe(false)
      expect(useTutorialCam.getState().restore).toBe(26)
      expect(useTutorialCam.getState().zoom).toBe(null)
    }
    // Taken once (WALK's way out), then gone; a new zoom ask drops one still waiting.
    expect(takeTutorialRestore()).toBe(26)
    expect(takeTutorialRestore()).toBe(null)
    setTutorialRestore(30)
    setTutorialZoom(12)
    expect(useTutorialCam.getState().restore).toBe(null)
    setTutorialZoom(null)
    // The first hop framed: the player has moved, and a skip after it puts nothing back.
    await lineUp()
    const cs = useCyberspace.getState()
    setTutorialFrame({ from: { ...cs.position }, to: { ...cs.cursor } })
    useTutorial.getState().end('skipped')
    expect(useTutorialCam.getState().restore).toBe(null)
    setTutorialFrame(null)
    // Paused by the /demo tour or Cyberspace TV starting: their camera has the screen, and nothing eases over it.
    const { useDemo } = await import('../../store/useDemo')
    const { useTv } = await import('../../store/useTv')
    for (const [take, give] of [[() => useDemo.setState({ active: true }), () => useDemo.setState({ active: false })], [() => useTv.setState({ on: true }), () => useTv.setState({ on: false })]] as const) {
      await lineUp()
      take()
      try {
        useTutorial.getState().pause()
        expect(useTutorial.getState().active).toBe(false)
        expect(useTutorialCam.getState().restore).toBe(null)
      } finally { give() }
    }
    // On to the next card (not a stop): nothing is put back, then or after.
    await lineUp()
    useTutorial.getState().goTo('open')
    await new Promise((r) => setTimeout(r, 0))
    useTutorial.getState().pause()
    expect(useTutorialCam.getState().restore).toBe(null)
  })

  it('the box card fits its framing again when the screen changes shape while it is up (review of #1226)', async () => {
    useTutorial.getState().start({ restart: true })
    await staged()
    const layout = useTutorialStage.getState().layout!
    try {
      noteLensFov(FOV)
      useTutorial.getState().start({ at: 'box' })
      await staged()
      const wide = useTutorialCam.getState().zoom
      const cs = useCyberspace.getState()
      expect(wide).toBeCloseTo(boxFrameDistance(FOV, aspectNow(), 0.2, boxReach(layout, cs.cursor, cs.position)))
      // Turned upright: the lens widens the angle, and the camera comes in to match.
      noteLensFov(FOV_VERTICAL_MAX)
      noteSceneSize(390, 844)
      await new Promise((r) => setTimeout(r, 0))
      const upright = useTutorialCam.getState().zoom!
      expect(upright).toBeCloseTo(boxFrameDistance(FOV_VERTICAL_MAX, aspectNow(), 0.2, boxReach(layout, cs.cursor, cs.position)))
      expect(upright).toBeLessThan(wide!)
      // After the card, a turn asks nothing.
      useTutorial.getState().pause()
      setTutorialZoom(null)
      noteSceneSize(844, 390)
      await new Promise((r) => setTimeout(r, 0))
      expect(useTutorialCam.getState().zoom).toBe(null)
    } finally {
      noteLensFov(FOV)
      noteSceneSize(0, 0)
      setTutorialRestore(null)
    }
  })
})

describe('a run laid out where the player stands (/tutorial and RESTART, owner 2026-11-13)', () => {
  it('stages the box ahead of where a returning player stands, not at their spawn; lines up the first move there; a reload and a FINISHed load stage the same place', async () => {
    const spawn = spawnPlace(pubkey())
    const was = { position: useCyberspace.getState().position, headPlane: useCyberspace.getState().headPlane, events: useCyberspace.getState().events }
    // Far from the spawn, in the other plane: a returning player's head.
    const plane = (spawn.plane === 0 ? 1 : 0) as 0 | 1
    const here = { x: spawn.x + 123_457n, y: spawn.y + 33n, z: spawn.z + 9_001n }
    useCyberspace.setState({ events: [{ id: 'e', tags: [] } as never], position: here, cursor: { ...here }, headPlane: plane, plane, walking: false, spectate: null, exploreIndex: null, focus: null })
    try {
      useTutorial.getState().start({ restart: true })
      await staged()
      const layout = useTutorialStage.getState().layout!
      expect(layout.spawn).toEqual(here)
      expect(layout.plane).toBe(plane)
      expect(layout.spawn).not.toEqual({ x: spawn.x, y: spawn.y, z: spawn.z })
      // The box is the next 8-gibson cube along the forward axis from where they stand, and the tutorial's region holds them.
      const own = regionBase(here, 3)
      expect(layout.frame.boxBase.x).toBe(own.x)
      expect(layout.frame.boxBase.z - own.z).toBe(BigInt(layout.frame.fwd) * 8n)
      expect(inRegion(here, layout.cover.base, layout.cover.height)).toBe(true)
      // The box step lines the first move up there, as at a spawn.
      const firstChest = useTutorialStage.getState().stage!.ids.chest
      useTutorial.getState().start({ at: 'box' })
      await staged()
      expect(useTutorialStage.getState().layout).toEqual(layout)
      expect(useTutorialStage.getState().stage!.ids.chest).toBe(firstChest)
      const a = arrivalCell(layout, here)
      expect(useCyberspace.getState().cursor).toEqual(toWorld(layout.frame, a.f, a.r, a.u))
      // A reload after moving on stages the same place, the same chest.
      useTutorial.getState().pause()
      useCyberspace.setState({ position: { ...here, z: here.z + 500n } })
      useTutorial.getState().start({ at: 'open' })
      await staged()
      expect(useTutorialStage.getState().layout).toEqual(layout)
      expect(useTutorialStage.getState().stage!.ids.chest).toBe(firstChest)
      // FINISH, then a load: the kept stage at that place goes back to discovery.
      useTutorial.getState().end('finished')
      const lookups = useTutorialStage.getState().stage!.bags.map((b) => b.tags.find((t) => t[0] === 'd')![1])
      setGuideBags(null)
      expect(guideBagsFor(lookups)).toEqual([])
      noteLanding('/')
      setTutorialSwitch(true)
      const stop = watchFirstArrival()
      await vi.waitFor(() => { expect(guideBagsFor(lookups)).toHaveLength(3) })
      stop()
      setGuideBags(null)
    } finally {
      useCyberspace.setState(was)
    }
  })
})

describe('the inventory and build steps leave the menu order alone (owner, 2026-11-15)', () => {
  it('open the menu, IDENTITY still first and ITEMS under it, a custom order untouched, nothing saved', () => {
    const was = usePanelLayout.getState().order
    const custom = { left: ['links', 'agents', 'items', 'identity'] as PanelId[], right: [...was.right] }
    try {
      for (const order of [defaultOrder(), custom]) {
        usePanelLayout.setState({ order })
        for (const effect of ['teach-inventory', 'teach-build']) {
          localStorage.removeItem(PANEL_LAYOUT_KEY)
          runTutorialEffect(effect)
          expect(usePanelLayout.getState().order).toBe(order)
          expect(localStorage.getItem(PANEL_LAYOUT_KEY)).toBeNull()
        }
      }
      usePanelLayout.setState({ order: defaultOrder() })
      runTutorialEffect('teach-inventory')
      expect(usePanelLayout.getState().order.left.slice(0, 2)).toEqual(['identity', 'items'])
    } finally {
      usePanelLayout.setState({ order: was })
    }
  })
})
