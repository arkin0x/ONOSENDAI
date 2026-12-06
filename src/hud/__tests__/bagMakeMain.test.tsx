/**
 * bagMakeMain.test.tsx - MAKE in MAIN with the crosshair on your own body (review of #1147):
 * - BLUEPRINT opens its tool all the same: it captures a build and places nothing where you aim.
 * - MESSAGE's PLACE MESSAGE, refused as too close, keeps the composer open with what was typed and says why in the
 *   composer; typing clears the word; aimed away, the same press lines the message up.
 * - CASHU's PLACE the same: refused as too close, the token kept and the word said in the composer; aimed away, it places.
 * No network.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { window?: unknown }).window ??= globalThis
;(globalThis as { addEventListener?: unknown }).addEventListener ??= () => {}
;(globalThis as { removeEventListener?: unknown }).removeEventListener ??= () => {}
if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
    key: () => null,
    get length() { return mem.size },
  }
}

vi.mock('../../lib/relay', () => ({
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  queryAny: vi.fn(async () => []),
  queryEach: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))
const pad = vi.hoisted(() => ({ mode: 'terrain' as string }))
vi.mock('../../store/padMode', async (orig) => ({
  ...(await orig<typeof import('../../store/padMode')>()),
  currentPadMode: () => pad.mode,
  switchMode: (to: string) => { pad.mode = to },
}))
vi.mock('../../hooks/useMouseLock', async (orig) => ({
  ...(await orig<typeof import('../../hooks/useMouseLock')>()),
  mouseLocked: () => false,
  freeMouse: () => {},
  recapture: () => true,
  recaptureSoon: () => false,
}))
vi.mock('../../store/modeOrder', async (orig) => ({ ...(await orig<typeof import('../../store/modeOrder')>()), customModesApply: () => true }))

import { createElement } from 'react'
import { mount, settled, textOf, type Host } from '../../test/elementRoot'
import { TOO_CLOSE, terrainCursor } from '../../lib/terrain/terrainCursor'
import { makeTile } from '../BagMake'
import { MessageCompose } from '../MessageCompose'
import { CashuCompose } from '../CashuCompose'
import { SETTLE_MS } from '../useCashu'
import { useStash } from '../stash'
import '../../store/placeSession'
import { useBlueprintTool } from '../../store/useBlueprintTool'
import { useCyberspace } from '../../store/useCyberspace'
import { useShards } from '../../store/useShards'
import { setTerrainSession, useTerrain, type TerrainSession } from '../../store/useTerrain'
import { bagClosed, useBagOpen } from '../../terrain/bagOpen'
import { openBagOnMake } from '../../terrain/openBag'

const origin = { x: 1000n, y: 2000n, z: 3000n }
// You stand in the cell over the block the cross looks at: the only spot is one your body takes.
const feet = { x: 1001n, y: 2003n, z: 3003n }
let was: { cursor: typeof origin; position: typeof origin; walking: boolean }

beforeEach(() => {
  const cs = useCyberspace.getState()
  was = { cursor: cs.cursor, position: cs.position, walking: cs.walking }
  setTerrainSession({ owner: cs.identity.pubkey || 'local', plane: cs.plane, kept: 'memory', db: null, pending: new Map(), ready: new Promise(() => {}), world: { origin } } as unknown as TerrainSession)
  terrainCursor.hit = { cell: [1, 2, 3], normal: [0, 1, 0], distance: 2 }
  terrainCursor.air = null
  terrainCursor.ahead = [0, 0, 3]
  useCyberspace.setState({ cursor: { ...feet }, position: { ...feet }, walking: true, placeAim: null })
  useShards.setState({ pending: null, placedLast: null, deployStatus: 'idle' })
  pad.mode = 'terrain'
})
afterEach(() => {
  useShards.getState().cancelDeploy()
  useStash.getState().close()
  useBlueprintTool.setState({ open: false, capturing: false })
  useTerrain.setState({ sheet: false, message: null })
  bagClosed()
  useBagOpen.setState({ returnTo: null })
  useCyberspace.setState({ ...was, placeAim: null })
  setTerrainSession(null)
  terrainCursor.hit = null
  terrainCursor.ahead = null
})

const textarea = (all: Host[]): Host => all.find((h) => h.type === 'textarea')!
const note = (all: Host[]): Host | undefined => all.find((h) => h.type === 'span' && String(h.props.className).includes('shards__compose-note'))
const type = async (all: Host[], text: string): Promise<void> => {
  ;(textarea(all).props.onChange as (e: { target: { value: string } }) => void)({ target: { value: text } })
  await new Promise((r) => setTimeout(r, SETTLE_MS + 30))
  await settled()
}

describe('MAKE in MAIN with the crosshair on your body (review of #1147)', () => {
  it('BLUEPRINT opens the tool: it places nothing where you aim, so nothing refuses it', () => {
    openBagOnMake()
    makeTile('blueprint')
    expect(useBlueprintTool.getState().open).toBe(true)
    expect(useBagOpen.getState().refusal).toBeNull()
  })

  it('PLACE MESSAGE refused as too close keeps the composer and the text, and says why there; aimed away, it places', async () => {
    let done = 0
    const m = await mount(createElement(MessageCompose, { onDone: () => { done++ } }))
    await type(m.all(), 'meet me here')
    await m.press('PLACE MESSAGE')
    expect(done).toBe(0)
    expect(useShards.getState().pending).toBeNull()
    expect(textarea(m.all()).props.value).toBe('meet me here')
    expect(textOf(note(m.all())!)).toBe(TOO_CLOSE)
    // Typing again clears the word.
    await type(m.all(), 'meet me here!')
    expect(note(m.all())).toBeUndefined()
    // Looking further off: the same press lines it up over MAIN, and the composer is done.
    terrainCursor.hit = { cell: [1, 2, 9], normal: [0, 1, 0], distance: 6 }
    await m.press('PLACE MESSAGE')
    expect(done).toBe(1)
    expect(useShards.getState().pending).toMatchObject({ type: 'message', text: 'meet me here!' })
    expect(useCyberspace.getState().placeAim).not.toBeNull()
    await m.unmount()
  })

  it('CASHU\'s PLACE refused as too close keeps the composer and the token, and says why there; aimed away, it places', async () => {
    const t = 'cashuA' + btoa(JSON.stringify({ token: [{ mint: 'https://mint.example', proofs: [{ id: '00ad', amount: 21, secret: 'main-1', C: '02aa' }] }], unit: 'sat' }))
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ states: [{ state: 'UNSPENT' }] }) })))
    let done = 0
    const m = await mount(createElement(CashuCompose, { onDone: () => { done++ } }))
    await type(m.all(), t)
    await settled(20)
    await m.press('PLACE 21 SATS')
    expect(done).toBe(0)
    expect(useShards.getState().pending).toBeNull()
    expect(textarea(m.all()).props.value).toBe(t)
    expect(m.says(TOO_CLOSE)).toBe(true)
    terrainCursor.hit = { cell: [1, 2, 9], normal: [0, 1, 0], distance: 6 }
    await m.press('PLACE 21 SATS')
    expect(done).toBe(1)
    expect(useShards.getState().pending).toMatchObject({ type: 'message', text: t })
    expect(useCyberspace.getState().placeAim).not.toBeNull()
    await m.unmount()
    vi.unstubAllGlobals()
  })
})
