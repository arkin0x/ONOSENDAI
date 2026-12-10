/**
 * linkVectors.test.ts - CYBERSPACE_V2.md §2.6 links, `cyberspace:<hex>` and
 * `web+cyberspace:<hex>`, against the spec's own conformance file.
 *
 * The file is link-vectors.json at the root of arkin0x/cyberspace (added by
 * arkin0x/cyberspace#141, written by link-reference.py there, branch
 * cyberspace-links at f44427e), which is canonical; this copy is byte for byte
 * the same (sha256 below). To update it, regenerate it there and copy it here
 * unchanged. A vector this code disagrees with is a finding about one side
 * or the other, never a vector to edit.
 *
 * Every vector runs through parseCyberspaceLink (the View box, PASTE and the
 * text all read links with it), then through the /link handler exactly as a
 * browser hands it over (the link percent-encoded once into ?u=), and the
 * region a valid one names is checked axis by axis. Every word of the
 * cyberspace: namespace is never a link and is never drawn as one in text.
 */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { coordPlace, parseCyberspaceLink, prefixRegion } from '../coordRoute'
import { handlerLink, handlerTarget, hasCyberspaceLink, linkPieces } from '../cyberspaceLink'

const FILE = 'src/lib/__tests__/vectors/link-vectors.json'
const SHA256 = 'ff57e2bb33b5df853464d6976f2e1a7d5ac6419016f6f2615a2179b14d0de1a0'

interface Axis { min: string; max: string; height: number; size: string }
interface Vector {
  name: string
  input: string
  link: boolean
  scheme?: string
  body?: string
  valid: boolean
  hex?: string
  kind?: 'prefix' | 'full'
  canonical?: string
  region?: { plane: 0 | 1 | null; x: Axis; y: Axis; z: Axis }
}
interface Word { word: string; meets_rule: boolean }

const bytes = readFileSync(FILE)
const file = JSON.parse(bytes.toString('utf8')) as { vectors: Vector[]; words: Word[] }

describe('link-vectors.json (CYBERSPACE_V2.md §2.6)', () => {
  it('is the spec repository\'s file, byte for byte', () => {
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(SHA256)
    expect(file.vectors.length).toBeGreaterThan(50)
  })

  for (const v of file.vectors) {
    it(`${v.name}: ${JSON.stringify(v.input)}`, () => {
      const route = parseCyberspaceLink(v.input)
      if (!v.link) {
        expect(route).toBeNull()
        expect(handlerTarget(handlerLink(`?u=${encodeURIComponent(v.input)}`))).toBe('/')
        return
      }
      expect(route).not.toBeNull()
      // The browser puts the whole link, percent-encoded once, into the handler's %s.
      const target = handlerTarget(handlerLink(`?u=${encodeURIComponent(v.input)}`))
      if (!v.valid) {
        expect(route?.kind).toBe('invalid')
        expect(target).toBe('/')
        return
      }
      expect(route).toEqual({ kind: v.kind, hex: v.hex })
      expect(target).toBe(`/C/${v.hex}`)
      expect(v.canonical).toBe(`cyberspace:${v.hex}`)
      const hex = v.hex as string
      const r = v.region!
      if (v.kind === 'full') {
        const { position, plane } = coordPlace(hex)
        expect(plane).toBe(r.plane)
        for (const a of ['x', 'y', 'z'] as const) {
          expect(position[a].toString()).toBe(r[a].min)
          expect(r[a].height).toBe(0)
        }
      } else {
        const box = prefixRegion(hex)
        expect(r.plane).toBeNull()
        for (const a of ['x', 'y', 'z'] as const) {
          expect(box.base[a].toString(), a).toBe(r[a].min)
          expect(box.heights[a], a).toBe(r[a].height)
          expect((box.base[a] + (1n << BigInt(box.heights[a])) - 1n).toString(), a).toBe(r[a].max)
        }
      }
    })
  }

  it('a link as an implementation writes it is drawn as a link in text, and opens its hex', () => {
    for (const v of file.vectors.filter((x) => x.valid)) {
      expect(linkPieces(`see ${v.canonical} here`), v.name).toEqual([{ text: 'see ' }, { text: v.canonical, hex: v.hex }, { text: ' here' }])
    }
  })

  it('every word of the cyberspace: namespace meets the rule, is no link, and is never drawn as one', () => {
    expect(file.words.length).toBeGreaterThan(0)
    for (const w of file.words) {
      expect(w.meets_rule, w.word).toBe(true)
      expect(parseCyberspaceLink(w.word)?.kind, w.word).toBe('invalid')
      expect(hasCyberspaceLink(w.word), w.word).toBe(false)
      expect(hasCyberspaceLink(`the ${w.word} marker`), w.word).toBe(false)
    }
  })
})
