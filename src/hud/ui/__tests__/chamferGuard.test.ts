/**
 * chamferGuard.test.ts - no corner is cut by hand, and no outline is cut off
 * (owner, 2026-11-30: "the WASD buttons are missing their top left and bottom
 * right borders. I've pointed this out on at least 3 other elements now.
 * Please just fix it before you ship anything with corners like this").
 *
 * A clip-path polygon cuts away whatever line its element draws at the cut
 * corners: a border, an outline, an inset box-shadow ring. The house chamfer
 * (hud/ui/chamfer.css) draws the line along the cuts too, so every chamfer
 * goes through it. This reads every stylesheet and every component under
 * src/ and fails on:
 *
 *   1. a top-left and bottom-right chamfer polygon written anywhere but the
 *      utility (CSS, or a clipPath in a style={{ }});
 *   2. any clip-path polygon on a rule that also draws a border, an outline
 *      or an inset ring, or whose element gets one from a rule for the same
 *      element (a base class, or a state such as :hover or .is-on);
 *   3. the same for every element the utility outlines or clips (its RING
 *      and CLIP lists): the utility draws their line, so they set none.
 *
 * Its own checks run first on small samples (the WASD keycap as it was, and
 * as it is), so a guard that has gone blind fails too.
 */

import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const SRC = fileURLToPath(new URL('../../../', import.meta.url))
const UTILITY = join(SRC, 'hud', 'ui', 'chamfer.css')

/** Every file under `dir` with one of `exts`, tests left out. */
function walk(dir: string, exts: string[], out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) {
      if (name !== '__tests__' && name !== 'node_modules') walk(p, exts, out)
    } else if (exts.some((e) => name.endsWith(e)) && !/\.test\.[jt]sx?$/.test(name)) out.push(p)
  }
  return out
}

/** Comments blanked, line breaks kept, so line numbers still point at the source. */
function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '))
}

interface Rule { selectors: string[]; body: string; line: number }

/** The innermost `selector { body }` blocks: every style rule, inside @media and @supports too. */
function rules(css: string): Rule[] {
  const text = stripComments(css)
  const out: Rule[] = []
  // Line numbers counted as the scan goes (counting from the top for every rule made the walk quadratic in the
  // stylesheet's size: seconds on styles.css, and timeouts in loaded full suites).
  let at = 0
  let line = 1
  for (const m of text.matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
    const end = (m.index ?? 0) + m[1].length
    for (let i = at; i < end; i++) if (text.charCodeAt(i) === 10) line++
    at = end
    const sel = m[1].replace(/\s+/g, ' ').trim()
    if (!sel || sel.startsWith('@') || /^(from|to|[\d.]+%)(\s*,\s*(from|to|[\d.]+%))*$/.test(sel)) continue
    out.push({ selectors: splitTop(sel), body: m[2], line })
  }
  return out
}

/** Split on the commas that are not inside parentheses. */
function splitTop(s: string): string[] {
  const out: string[] = []
  let depth = 0
  let cur = ''
  for (const ch of s) {
    if (ch === '(') depth++
    if (ch === ')') depth--
    if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = '' } else cur += ch
  }
  if (cur.trim()) out.push(cur.trim())
  return out
}

/** A rule's declarations as [property, value], split on the semicolons outside parentheses and quotes. */
function decls(body: string): Array<[string, string]> {
  const out: string[] = []
  let depth = 0
  let quote = ''
  let cur = ''
  for (const ch of body) {
    if (quote) { if (ch === quote) quote = '' } else if (ch === '"' || ch === "'") quote = ch
    else if (ch === '(') depth++
    else if (ch === ')') depth--
    else if (ch === ';' && depth === 0) { out.push(cur); cur = ''; continue }
    cur += ch
  }
  out.push(cur)
  return out.map((d) => d.trim()).filter((d) => d.includes(':'))
    .map((d) => { const i = d.indexOf(':'); return [d.slice(0, i).trim().toLowerCase(), d.slice(i + 1).trim()] as [string, string] })
}

const NONE = /^(0(px)?|none|hidden)(\s|$|!)/

/** What line, if any, this rule draws that a clip-path would cut off at a corner. */
function lineDrawn(body: string): string | null {
  for (const [prop, value] of decls(body)) {
    if (/^border(-(top|right|bottom|left))?(-width)?$/.test(prop) && !NONE.test(value)) return `${prop}: ${value}`
    if (/^outline(-width|-style)?$/.test(prop) && !NONE.test(value)) return `${prop}: ${value}`
    if (prop === 'box-shadow' && splitTop(value).some((s) => /^inset\s+0(px)?\s+0(px)?\s+0(px)?\s+(?!0(px)?\b)[\d.]+px/.test(s.trim()))) return `${prop}: ${value}`
  }
  return null
}

/** Sets a border of zero itself, overriding a base class's. */
function zeroesBorder(body: string): boolean {
  return decls(body).some(([p, v]) => (p === 'border' || p === 'border-width') && NONE.test(v))
}

/** A top-left and bottom-right chamfer: "X 0, 100% 0, 100% calc(100% - X), ...", X not 0 (a bottom-right cut alone is another shape). */
const CHAMFER = /polygon\(\s*(evenodd\s*,\s*)?(?!0\s)[^,()]+(\([^()]*\))?\s+0\s*,\s*100%\s+0\s*,\s*100%\s+calc\(\s*100%\s*-/
const POLYGON = /clip-path\s*:\s*polygon\(/i

/** The element a selector's last compound names: its classes, and whether it is a pseudo-element. */
function compound(selector: string): { classes: string[]; pseudoElement: boolean; context: string } {
  const parts = selector.split(/\s*[\s>+~]\s*/).filter(Boolean)
  const last = parts.pop() ?? ''
  return { classes: [...last.matchAll(/\.([\w-]+)/g)].map((m) => m[1]).sort(), pseudoElement: /::|:(before|after)\b/.test(last), context: parts.join(' ') }
}

const subset = (a: string[], b: string[]): boolean => a.length > 0 && a.every((c) => b.includes(c))

interface Problem { where: string; why: string }

/** Every problem in a set of stylesheets, given the utility's own text (exempt from rule 1, the source of rule 3's lists). */
function checkCss(files: Array<{ name: string; css: string }>, utility: { name: string; css: string }): Problem[] {
  const problems: Problem[] = []
  // Each rule read once: its selectors' elements, the line it draws and whether it zeroes a border (the cross check
  // below compares every clipped element with every rule, so nothing in it parses again).
  const all = files.flatMap((f) => rules(f.css).map((r) => ({ ...r, file: f.name, els: r.selectors.map(compound), drawn: lineDrawn(r.body), zero: zeroesBorder(r.body) })))
  // The elements the utility clips: its own list, read from its :where(...) groups.
  const listed = rules(utility.css).flatMap((r) => r.selectors)
    .flatMap((s) => { const m = /^:where\(([\s\S]*)\)$/.exec(s); return m ? splitTop(m[1]) : [] })
  const clipped: Array<{ sel: string; where: string; own: Rule | null }> = []
  for (const r of all) {
    if (!POLYGON.test(r.body)) continue
    const where = `${r.file}:${r.line} ${r.selectors.join(', ')}`
    if (CHAMFER.test(r.body)) problems.push({ where, why: 'a chamfer cut by hand: use the house chamfer (hud/ui/chamfer.css)' })
    const line = lineDrawn(r.body)
    if (line) problems.push({ where, why: `a clip-path polygon over ${line}: the cut corners lose their line` })
    for (const sel of r.selectors) clipped.push({ sel, where, own: r })
  }
  for (const sel of listed) clipped.push({ sel, where: `${utility.name} ${sel}`, own: null })
  // Rules 2 and 3 across rules: a base class's line under a clip, or a state's.
  for (const c of clipped) {
    const el = compound(c.sel)
    if (el.pseudoElement || el.classes.length === 0) continue
    const key = el.classes.join(' ')
    const ownZero = all.some((r) => r.zero && r.els.some((o) => o.classes.join(' ') === key && !o.pseudoElement))
    for (const r of all) {
      if (r === c.own || !r.drawn) continue
      for (let k = 0; k < r.selectors.length; k++) {
        const s = r.selectors[k]
        const other = r.els[k]
        if (other.pseudoElement) continue
        // The same element only where the places agree: a clip with no place of its own is clipped everywhere.
        if (el.context && other.context && other.context !== el.context) continue
        const state = subset(el.classes, other.classes)
        const base = !state && subset(other.classes, el.classes)
        if (!state && !base) continue
        const line = r.drawn
        if (base && ownZero && !/^outline|^box-shadow/.test(line)) continue
        problems.push({ where: `${r.file}:${r.line} ${s}`, why: `${line} on ${c.sel}, which is clipped (${c.where}): the cut corners lose their line` })
      }
    }
  }
  return problems
}

/** The style={{ }} objects in a component that clip with a polygon. */
function checkTsx(name: string, tsx: string): Problem[] {
  const problems: Problem[] = []
  for (const m of tsx.matchAll(/clipPath\s*:\s*(['"`])(polygon\([^'"`]*)\1/g)) {
    const line = tsx.slice(0, m.index).split('\n').length
    const around = tsx.slice(Math.max(0, tsx.lastIndexOf('{{', m.index)), tsx.indexOf('}}', m.index) + 2)
    if (CHAMFER.test(m[2])) problems.push({ where: `${name}:${line}`, why: 'a chamfer cut by hand in a style: use className "chamfered" or "chamfer-clip" (hud/ui/chamfer.css)' })
    if (/\b(border|outline)(Top|Right|Bottom|Left|Width)?\s*:\s*['"`]?(?!0\b|none)/.test(around) || /boxShadow\s*:\s*['"`][^'"`]*inset\s+0\s+0\s+0\s+[1-9]/.test(around)) {
      problems.push({ where: `${name}:${line}`, why: 'a clip-path polygon in a style that also draws a line: the cut corners lose it' })
    }
  }
  return problems
}

const show = (ps: Problem[]): string => ps.map((p) => `${p.where}\n    ${p.why}`).join('\n')

describe('the chamfer guard itself', () => {
  const utility = { name: 'chamfer.css', css: readFileSync(UTILITY, 'utf8') }

  it('fails the WASD keycap as it was: a hand-cut chamfer over an inset ring', () => {
    const was = `.walkstick-home__cap { background: #000; clip-path: polygon(5px 0, 100% 0, 100% calc(100% - 5px), calc(100% - 5px) 100%, 0 100%, 0 5px); box-shadow: inset 0 0 0 1px rgba(255, 59, 107, 0.55); }`
    const ps = checkCss([{ name: 'was.css', css: was }], { name: 'none.css', css: '' })
    expect(ps.map((p) => p.why).join('\n')).toMatch(/cut by hand/)
    expect(ps.map((p) => p.why).join('\n')).toMatch(/over box-shadow/)
  })

  it('fails a border, and an outline on a state, under a clip', () => {
    const css = `.a { border: 1px solid red; clip-path: polygon(0 0, 100% 0, 50% 100%); } .b { clip-path: polygon(0 0, 100% 0, 50% 100%); } .b:focus-visible { outline: 2px solid #fff; }`
    const ps = checkCss([{ name: 'x.css', css }], { name: 'none.css', css: '' })
    expect(ps.some((p) => p.where.includes('.a') && /border/.test(p.why))).toBe(true)
    expect(ps.some((p) => p.where.includes('.b:focus-visible') && /outline/.test(p.why))).toBe(true)
  })

  it('fails a line on an element the utility outlines, and a hand-cut chamfer in a style', () => {
    const ps = checkCss([{ name: 'x.css', css: '.walkstick-home__cap { box-shadow: inset 0 0 0 1px red; }' }], utility)
    expect(ps.some((p) => /walkstick-home__cap/.test(p.where))).toBe(true)
    const tsx = `<div style={{ background: 'red', clipPath: 'polygon(8px 0, 100% 0, 100% calc(100% - 8px), calc(100% - 8px) 100%, 0 100%, 0 8px)' }} />`
    expect(checkTsx('x.tsx', tsx)).toHaveLength(1)
  })

  it('passes the WASD keycap as it is: the utility draws it', () => {
    const is = `.walkstick-home__cap { background: #000; --chamfer: 5px; --border-c: rgba(255, 59, 107, 0.55); }`
    expect(checkCss([{ name: 'is.css', css: is }], utility)).toEqual([])
  })

  it('takes a browser\'s own border off everything it outlines: no grey outset bevel under the ring (owner, 2026-12-05)', () => {
    const ring = utility.css.slice(utility.css.indexOf('/* ---- RING'), utility.css.indexOf(')::before {'))
    const body = ring.slice(ring.lastIndexOf('{'))
    expect(body).toMatch(/\n\s*border: 0;/)
  })

  it('keeps the diagonal as thick as the sides: the inset is the line width x (sqrt 2 - 1), and (2 - sqrt 2) in the inner box', () => {
    const k = /var\(--_b\) \* ([\d.]+)/.exec(utility.css)
    const inner = /var\(--border-w, 1px\) \* ([\d.]+)/.exec(utility.css)
    expect(Number(k?.[1])).toBeCloseTo(Math.SQRT2 - 1, 7)
    expect(Number(inner?.[1])).toBeCloseTo(2 - Math.SQRT2, 7)
  })
})

describe('every chamfer in the app', () => {
  it('goes through the house chamfer, and no clip cuts a line off', () => {
    const utility = { name: relative(SRC, UTILITY), css: readFileSync(UTILITY, 'utf8') }
    const css = walk(SRC, ['.css']).filter((p) => p !== UTILITY).map((p) => ({ name: relative(SRC, p), css: readFileSync(p, 'utf8') }))
    const problems = [
      ...checkCss(css, utility),
      ...walk(SRC, ['.tsx', '.ts']).flatMap((p) => checkTsx(relative(SRC, p), readFileSync(p, 'utf8'))),
    ]
    expect(show(problems)).toBe('')
    // Every stylesheet and component in the app: well under a second alone now, headroom for a loaded full suite.
  }, 20_000)
})
