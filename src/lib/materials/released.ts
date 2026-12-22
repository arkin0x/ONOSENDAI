/**
 * released.ts - whether there are materials on this page at all.
 *
 * On for everyone since 2026-12-22 (the owner). MATERIALS_RELEASED, one word, turns them off again, and OFF IS OFF: the
 * seven ids are then blocks this client has no kind for (lib/terrain/blocks.ts), drawn, lit, carried, named, surveyed and
 * placed back as any other unknown block is, so nothing anyone made is lost, and nothing of theirs is built, baked or
 * compiled. A material's recipe is not smashed then either: its blocks would go for nothing (blueprint/smashRun.ts). So
 * it is settled once, as the page loads, and never changes while it runs.
 *
 * A preview build or localhost (lib/blueprint/devGrant.ts previewHost) opened with `?materials=1`, which that device then
 * remembers until `?materials=0`, also gets blocks to try them with (materialGrant.ts). A preview shares your real bag, so
 * with the switch nothing the device does is published any more, and nothing real is spent.
 */

import { previewHost } from '../blueprint/devGrant'

export const MATERIALS_RELEASED: boolean = true

const KEY = 'onosendai:materials-grant'
/** The blocks worker has no address or storage to read the switch from: the page gives it this name (lib/terrain/makeBlocksClient.ts). */
export const MATERIALS_WORKER = 'materials'

function switchedHere(): boolean {
  try {
    if (!previewHost()) return false
    if (typeof document === 'undefined') return (globalThis as { name?: unknown }).name === MATERIALS_WORKER
    const asked = new URLSearchParams(location.search).get('materials')
    if (asked === '1') localStorage.setItem(KEY, '1')
    else if (asked === '0') localStorage.removeItem(KEY)
    return localStorage.getItem(KEY) === '1'
  } catch { return false }
}
const switched = switchedHere()
const on = MATERIALS_RELEASED || switched

/** Whether this preview was opened with the switch (never on production). */
export const materialsSwitched = (): boolean => switched

export const materialsOn = (): boolean => on
