/**
 * noEmDash.test.ts - nothing a player can read has an em dash (the owner's writing rule). One check over the whole
 * app: every string, template and piece of JSX text in src/, the text CSS writes, and the page's own html. Comments
 * are left alone. It took the place of eight checks that each read a file or a few.
 *
 * What may stay is named below, each with its reason. One more anywhere fails.
 */
import { readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

const ROOT = join(__dirname, '..', '..', '..')
const DASH = String.fromCharCode(0x2014)
/** The dash itself, or a way of writing one: a cheap look before a file is parsed. */
const MAYBE = new RegExp(`${DASH}|\\\\u\\{?0*2014|\\\\2014|&mdash;|&#8212;|&#x2014;`, 'i')
const ENTITY = /&mdash;|&#8212;|&#x2014;/i

/** Every em dash that may stay: the file, the whole text it is in, how many times, and why. */
const ALLOWED: ReadonlyArray<{ file: string; text: string; times: number; why: string }> = [
  { file: 'src/hud/CloudPanel.tsx', text: DASH, times: 2, why: 'stands for no value: the cloud caps and the balance' },
  { file: 'src/hud/ProofPanel.tsx', text: DASH, times: 3, why: 'stands for no value: the mode, the work and the region' },
  { file: 'src/lib/nftLink.ts', text: '(^|[\\s\\u200b(\\[{<"\'\\u201c\\u2018*>|,;:\\u0060\\u2013\\u2014])', times: 1, why: 'a pattern that reads what a player wrote; never shown' },
  { file: 'index.html', text: `ONOSENDAI V2 ${DASH} Cyberspace Explorer`, times: 1, why: 'the browser tab, as it stood when this check was written' },
]

/** The texts with an em dash in a source file: its strings, templates and JSX text, as they come out, never its comments. */
export function dashesInSource(name: string, code: string): string[] {
  const found: string[] = []
  const visit = (n: ts.Node): void => {
    if (ts.isJsxText(n)) { if (n.text.includes(DASH) || ENTITY.test(n.text)) found.push(n.text.trim()) }
    else if (ts.isStringLiteralLike(n) || ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n)) { if (n.text.includes(DASH) || (n.parent && ts.isJsxAttribute(n.parent) && ENTITY.test(n.text)) || /\\u\{?0*2014/i.test(n.text)) found.push(n.text) }
    ts.forEachChild(n, visit)
  }
  visit(ts.createSourceFile(name, code, ts.ScriptTarget.Latest, true, name.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS))
  return found
}

/** The lines with an em dash in a stylesheet or a page, its comments out. */
export function dashesInText(text: string): string[] {
  return text.replace(/\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->/g, '').split('\n').filter((l) => MAYBE.test(l)).map((l) => l.replace(/<[^>]+>/g, '').trim())
}

function appFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory()
    ? (e.name === '__tests__' || (e.name === 'test' && dir === join(ROOT, 'src')) ? [] : appFiles(join(dir, e.name)))
    : /\.(tsx?|css)$/.test(e.name) && !/\.test\./.test(e.name) ? [join(dir, e.name)] : []))
}

describe('no em dash in what a player reads', () => {
  it('none in the app but those named here', () => {
    const files = [...appFiles(join(ROOT, 'src')), join(ROOT, 'index.html')]
    expect(files.length).toBeGreaterThan(500)
    const found: string[] = []
    for (const path of files) {
      const text = readFileSync(path, 'utf8')
      if (!MAYBE.test(text)) continue
      const file = relative(ROOT, path)
      for (const t of /\.tsx?$/.test(path) ? dashesInSource(path, text) : dashesInText(text)) found.push(`${file}: ${t}`)
    }
    expect(found.sort()).toEqual(ALLOWED.flatMap((a) => Array<string>(a.times).fill(`${a.file}: ${a.text}`)).sort())
  })

  it('sees one in a string, a template, JSX text, an attribute, an escape and CSS, and none in a comment', () => {
    const d = DASH
    expect(dashesInSource('a.tsx', `// a ${d} b\n/* c ${d} d */\nconst a = 'one ${d}'; const b = \`two ${d} \${a} three ${d}\`; const c = 'four \\u2014'\nconst e = <p title="five ${d}">six ${d} {/* seven ${d} */} eight &mdash;</p>`))
      .toEqual([`one ${d}`, `two ${d} `, ` three ${d}`, `four ${d}`, `five ${d}`, `six ${d}`, 'eight &mdash;'])
    expect(dashesInText(`/* a ${d} */ .x::before { content: "${d}"; }\n.y { content: "\\2014"; }\n<!-- ${d} --><title>a ${d} b</title>`)).toHaveLength(3)
  })
})
