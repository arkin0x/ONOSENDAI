/**
 * wellKey.ts - what names a well and a chunk of its surface (WELL-BUILDING-SHEET.md rule 3; the spec draft
 * WELL-SURFACE-SPEC-DRAFT.md). Not used to send anything: the `?wellbuild=1` sandbox keeps its builds on this device,
 * keyed by the well id W and the cell (store/wellBuilds.ts). Publishing waits for the owner's ruling on the spec
 * section; these are here so the draft's test vectors come from the code that will use them.
 *
 * | Name | Value |
 * |---|---|
 * | W, a placed well | `placed:<C hex>:<cores>`: its C (the 64 hex digits of its coordinate and plane) and its cores; its owner left out, so the same well placed again in the same gibson with the same cores has the same builds |
 * | W, a wild well | `wild:<n>:<bx>,<by>,<bz>:<plane>:<member>`: DECK-0013's id, and 0 or 1 for a pair's member |
 * | L, the location key | the placed well's room key (height 12), or the wild well's own region key (height n), as spec §7.2 derives keys |
 * | the chunk key | SHA-256(UTF-8 `cyberspace:well-chunk` || L || UTF-8 W || face byte || column across, u16 big-endian || column down, u16 || shell byte) |
 * | the shell byte | shell mod 256: shell 0 is 0x00, and shell -1, the layers under the ground where shards' origins may be (k -32 to -1; owner, 2027-01-01), is 0xff |
 * | one column | its shell 0 and shell -1 chunks are asked for together, in one request (wellColumnLookups) |
 * | its `d` | SHA-256(the chunk key), lowercase hex: a door's room key is made public the same way |
 */

import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'

export const WELL_CHUNK_DOMAIN = 'cyberspace:well-chunk'

const enc = new TextEncoder()

/** W for a placed well: its C hex and its cores. */
export const placedWellId = (cHex: string, cores: number): string => `placed:${cHex.toLowerCase()}:${cores}`

/** W for a wild well: DECK-0013's id (`<n>:<bx>,<by>,<bz>:<plane>`) and the member. */
export const wildWellId = (deckId: string, member: 0 | 1): string => `wild:${deckId}:${member}`

/** The chunk key of one chunk of a well's surface: 32 bytes. */
export function wellChunkKey(L: Uint8Array, W: string, face: number, ci: number, cj: number, shell: number): Uint8Array {
  if (L.length !== 32) throw new Error('L is 32 bytes')
  if (!(face >= 0 && face < 6) || !(ci >= 0 && ci < 65536) || !(cj >= 0 && cj < 65536) || !(Number.isInteger(shell) && shell >= -1 && shell < 255)) throw new Error('chunk out of range')
  const dom = enc.encode(WELL_CHUNK_DOMAIN)
  const w = enc.encode(W)
  const msg = new Uint8Array(dom.length + 32 + w.length + 6)
  let o = 0
  msg.set(dom, o); o += dom.length
  msg.set(L, o); o += 32
  msg.set(w, o); o += w.length
  msg[o++] = face
  msg[o++] = ci >> 8; msg[o++] = ci & 255
  msg[o++] = cj >> 8; msg[o++] = cj & 255
  msg[o++] = shell & 255
  return sha256(msg)
}

/** The chunk's `d`: SHA-256 of its key, lowercase hex. */
export const wellChunkLookup = (key: Uint8Array): string => bytesToHex(sha256(key))

/**
 * The lookup ids of one column of a well's surface chunks, asked for together in one request: its surface chunk
 * (shell 0) and the chunk under it (shell -1), where the shards whose origins are under the ground are kept.
 */
export function wellColumnLookups(L: Uint8Array, W: string, face: number, ci: number, cj: number): [string, string] {
  return [wellChunkLookup(wellChunkKey(L, W, face, ci, cj, 0)), wellChunkLookup(wellChunkKey(L, W, face, ci, cj, -1))]
}
