import { existsSync, readFileSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { OneFactor, ZeroFactor } from 'three'
import { LuminanceMaterial } from 'postprocessing'
import { skiffParts, SKIFF_EYE, SKIFF_REACH } from '../model'
import { bakeSkyFaces, cubeDirection, skyAt, SKY_BYTES, SKY_LEVELS } from '../sky'
import { fireLength, FIRE_LENGTH } from '../fire'
import { headingOf, hudKey, hudLayout, ladderAt, panelBox, speedText, type HudValues } from '../hud'
import { qualityFor, struggleWatch } from '../quality'
import { nearestTarget } from '../skiffCockpit'
import { skiffToyGeometry } from '../skiffItem'
import { STARRED_CHUNK_TARGET, chosenKind, type TargetScreen } from '../../../targets'
import { LIGHT_MOST, SOUND, probeDefines } from '../sound'
import { checkAsked } from '../check'
import { LUMINANCE_READ, LUMINANCE_READ_SOUND } from '../../../../scene/bloomSound'
import { SHIP_BURN_BACK, SHIP_FILL_UPRIGHT, shipReach, shipViewShare } from '../../outside'
import { FOLLOW_DISTANCE, FOLLOW_DISTANCE_PER_CELL, FOLLOW_NEAREST } from '../../../followSettings'

describe('the Skiff model', () => {
  const outside = skiffParts('outside'), seat = skiffParts('seat'), lite = skiffParts('lite')
  it('stays inside its triangle budgets: outside, from the seat, and light', () => {
    expect(outside.solid.triangles + outside.glass.triangles).toBeLessThan(27000)
    expect(seat.solid.triangles).toBeLessThan(16000)
    expect(lite.solid.triangles).toBeLessThan(3600)
    expect(lite.solid.triangles).toBeGreaterThan(800)
  })
  it('gives every corner a position, a normal, a colour, its surface and its wrap, all real numbers', () => {
    for (const k of [outside.solid, outside.glass, seat.solid, lite.solid]) {
      const n = k.pos.length / 3
      expect(Number.isInteger(n / 3)).toBe(true)
      expect(k.nor.length).toBe(n * 3); expect(k.col.length).toBe(n * 3); expect(k.fx.length).toBe(n * 4); expect(k.uv.length).toBe(n * 3)
      for (const list of [k.pos, k.nor, k.col, k.fx, k.uv]) expect(list.every(Number.isFinite)).toBe(true)
    }
  })
  it('from the seat draws nothing behind the shoulders and no canopy glass', () => {
    expect(seat.glass.triangles).toBe(0)
    let back = -Infinity
    for (let i = 2; i < seat.solid.pos.length; i += 3) back = Math.max(back, seat.solid.pos[i])
    expect(back).toBeLessThan(3.1)
    // The ring, the core and the thrusters are behind the seat: only the outside has them.
    let outBack = -Infinity
    for (let i = 2; i < outside.solid.pos.length; i += 3) outBack = Math.max(outBack, outside.solid.pos[i])
    expect(outBack).toBeGreaterThan(3.5)
  })
  it('is the same ship light: the same span, nose to tail and tip to tip, within a little', () => {
    const span = (pos: number[], a: number): [number, number] => { let lo = Infinity, hi = -Infinity; for (let i = a; i < pos.length; i += 3) { lo = Math.min(lo, pos[i]); hi = Math.max(hi, pos[i]) } return [lo, hi] }
    for (const a of [0, 2]) {
      const full = span(outside.solid.pos, a), small = span(lite.solid.pos, a)
      expect(Math.abs(full[0] - small[0])).toBeLessThan(0.6)
      expect(Math.abs(full[1] - small[1])).toBeLessThan(0.6)
    }
    const z = span(outside.solid.pos, 2)
    expect(Math.abs(z[0] - SKIFF_EYE[2])).toBeLessThanOrEqual(SKIFF_REACH + 0.3)
  })
  it('is mirrored left to right', () => {
    let sum = 0
    for (let i = 0; i < lite.solid.pos.length; i += 3) sum += lite.solid.pos[i]
    expect(Math.abs(sum / (lite.solid.pos.length / 3))).toBeLessThan(0.02)
  })
  it('hands the toy and the cards a geometry with a colour a corner, none of them black', () => {
    const g = skiffToyGeometry()
    expect(g.positions.length).toBe(g.colors.length)
    expect(g.index.length).toBe(g.positions.length / 3)
    for (let v = 0; v < g.colors.length; v += 3) expect(Math.max(g.colors[v], g.colors[v + 1], g.colors[v + 2])).toBeGreaterThan(0.07)
    expect(skiffToyGeometry()).toBe(g)
  })
})

describe('the sky the metal mirrors', () => {
  it('is dark with bright things in it, and never negative or not a number', () => {
    const c = [0, 0, 0]
    let brightest = 0, sum = 0, n = 0
    for (let f = 0; f < 6; f++) for (let j = 0; j < 16; j++) for (let i = 0; i < 16; i++) {
      const d = cubeDirection(f, ((i + 0.5) / 16) * 2 - 1, ((j + 0.5) / 16) * 2 - 1)
      expect(Math.hypot(...d)).toBeCloseTo(1, 6)
      skyAt(d[0], d[1], d[2], 0.05, c)
      for (const v of c) { expect(Number.isFinite(v)).toBe(true); expect(v).toBeGreaterThanOrEqual(0) }
      const l = (c[0] + c[1] + c[2]) / 3
      brightest = Math.max(brightest, l); sum += l; n++
    }
    expect(brightest).toBeGreaterThan(1)
    expect(sum / n).toBeLessThan(0.35)
  })
  it('points each face of the cube the way WebGL does', () => {
    const axes = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]
    axes.forEach((axis, face) => { const d = cubeDirection(face, 0, 0); for (let k = 0; k < 3; k++) expect(d[k]).toBeCloseTo(axis[k], 9) })
    // Neighbouring faces meet: +X's edge toward +Z is +Z's edge toward +X.
    const a = cubeDirection(0, -1, 0), b = cubeDirection(4, 1, 0)
    for (let k = 0; k < 3; k++) expect(a[k]).toBeCloseTo(b[k], 6)
  })
  it('bakes six faces a level and holds under a megabyte in all', () => {
    const faces = bakeSkyFaces(8, 1)
    expect(faces).toHaveLength(6)
    expect(faces[0]).toHaveLength(8 * 8 * 4)
    expect(SKY_LEVELS).toHaveLength(3)
    expect(SKY_BYTES).toBeLessThan(1024 * 1024)
  })
})

describe('the fire', () => {
  it('is out with nobody aboard, a pilot flame at rest, longer with the throttle, longest on the afterburner', () => {
    expect(fireLength({ on: false, power: 1, burn: 1 })).toBe(0)
    const rest = fireLength({ on: true, power: 0, burn: 0 }), half = fireLength({ on: true, power: 0.5, burn: 0 }), full = fireLength({ on: true, power: 1, burn: 0 }), burn = fireLength({ on: true, power: 1, burn: 1 })
    expect(rest).toBeGreaterThan(0)
    expect(half).toBeGreaterThan(rest); expect(full).toBeGreaterThan(half); expect(burn).toBeGreaterThan(full * 2)
    expect(burn).toBe(1)
    expect(fireLength({ on: true, power: 9, burn: 9 })).toBe(1)
    expect(FIRE_LENGTH).toBeGreaterThan(2)
  })
})

describe('the head-up display', () => {
  it('reads the heading from the nose: 0 toward the Black Sun, growing to the right', () => {
    expect(headingOf(0, -1)).toBeCloseTo(0, 6)
    expect(headingOf(1, 0)).toBeCloseTo(90, 6)
    expect(headingOf(0, 1)).toBeCloseTo(180, 6)
    expect(headingOf(-1, 0)).toBeCloseTo(270, 6)
    expect(headingOf(0, 0)).toBe(0)
    expect(headingOf(NaN, 1)).toBe(0)
  })
  it('writes the speed in tenths below ten and whole above', () => {
    expect(speedText(0)).toBe('0'); expect(speedText(4.26)).toBe('4.3'); expect(speedText(9.96)).toBe('10'); expect(speedText(23.6)).toBe('24'); expect(speedText(-32)).toBe('32'); expect(speedText(NaN)).toBe('0')
  })
  it('on a phone held upright stays clear of the app\'s own controls', () => {
    // The owner's screenshot (ships/owner-feedback-2026-12-21): the chips and the map end 19.5% down; the throttle lever
    // is at the left from 55.6% down; JUMP and DOWN at the right from 64%; the hotbar from 86%.
    for (const aspect of [390 / 844, 968 / 1883, 360 / 800]) {
      const l = hudLayout(aspect)
      for (const p of [l.ladder, l.speed, l.number, l.tape]) {
        const b = panelBox(p, aspect)
        expect(b.top).toBeGreaterThan(0.2)
        expect(b.bottom).toBeLessThan(0.55)
        expect(b.left).toBeGreaterThan(0); expect(b.right).toBeLessThan(1)
      }
      // The heading stands right of the app's notices, which come up at the top left and reach 62% across.
      expect(panelBox(l.number, aspect).left).toBeGreaterThan(0.64); expect(panelBox(l.tape, aspect).left).toBeGreaterThan(0.64)
      // It sits above the speed, not on it.
      expect(panelBox(l.tape, aspect).bottom).toBeLessThan(panelBox(l.speed, aspect).top)
      // The middle of the view, where you aim, is left open.
      expect(panelBox(l.ladder, aspect).right).toBeLessThan(0.4)
      expect(panelBox(l.speed, aspect).left).toBeGreaterThan(0.6)
    }
  })
  it('on a wide screen stays above the hotbar and beside the middle of the view', () => {
    for (const aspect of [1440 / 900, 844 / 390, 1280 / 620]) {
      const l = hudLayout(aspect)
      for (const p of [l.ladder, l.speed, l.number, l.tape]) { const b = panelBox(p, aspect); expect(b.top).toBeGreaterThan(0.1); expect(b.bottom).toBeLessThan(0.84) }
      expect(panelBox(l.ladder, aspect).right).toBeLessThan(0.42)
      expect(panelBox(l.speed, aspect).left).toBeGreaterThan(0.58)
    }
  })
  it('stands the rungs apart: the steps over the lower seven tenths, the afterburner above', () => {
    expect(ladderAt(0, 32, 64)).toBe(0)
    expect(ladderAt(16, 32, 64)).toBeCloseTo(0.35, 6)
    expect(ladderAt(32, 32, 64)).toBeCloseTo(0.7, 6)
    expect(ladderAt(48, 32, 64)).toBeCloseTo(0.85, 6)
    expect(ladderAt(64, 32, 64)).toBe(1)
    expect(ladderAt(900, 32, 64)).toBe(1)
    expect(ladderAt(10, 0, 20)).toBeCloseTo(0.5, 6)
    expect(ladderAt(-5, 32, 64)).toBe(0)
  })
  it('draws again only when something it shows has changed', () => {
    const v: HudValues = { seated: true, speed: 24, top: 64, steps: [16, 24, 32], step: 2, burn: 0, heading: 47.2, target: null }
    const k = hudKey(v)
    expect(hudKey({ ...v, heading: 47.4, target: 12 })).toBe(k)
    expect(hudKey({ ...v, speed: 24.2 })).toBe(k)
    expect(hudKey({ ...v, speed: 26 })).not.toBe(k)
    expect(hudKey({ ...v, step: 3 })).not.toBe(k)
    expect(hudKey({ ...v, burn: 0.5 })).not.toBe(k)
    expect(hudKey({ ...v, heading: 48.6 })).not.toBe(k)
  })
  const at = (deg: number, distance: bigint, chosen?: 'chunk' | 'player'): TargetScreen => ({ x: 0, y: 0, onScreen: true, behind: false, vx: Math.sin((deg * Math.PI) / 180), vy: 0, vz: -Math.cos((deg * Math.PI) / 180), distance, px: 0, ...(chosen ? { chosen } : {}) })
  it('the mark points only at what the player chose, and forgets one the scene stopped writing', () => {
    const last = new Map<string, TargetScreen>()
    const screens: Record<string, TargetScreen> = { far: at(-40, 9000n, 'player'), near: at(25, 300n, 'player'), you: at(0, 0n, 'player') }
    expect(nearestTarget(screens, last)).toBeCloseTo(25, 4)
    // The same records again: nothing wrote them this frame.
    expect(nearestTarget(screens, last)).toBeNull()
    screens.far = at(-40, 9000n, 'player')
    expect(nearestTarget(screens, last)).toBeCloseTo(-40, 4)
    expect(nearestTarget({}, last)).toBeNull()
  })
  it('never at Earth, YOU, a stranger in the sector or a flare: with nothing chosen there is no mark', () => {
    const fresh = (): Map<string, TargetScreen> => new Map()
    // What the projector writes for each of them carries no `chosen`, however near.
    expect(nearestTarget({ earth: at(10, 50n) }, fresh())).toBeNull()
    expect(nearestTarget({ you: at(10, 50n) }, fresh())).toBeNull()
    expect(nearestTarget({ ['c'.repeat(64)]: at(10, 50n) }, fresh())).toBeNull()
    expect(nearestTarget({ ['flare:' + 'd'.repeat(64)]: at(10, 50n) }, fresh())).toBeNull()
    expect(nearestTarget({ earth: at(10, 50n), you: at(20, 60n), ['c'.repeat(64)]: at(30, 70n), ['flare:' + 'd'.repeat(64)]: at(40, 80n) }, fresh())).toBeNull()
    // And none of them takes the mark from what was chosen, though each is nearer.
    expect(nearestTarget({ earth: at(10, 50n), ['c'.repeat(64)]: at(30, 70n), friend: at(-70, 5000n, 'player') }, fresh())).toBeCloseTo(-70, 4)
  })
  it('the saved chunk set as the HUD target comes first, else the nearest player on the targets list', () => {
    const fresh = (): Map<string, TargetScreen> => new Map()
    expect(nearestTarget({ chunk: at(120, 90000n, 'chunk'), friend: at(-15, 40n, 'player') }, fresh())).toBeCloseTo(120, 4)
    expect(nearestTarget({ chunk: at(120, 90000n, 'chunk') }, fresh())).toBeCloseTo(120, 4)
    expect(nearestTarget({ a: at(-15, 400n, 'player'), b: at(33, 40n, 'player') }, fresh())).toBeCloseTo(33, 4)
  })
  it('the projector says which is which: a saved chunk, a player on the list, and nothing else', () => {
    const pk = 'ab'.repeat(32)
    expect(chosenKind({ id: STARRED_CHUNK_TARGET })).toBe('chunk')
    expect(chosenKind({ id: pk })).toBe('player')
    // A flare on a target's own marker is still that target.
    expect(chosenKind({ id: pk, presence: false })).toBe('player')
    expect(chosenKind({ id: pk, presence: true })).toBeUndefined()
    expect(chosenKind({ id: 'earth' })).toBeUndefined()
    expect(chosenKind({ id: 'you' })).toBeUndefined()
    expect(chosenKind({ id: `flare:${pk}` })).toBeUndefined()
    const src = readFileSync(resolve(__dirname, '../../../../scene/TargetProjector.tsx'), 'utf8')
    expect(src).toContain('const chosen = chosenKind(t)')
    expect(src).toContain('...(chosen ? { chosen } : {})')
  })
})

describe('which look a device gets', () => {
  it('gives a weak phone the simple look and lets either be asked for', () => {
    expect(qualityFor(8, 8)).toBe('full')
    expect(qualityFor(undefined, undefined)).toBe('full')
    expect(qualityFor(4, 8)).toBe('full')
    expect(qualityFor(2, 8)).toBe('simple')
    expect(qualityFor(4, 4)).toBe('simple')
    expect(qualityFor(2, 4, 'full')).toBe('full')
    expect(qualityFor(8, 8, 'simple')).toBe('simple')
    expect(qualityFor(8, 8, 'nonsense')).toBe('full')
  })
  it('moves a struggling device to the simple look after five slow seconds, once, and never for a smooth one or a hitch', () => {
    const smooth = struggleWatch()
    let told = 0
    for (let i = 0; i < 60 * 30; i++) if (smooth.note(1 / 60)) told++
    expect(told).toBe(0)
    // One long hitch and the page hidden are not a pace.
    expect(smooth.note(0.2)).toBe(false); expect(smooth.note(30)).toBe(false); expect(smooth.note(0)).toBe(false)
    const slow = struggleWatch()
    let at = -1, says = 0
    for (let i = 0; i < 15 * 20; i++) if (slow.note(1 / 15)) { says++; if (at < 0) at = (i + 1) / 15 }
    expect(says).toBe(1)
    expect(at).toBeGreaterThanOrEqual(5); expect(at).toBeLessThan(6)
    const edge = struggleWatch()
    let edgeTold = 0
    for (let i = 0; i < 30 * 30; i++) if (edge.note(1 / 30)) edgeTold++
    expect(edgeTold).toBe(0)
  })
})

describe('the camera behind the ship', () => {
  const tan120 = Math.tan((120 * Math.PI) / 360), tan55 = Math.tan((55 * Math.PI) / 360)
  const usual = FOLLOW_DISTANCE + FOLLOW_DISTANCE_PER_CELL * (shipReach('skiff') - 0.5)
  it('is left where it was on a wide screen, and for a ship with no outside', () => {
    expect(shipViewShare('skiff', 1440 / 900, tan55, 0)).toBe(1)
    expect(shipViewShare('skiff', 844 / 390, tan55, 1)).toBe(1)
    expect(shipViewShare('no-such-ship', 390 / 844, tan120, 0)).toBe(1)
    expect(shipViewShare('skiff', NaN, tan120, 0)).toBe(1)
  })
  it('comes in on a phone held upright until the wings fill about half the width, never nearer than VIEW allows', () => {
    for (const aspect of [390 / 844, 968 / 1883, 360 / 800]) {
      const share = shipViewShare('skiff', aspect, tan120, 0)
      expect(share).toBeLessThan(1)
      const distance = usual * share
      expect(distance).toBeGreaterThan(shipReach('skiff') + FOLLOW_NEAREST)
      // The wings' share of the width from there: half the span over the half width of the view at the wing tips.
      const fill = (9.5 * 0.34 * 0.5) / ((distance - 2.8 * 0.34) * tan120 * aspect)
      expect(fill).toBeCloseTo(SHIP_FILL_UPRIGHT, 2)
    }
  })
  it('eases back on the afterburner', () => {
    const rest = shipViewShare('skiff', 390 / 844, tan120, 0), burn = shipViewShare('skiff', 390 / 844, tan120, 1)
    expect(burn / rest).toBeCloseTo(1 + SHIP_BURN_BACK, 6)
    expect(shipViewShare('skiff', 390 / 844, tan120, 0.5)).toBeGreaterThan(rest)
    expect(shipViewShare('skiff', 390 / 844, tan120, 9)).toBeCloseTo(burn, 6)
  })
})

describe('what the shaders leave with (the black squares on a phone)', () => {
  // Every shader of the ship, as text: the files themselves, so a new one is read too.
  const files = import.meta.glob('../*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
  const shaders = Object.entries(files).filter(([name]) => !/sound\.ts$|check\.ts$/.test(name)).flatMap(([name, text]) =>
    [...text.matchAll(/\/\* glsl \*\/ `([\s\S]*?)`/g)].map((m) => ({ name, text: m[1] })))
  const fragments = shaders.filter((s) => s.text.includes('gl_FragColor'))
  it('reads every one of them', () => {
    expect(fragments.length).toBeGreaterThanOrEqual(6)
    expect(Object.keys(files).some((f) => f.endsWith('metal.ts'))).toBe(true)
  })
  it('every colour written goes through sound()', () => {
    for (const s of fragments) for (const line of s.text.split('\n').filter((l) => l.includes('gl_FragColor ='))) expect(line, s.name).toMatch(/gl_FragColor = vec4\((sound\(|0\.0, 0\.0, 0\.0, hudTag\()/)
  })
  it('none takes a bare normalize, or a power of something that may be under zero', () => {
    for (const s of shaders) {
      expect(s.text, s.name).not.toMatch(/\bnormalize\(/)
      // A power only of a number held at nothing or above: a clamp, a max, or a constant.
      for (const m of s.text.matchAll(/\bpow\(([^;]*);/g)) expect(m[1], s.name).toMatch(/^(clamp\(|max\(|vec3\(1\.0, 0\.69)/)
    }
  })
  it('none has a smoothstep with its edges the wrong way round', () => {
    for (const s of shaders) for (const m of s.text.matchAll(/smoothstep\((-?[\d.]+), (-?[\d.]+),/g)) expect(Number(m[1]), `${s.name}: ${m[0]}`).toBeLessThan(Number(m[2]))
  })
  it('the guard reads the bits, and the checks can take it away', () => {
    expect(SOUND).toContain('bool unsound(float v) { return (floatBitsToUint(v) & 0x7f800000u) == 0x7f800000u; }')
    expect(probeDefines({ broken: true }, {})).toEqual({ BREAK: '' })
    expect(probeDefines({ broken: true, unguarded: true }, {})).toEqual({ BREAK: '', UNGUARDED: '' })
    expect(probeDefines(undefined, {})).toEqual({})
    expect(LIGHT_MOST).toBe(64)
  })
  it("the world's bloom refuses such a texel at its first step", () => {
    expect(LUMINANCE_READ_SOUND.startsWith(LUMINANCE_READ)).toBe(true)
    expect(LUMINANCE_READ_SOUND).toContain('floatBitsToUint(texel)&uvec4(0x7f800000u)')
  })
  it('the report is shown on a preview or a local server only, and only when asked for', () => {
    expect(checkAsked('?ship=1&skiff=check', 'preview', false)).toBe(true)
    expect(checkAsked('?skiff=check', '', true)).toBe(true)
    expect(checkAsked('?skiff=check', 'production', false)).toBe(false)
    expect(checkAsked('?skiff=check', '', false)).toBe(false)
    expect(checkAsked('?skiff=simple', 'preview', true)).toBe(false)
    expect(checkAsked('', 'preview', true)).toBe(false)
  })
})

describe('the ship\'s see-through materials draw in one pass', () => {
  // scene/__tests__/singlePass.test.ts reads src/scene only; these are the ship's own.
  const files = import.meta.glob('../*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
  it('every DoubleSide material of the ship sets forceSinglePass', () => {
    let seen = 0
    for (const [name, text] of Object.entries(files)) for (const line of text.split('\n')) {
      if (!/side: DoubleSide/.test(line)) continue
      seen++
      expect(line, name).toMatch(/forceSinglePass: true/)
    }
    expect(seen).toBeGreaterThanOrEqual(3)
  })
})

describe("the display's look (owner, 2026-12-22)", () => {
  const HUD = readFileSync(resolve(__dirname, '../hud.ts'), 'utf8')
  it('asks for a real light cut, never a weight the app has no file for', async () => {
    const { HUD_FONT_WEIGHTS, HUD_LOOK, hudFontUrl } = await import('../hud')
    expect(HUD_FONT_WEIGHTS).toContain(HUD_LOOK.weight)
    expect(HUD_LOOK.weight).toBeLessThanOrEqual(400)
    // No font string with a weight written in: every one goes through font(), which never passes 400.
    expect(HUD).not.toMatch(/`\s*[5-9]00 \$\{/)
    expect(HUD).not.toMatch(/['"`](600|700|bold) /)
    for (const w of HUD_FONT_WEIGHTS) {
      const file = resolve(__dirname, '../../../../../public', hudFontUrl(w).slice(1))
      expect(existsSync(file), file).toBe(true)
      // Only the display's characters: a few KB, not the 40 KB of the whole cut.
      expect(statSync(file).size).toBeLessThan(4096)
      expect(readFileSync(file).subarray(0, 4).toString('latin1')).toBe('wOF2')
    }
  })
  it('lets the view through its numbers, and draws again when the font comes in', async () => {
    const { HUD_LOOK } = await import('../hud')
    expect(HUD_LOOK.glass).toBeGreaterThanOrEqual(0.6)
    expect(HUD_LOOK.glass).toBeLessThan(1)
    expect(HUD).toContain('tick !== fontTick')
  })
  it('marks only its light for the bloom: the second pass writes no colour and sets the alpha below nothing', async () => {
    const { HUD_TAG, HUD_TAG_BLEND } = await import('../../look/hudGlow')
    expect(HUD).toContain('const tag = { ...blend, ...HUD_TAG_BLEND, defines: { TAG: 1 } } as const')
    expect(HUD_TAG_BLEND).toEqual({ blendSrc: ZeroFactor, blendDst: OneFactor, blendSrcAlpha: OneFactor, blendDstAlpha: ZeroFactor })
    expect(HUD.match(/gl_FragColor = vec4\(0\.0, 0\.0, 0\.0, hudTag\(/g)?.length).toBe(2)
    // Where there is no light the texel is left as it was; where there is, the mark goes through sound().
    expect(HUD_TAG).toContain('float l = sound(lit(light)); if (l < 0.0005) discard; return -l;')
  })
  it('glows at a tenth, by the one number every ship\'s display takes (owner, 2026-12-22)', async () => {
    const { HUD_GLOW, hudGlow, LUMINANCE_LINE, luminanceTagAware } = await import('../../look/hudGlow')
    expect(HUD_GLOW).toBe(0.1)
    expect(hudGlow.share).toBe(HUD_GLOW)
    // Both sources take it: the halo the display paints for itself, and the bloom.
    expect(HUD).toContain('c.globalAlpha = 0.16 * hudGlow.share * alpha')
    const line = luminanceTagAware()
    expect(line).toContain('texel.rgb*=mix(1.0,0.1000,hud);')
    // Any texel that is not a display's is read as before: blind under 0.0005 of alpha, whole above.
    expect(line).toContain('float hud=step(texel.a,-0.0005);texel.a=abs(texel.a);float l=luminance(texel.rgb)*step(0.0005,texel.a);')
    // The Wake is marked the same way, and has no glow of its own to cut.
    const WAKE = readFileSync(resolve(__dirname, '../../sailfin/hud.ts'), 'utf8')
    expect(WAKE).toContain('...blend, ...HUD_TAG_BLEND, defines: { ...defs, TAG: 1 }')
    expect(WAKE.match(/gl_FragColor = vec4\(0\.0, 0\.0, 0\.0, hudTag\(light\)\);/g)?.length).toBe(1)
    expect(WAKE).not.toMatch(/float lit\(/)
    // And the bloom's own shader still has the line this replaces, once.
    const shader = new LuminanceMaterial(true).fragmentShader
    expect(shader.split(LUMINANCE_LINE).length).toBe(2)
    // The light is cut after the bloom has decided the texel is bright enough, so a dim line is not dropped whole.
    expect(line.indexOf('float l=')).toBeLessThan(line.indexOf('texel.rgb*='))
  })
  it('the first pass leaves the mark alone', () => {
    // And the first pass still leaves the tag alone.
    expect(HUD).toContain('blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor } as const')
  })
  it('nothing is white but the target mark, and the afterburner is not the amber of the numbers', () => {
    expect(HUD).not.toContain('WHITE')
    const amber = /AMBER = '(#[0-9a-f]{6})'/.exec(HUD)?.[1], burn = /BURN = '(#[0-9a-f]{6})'/.exec(HUD)?.[1]
    expect(amber && burn && amber !== burn).toBe(true)
    // Hotter: less green in it than the amber.
    expect(parseInt(burn!.slice(3, 5), 16)).toBeLessThan(parseInt(amber!.slice(3, 5), 16) - 60)
  })
})
