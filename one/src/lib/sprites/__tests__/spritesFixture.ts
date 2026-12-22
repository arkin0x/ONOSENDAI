/**
 * spritesFixture.ts: what the sprites tests share.
 *
 * The DECK-0011 vectors, copied from the cyberspace spec (decks/sprites-vectors.json
 * of draft PR #155, commit c918144, Currents, written by decks/sprites-reference.py),
 * and the real Bitcoin blocks 970,400 to 970,619 they were written from: the
 * hashes and header times of DECK-0008's vectors, as sno-core vendors them
 * (the same blocks, byte for byte, as the spec's decks/seeds-vectors.json).
 */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { vectorBlocks, clampTimes } from '../../__tests__/seedsFixture'
import type { SpriteBlocks } from '../engine'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const spriteVectors: any = JSON.parse(readFileSync(join(process.cwd(), 'src/lib/sprites/__fixtures__/sprites-vectors.json'), 'utf8'))

/** Every sprite of the vectors, by id: four residents (3 blue, 3 pale, 4 blue, 4 pale), then seven travellers (10 to 15, and a blue 10). */
export const MOVERS: { id: string; class: number }[] = [...spriteVectors.sprites, ...spriteVectors.travellers]

export const blockHashes = vectorBlocks()
export const headerTimes = clampTimes()
/** The lowest height with a whole median-time-past window in the vectors' blocks. */
export const MTP_FLOOR = Math.min(...headerTimes.keys()) + 10

export const time = (h: number): number | undefined => headerTimes.get(h)
export const hash = (h: number): string | undefined => blockHashes.get(h)

/** The vectors' blocks as a SpriteBlocks at a clock height, with every `want` recorded. */
export function fixtureBlocks(clock: number | null, opts: { drop?: number[] } = {}): SpriteBlocks & { wanted: number[][]; setClock(c: number | null): void; bump(): void } {
  const drop = new Set(opts.drop ?? [])
  let c = clock
  let version = 1
  const wanted: number[][] = []
  return {
    wanted,
    clock: () => c,
    time: (h) => (drop.has(h) ? undefined : headerTimes.get(h)),
    hash: (h) => (drop.has(h) ? undefined : blockHashes.get(h)),
    version: () => version,
    want: (heights) => { wanted.push(heights) },
    setClock(next) { c = next; version++ },
    bump() { version++ },
  }
}
