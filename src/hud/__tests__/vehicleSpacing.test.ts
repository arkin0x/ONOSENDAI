/**
 * vehicleSpacing.test.ts - a vehicle's HUD keeps one spacing system (owner, 2027-01-02: "get it right. check every
 * size"): one edge inset and one gap, both the breakpoint's scale times a base, and every panel placed from them by its
 * plate (styles.css .app--vehicle). Read from the stylesheet: no panel carries a pixel value of its own, STEER and the
 * lever mirror each other, LOOK shares the lever's right line and the chips' top line, JUMP stands on STEER's bottom
 * line, and STEER's plate stands on the lever's line. The slots are every vehicle's (vslot-*). What the page draws at every size (the real boxes, the insets measured, no two crossing) is checked by
 * scripts/vehicle-hud-shots.mjs in a real browser on the app (its "one side inset", "one top line", "one bottom line"
 * and "no HUD boxes cross" checks).
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const CSS = readFileSync(fileURLToPath(new URL('../../styles.css', import.meta.url)), 'utf8')
/** The declarations of the rule whose selector is exactly `sel` in the vehicle block. */
const rule = (sel: string): string => {
  const at = CSS.indexOf(`${sel} {`)
  expect(at, sel).toBeGreaterThan(-1)
  return CSS.slice(at + sel.length + 2, CSS.indexOf('}', at))
}
const decl = (body: string, prop: string): string => (body.match(new RegExp(`(?:^|[;\\s])${prop}:\\s*([^;]+);`)) ?? [])[1]?.trim() ?? ''

describe('one spacing system for a vehicle\'s HUD', () => {
  it('has one edge inset and one gap, each the breakpoint\'s scale times a base, safe areas only adding', () => {
    const root = rule('.app.app--vehicle')
    expect(decl(root, '--v-edge')).toBe('calc(12px * var(--v-s))')
    expect(decl(root, '--v-gap')).toBe('calc(8px * var(--v-s))')
    expect(decl(root, '--v-edge-l')).toBe('max(var(--v-edge), env(safe-area-inset-left, 0px))')
    expect(decl(root, '--v-edge-r')).toBe('max(var(--v-edge), env(safe-area-inset-right, 0px))')
    expect(decl(root, '--v-edge-t')).toBe('calc(env(safe-area-inset-top, 0px) + var(--v-edge))')
    expect(decl(root, '--v-edge-b')).toBe('max(var(--v-edge), env(safe-area-inset-bottom, 0px))')
    // The chips at the top left on the same lines.
    expect(decl(root, '--instruments-x')).toBe('var(--v-edge-l)')
    expect(rule('.app.app--vehicle .instruments')).toContain('top: var(--v-edge-t); gap: var(--v-gap); align-items: center;')
  })

  it('places every slot from the system by its plate, the same for every vehicle, with no pixel value of its own', () => {
    const steer = rule('.app.app--vehicle .touchpad--mode-walk:has(.vslot-steer)')
    const lever = rule('.app.app--vehicle .vslot-lever')
    const under = rule('.app.app--vehicle .vslot-under')
    const look = rule('.app.app--vehicle .vslot-look')
    const root = rule('.app.app--vehicle')
    // STEER's plate on the left line, the lever's on the right line, both on the lever line: a mirrored pair.
    expect(decl(steer, 'left')).toBe('calc(var(--v-edge-l) - var(--v-steer-px) * var(--v-z))')
    expect(decl(lever, 'right')).toBe('calc(var(--v-edge-r) - var(--v-lever-px) * var(--v-z))')
    expect(decl(steer, 'bottom')).toBe('calc(var(--v-lever-line) - var(--v-steer-py) * var(--v-z))')
    expect(decl(lever, 'bottom')).toBe('calc(var(--v-lever-line) - var(--v-lever-py) * var(--v-z))')
    // Both a size up by the same factor, from the corner on their lines.
    expect(decl(steer, 'scale')).toBe('var(--v-z)')
    expect(decl(lever, 'scale')).toBe('var(--v-z)')
    // The lever line the system's gap over what stands under the lever, that on the bottom line in the lever's column.
    expect(decl(root, '--v-lever-line')).toBe('calc(var(--v-edge-b) + var(--v-under-h) + var(--v-gap))')
    expect(decl(under, 'bottom')).toBe('var(--v-edge-b)')
    expect(decl(under, 'right')).toBe('calc(var(--v-edge-r) + (var(--v-lever-w) * var(--v-z) - 2 * var(--v-lever-px) * var(--v-z) - var(--v-under-w)) / 2)')
    // LOOK's plate on the top line and the right line.
    expect(decl(look, 'top')).toBe('calc(var(--v-edge-t) - var(--v-look) * 0.02)')
    expect(decl(look, 'right')).toBe('calc(var(--v-edge-r) - var(--v-look) * 0.02)')
    for (const [name, body] of Object.entries({ steer, lever, under, look })) {
      for (const prop of ['left', 'right', 'top', 'bottom']) expect(decl(body, prop), `${name} ${prop}`).not.toMatch(/(^|[^\w-])\d+px/)
    }
    // Generic slots, no one craft's class names in the placing rules.
    const block = CSS.slice(CSS.indexOf('.app.app--vehicle {\n  /* ONE SPACING SYSTEM'), CSS.indexOf('/* The speed from behind (terrain/ShipSpeed.tsx) in the middle'))
    expect(block).not.toMatch(/\.(racersteer|racerlook|racer-speed|racer-middle|walkside--racer)\b/)
  })

  it('makes LOOK as wide as the lever\'s plate at every size', () => {
    const root = rule('.app.app--vehicle')
    expect(decl(root, '--v-look')).toBe('calc((var(--v-lever-w) - 2 * var(--v-lever-px)) * var(--v-z) / 0.96)')
    // No breakpoint sizes LOOK or the lever on its own: each changes only the scale and JUMP.
    const block = CSS.slice(CSS.indexOf('.app.app--vehicle {\n  /* ONE SPACING SYSTEM'), CSS.indexOf('/* Gone while you ride'))
    for (const m of block.matchAll(/@media[^{]+\{\s*\.app\.app--vehicle \{([^}]*)\}/g)) {
      expect(m[1]).not.toMatch(/--v-(look|lever-w|edge|gap|lever-line):/)
      expect(m[1]).toMatch(/--v-s: [\d.]+;/)
      // The plates' size, where a breakpoint sets it, the same factor as the spacing.
      const z = m[1].match(/--v-z: ([\d.]+);/)
      if (z) expect(z[1]).toBe(m[1].match(/--v-s: ([\d.]+);/)?.[1])
    }
  })
})
