/**
 * noTerrainModeWord.test.ts - players no longer have a TERRAIN mode (2027-01-01): they have MAIN, whose button reads
 * GO, and VIEW, and T opens SAVED. So no text a player can read names TERRAIN. One check over the app: every string,
 * template and piece of JSX text in src/ (comments left alone), TERRAIN as a whole word in capitals. The ground
 * itself ("Terrain dots", "Far terrain", "Terrain K") is fine, as are internal names (useTerrain, the pad mode
 * 'terrain', CSS classes, storage keys), which are never in capitals.
 *
 * What may stay is named below, each with its reason: code no player reaches, taken out in a change of its own.
 */
import { readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

const ROOT = join(__dirname, '..', '..', '..')
const WORD = /\bTERRAIN\b/

/** Every text with the word that may stay: the file, the text (its start is enough), and why. */
const ALLOWED: ReadonlyArray<{ file: string; starts: string; why: string }> = [
  { file: 'src/hud/BuildBar.tsx', starts: 'TERRAIN', why: 'the BUILD bar\'s button: the bar is never drawn past the tour (buildRetired)' },
  { file: 'src/hud/BuildBar.tsx', starts: 'TERRAIN (T) walks you', why: 'the BUILD bar\'s EXPLAIN: the bar is never drawn past the tour' },
  { file: 'src/hud/Hud.tsx', starts: 'TERRAIN: mine and place', why: 'a Controls · BUILD row: BUILD rows need a BUILD mode, gone past the tour' },
  { file: 'src/hud/Hud.tsx', starts: 'BUILD places things', why: 'the Controls · BUILD EXPLAIN: as above' },
  { file: 'src/store/modeOrder.ts', starts: 'TERRAIN', why: 'the MODES list\'s word: the MODES panel is gone and only the teaching list, never on, names it' },
  { file: 'src/lib/terrain/blocksClient.ts', starts: 'TERRAIN closed', why: 'a worker\'s rejection reason, never shown' },
]

/** The texts in a source file that name the mode: its strings, templates and JSX text, never its comments. */
export function modeWordsInSource(name: string, code: string): string[] {
  const found: string[] = []
  const visit = (n: ts.Node): void => {
    if (ts.isJsxText(n)) { if (WORD.test(n.text)) found.push(n.text.trim()) }
    else if (ts.isStringLiteralLike(n) || ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n)) { if (WORD.test(n.text)) found.push(n.text) }
    ts.forEachChild(n, visit)
  }
  visit(ts.createSourceFile(name, code, ts.ScriptTarget.Latest, true, name.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS))
  return found
}

function appFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory()
    ? (e.name === '__tests__' || (e.name === 'test' && dir === join(ROOT, 'src')) ? [] : appFiles(join(dir, e.name)))
    : /\.tsx?$/.test(e.name) && !/\.test\./.test(e.name) ? [join(dir, e.name)] : []))
}

describe('no TERRAIN mode name in what a player reads', () => {
  it('none in the app but the unreachable ones named here', () => {
    const files = appFiles(join(ROOT, 'src'))
    expect(files.length).toBeGreaterThan(500)
    const found: Array<{ file: string; text: string }> = []
    for (const path of files) {
      const text = readFileSync(path, 'utf8')
      if (!WORD.test(text)) continue
      for (const t of modeWordsInSource(path, text)) found.push({ file: relative(ROOT, path), text: t })
    }
    const left = found.filter((f) => !ALLOWED.some((a) => a.file === f.file && (f.text === a.starts || (a.starts.length > 7 && f.text.startsWith(a.starts)))))
    expect(left.map((f) => `${f.file}: ${f.text}`)).toEqual([])
    // Each allowance still matches something: one that no longer does is taken off the list.
    for (const a of ALLOWED) expect(found.some((f) => f.file === a.file && (f.text === a.starts || (a.starts.length > 7 && f.text.startsWith(a.starts)))), `${a.file}: ${a.starts}`).toBe(true)
  })

  it('the places the audit found say GO or no mode at all', () => {
    const read = (f: string): string => readFileSync(join(ROOT, f), 'utf8')
    const strings = (f: string): string[] => {
      const out: string[] = []
      const visit = (n: ts.Node): void => {
        if (ts.isJsxText(n)) { if (n.text.trim()) out.push(n.text.trim()) }
        else if (ts.isStringLiteralLike(n)) out.push(n.text)
        ts.forEachChild(n, visit)
      }
      visit(ts.createSourceFile(f, read(f), ts.ScriptTarget.Latest, true, f.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS))
      return out
    }
    const hud = strings('src/hud/Hud.tsx')
    expect(hud).toContain('Controls · GO')
    // T opens SAVED past the tour: the Controls list in GO no longer says T goes back.
    expect(hud.some((s) => /back \(on the tour\)/.test(s))).toBe(false)
    expect(strings('src/hud/ResourcesSection.tsx')).toContain('No blocks yet. Blocks you mine show up here.')
    expect(strings('src/hud/ViewPanel.tsx')).toContain('Your blocks, Compiler and Quarry Charges on every device signed in as you.')
    const tool = strings('src/hud/blueprint/BlueprintTool.tsx')
    expect(tool).toContain('CAPTURE FROM THE WORLD')
    expect(tool).toContain('Capture cannot start here right now.')
    const terrain = strings('src/store/useTerrain.ts')
    expect(terrain).toContain('Stop watching first: GO starts at your own avatar.')
    expect(terrain).toContain('Back to your live head first: GO starts at your own avatar.')
    expect(read('src/store/useTerrain.ts')).toMatch(/useToast\.getState\(\)\.show\(\{ label: 'GO', meta: why/)
    expect(strings('src/terrain/TerrainView.tsx')).toContain('Block tools')
    // The old pad's dim way back from a WALK MAIN leaves alone (SET EYE's TRY WALK): GO, as MAIN's own button.
    expect(read('src/hud/TouchControls.tsx')).toMatch(/terrain: 'GO' \}/)
  })

  it('sees the word in a string, a template and JSX text, and not in a comment or the ground\'s name', () => {
    expect(modeWordsInSource('a.tsx', "// TERRAIN\n/* TERRAIN */\nconst a = 'in TERRAIN'; const b = `go \${a} TERRAIN`; const c = 'Terrain dots'; const d = 'terrain'\nconst e = <p title=\"Far terrain\">TERRAIN {/* TERRAIN */}</p>"))
      .toEqual(['in TERRAIN', ' TERRAIN', 'TERRAIN'])
  })
})
