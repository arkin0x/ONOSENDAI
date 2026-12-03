/**
 * audioVectors.test.ts: ONOSENDAI against DECK-0007's vectors
 * (cyberspace decks/kinds-vectors.json, `audio`): the item reads as the
 * DECK says, the file opens with its key and nonce to the very tone, the
 * hashes match, a bag vouches for the rumor, and the loudness at each
 * listener is the vectors' to twelve places. Copied in, so a change on
 * either side fails here.
 */

import { describe, expect, it } from 'vitest'
import { getEventHash } from 'nostr-tools/pure'
import { audioGain, audioItemOf, decryptAudioFile, fadeCap, fadeCapExact, fadeEndCap, fadeEndCapExact, fadeEndRadius, fadeRadius, placedStepGibsons, type Local } from '../audioItem'
import { sha256Hex } from '../blossom'
import { hexToBytes } from '../events'
import { innerAuthentic } from '../hidden'

const V = {
  "hider": "d6453e0ec7126a6c7e7d3732f8c836165fafadfdd1b661fee85bcf1066fd841c",
  "file_hex": "524946467400000057415645666d74201000000001000100401f0000803e00000200100064617461500000000000020d7a180d21b825ed25a6216519230e350122f477e894df87dae7d9c9ddb7e5c0f097fdb70a9216c21f31253a26bf22271b59109d0373f66beaefe020dbadd9c2dc02e491ee30fb60089314571e",
  "file_key": "87091e8d38c109c3a2a368d63b93d5417a1a30de23f209ca39f8bc5170a3d466",
  "file_nonce": "3d5f7fe8f35782320007781b",
  "ciphertext_hex": "a59037f2fa5c182d94f5655e8653f87ba3932bae1c6f84c0a3e587a44e3b481eb29173afec7af054ce9d4f1fb6ca03e81171e2c776ebe9490568a44d5c40d9ff6e37efa6b7582e21cafb0e826ddcbb856f8ab1814b406bbda08eb27d75e352b025ba39c0a77d9d92f5f2cc2b1de59a400c5cbc049b8550c5bddc91d0e9708911824507dacfab137256e1a526",
  "item": {
    "pubkey": "d6453e0ec7126a6c7e7d3732f8c836165fafadfdd1b661fee85bcf1066fd841c",
    "created_at": 1791800000,
    "kind": 1063,
    "content": "Listen by the altar.",
    "tags": [
      [
        "C",
        "c4924924924924924924920c53c81e9d260623340e5c3a75b6de6e4715cd1724"
      ],
      [
        "title",
        "Temple bell"
      ],
      [
        "url",
        "https://blossom.example/a4323aae800351931c1551c2f59f26e71aa7a33aaa662fcbaf96c949e129dda4"
      ],
      [
        "m",
        "audio/wav"
      ],
      [
        "x",
        "a4323aae800351931c1551c2f59f26e71aa7a33aaa662fcbaf96c949e129dda4"
      ],
      [
        "ox",
        "57c909abcba8c7d6bf2b1a13785f293ccc874473d143ea9209e8498b8182c982"
      ],
      [
        "size",
        "140"
      ],
      [
        "encryption-algorithm",
        "aes-gcm"
      ],
      [
        "decryption-key",
        "87091e8d38c109c3a2a368d63b93d5417a1a30de23f209ca39f8bc5170a3d466"
      ],
      [
        "decryption-nonce",
        "3d5f7fe8f35782320007781b"
      ],
      [
        "autoplay"
      ],
      [
        "retrigger",
        "once"
      ],
      [
        "fade",
        "6"
      ],
      [
        "fade-end",
        "14"
      ],
      [
        "walk"
      ],
      [
        "-"
      ]
    ],
    "id": "29d33e43d02f52bfb41f34818e9333e074c0decd748fb72bc914cd2d5e0edc47"
  },
  "gain": {
    "region_height": 5,
    "side": 32,
    "source": [
      10.5,
      16.5,
      16.5
    ],
    "fade": 6,
    "radius": 6,
    "fade_end": 14,
    "outer": 14,
    "samples": [
      {
        "listener": [
          10.5,
          16.5,
          16.5
        ],
        "gain": 1
      },
      {
        "listener": [
          16.5,
          16.5,
          16.5
        ],
        "gain": 1
      },
      {
        "listener": [
          20.5,
          16.5,
          16.5
        ],
        "gain": 0.314980262474
      },
      {
        "listener": [
          22.5,
          16.5,
          16.5
        ],
        "gain": 0.045328015953
      },
      {
        "listener": [
          24.5,
          16.5,
          16.5
        ],
        "gain": 0
      },
      {
        "listener": [
          0,
          16.5,
          16.5
        ],
        "gain": 0.223284417214
      },
      {
        "listener": [
          -1.5,
          16.5,
          16.5
        ],
        "gain": 0.045328015953
      },
      {
        "listener": [
          10.5,
          26.5,
          26.5
        ],
        "gain": 0
      },
      {
        "listener": [
          33,
          16.5,
          16.5
        ],
        "gain": 0
      }
    ],
    "no_fade_end": {
      "coordinate": [
        "1180591620717411303434",
        "1180591620717411303440",
        "1180591620717411303440"
      ],
      "step": 1,
      "outer": 7,
      "samples": [
        {
          "listener": [
            16.5,
            16.5,
            16.5
          ],
          "gain": 1
        },
        {
          "listener": [
            17,
            16.5,
            16.5
          ],
          "gain": 0.314980262474
        },
        {
          "listener": [
            17.5,
            16.5,
            16.5
          ],
          "gain": 0
        },
        {
          "listener": [
            20.5,
            16.5,
            16.5
          ],
          "gain": 0
        }
      ]
    },
    "capped": {
      "fade": 100,
      "fade_end": 100,
      "radius": 27,
      "outer": 29,
      "samples": [
        {
          "listener": [
            37.5,
            16.5,
            16.5
          ],
          "gain": 1,
          "unclamped_gain": 1
        },
        {
          "listener": [
            38,
            16.5,
            16.5
          ],
          "gain": 0.753395421149,
          "unclamped_gain": 1
        },
        {
          "listener": [
            39,
            16.5,
            16.5
          ],
          "gain": 0.045328015953,
          "unclamped_gain": 1
        },
        {
          "listener": [
            39.5,
            16.5,
            16.5
          ],
          "gain": 0,
          "unclamped_gain": 1
        },
        {
          "listener": [
            -16.5,
            16.5,
            16.5
          ],
          "gain": 1,
          "unclamped_gain": 1
        },
        {
          "listener": [
            -20,
            16.5,
            16.5
          ],
          "gain": 0,
          "unclamped_gain": 1
        },
        {
          "listener": [
            10.5,
            16.5,
            46
          ],
          "gain": 0,
          "unclamped_gain": 1
        }
      ]
    }
  },
  "caps": [
    {
      "height": 0,
      "fade_cap": "0",
      "fade_end_cap": "1"
    },
    {
      "height": 1,
      "fade_cap": "1",
      "fade_end_cap": "2"
    },
    {
      "height": 2,
      "fade_cap": "3",
      "fade_end_cap": "4"
    },
    {
      "height": 3,
      "fade_cap": "6",
      "fade_end_cap": "7"
    },
    {
      "height": 4,
      "fade_cap": "13",
      "fade_end_cap": "14"
    },
    {
      "height": 5,
      "fade_cap": "27",
      "fade_end_cap": "29"
    },
    {
      "height": 6,
      "fade_cap": "55",
      "fade_end_cap": "60"
    },
    {
      "height": 9,
      "fade_cap": "443",
      "fade_end_cap": "487"
    },
    {
      "height": 34,
      "fade_cap": "14878203147",
      "fade_end_cap": "16366023461"
    },
    {
      "height": 85,
      "fade_cap": "33502735074470165430294338",
      "fade_end_cap": "36853008581917181973323771"
    }
  ],
  "steps": [
    {
      "name": "an exact gibson: step 1",
      "coordinate": [
        "1180591620717411303434",
        "1180591620717411303440",
        "1180591620717411303440"
      ],
      "height": 5,
      "k": 0,
      "step": 1
    },
    {
      "name": "snapped to cells of 8: step 8",
      "coordinate": [
        "1180591620717411303468",
        "1180591620717411303444",
        "1180591620717411303428"
      ],
      "height": 6,
      "k": 3,
      "step": 8
    },
    {
      "name": "mixed axes, the centre of a cell of 8 on x and of 4 on y: step 1",
      "coordinate": [
        "1180591620717411303428",
        "1180591620717411303426",
        "1180591620717411303428"
      ],
      "height": 6,
      "k": 0,
      "step": 1
    },
    {
      "name": "placed on an exact gibson that is also the centre of a cell of 4 on every axis: reads 4, larger than placed",
      "coordinate": [
        "1180591620717411303430",
        "1180591620717411303426",
        "1180591620717411303434"
      ],
      "height": 6,
      "k": 2,
      "step": 4,
      "placed_k": 0
    },
    {
      "name": "the centre of a cell of 64, at height 3: never past the height, step 1",
      "coordinate": [
        "1180591620717411303456",
        "1180591620717411303456",
        "1180591620717411303456"
      ],
      "height": 3,
      "k": 0,
      "step": 1
    },
    {
      "name": "the same coordinate at height 6: step 64",
      "coordinate": [
        "1180591620717411303456",
        "1180591620717411303456",
        "1180591620717411303456"
      ],
      "height": 6,
      "k": 6,
      "step": 64
    }
  ]
} as const

describe('DECK-0007 vectors', () => {
  it('the item is a canonical rumor by the hider, with `-`, that reads as hidden audio', () => {
    const ev = V.item as unknown as { id: string; pubkey: string; created_at: number; kind: number; tags: string[][]; content: string }
    expect('sig' in ev).toBe(false)
    expect(getEventHash(ev)).toBe(ev.id)
    expect(innerAuthentic(ev, V.hider)).toBe(true)
    expect(ev.tags).toContainEqual(['-'])
    const a = audioItemOf(ev)!
    expect(a).not.toBeNull()
    expect(a.title).toBe('Temple bell')
    expect(a.about).toBe('Listen by the altar.')
    expect(a.mime).toBe('audio/wav')
    expect(a.autoplay).toBe(true)
    expect(a.loop).toBe(false)
    expect(a.retrigger).toBe('once')
    expect(a.fade).toBe(6)
    expect(a.fadeEnd).toBe(14)
    expect(a.walkOnly).toBe(true)
    expect(a.keyHex).toBe(V.file_key)
    expect(a.nonceHex).toBe(V.file_nonce)
  })

  it('the ciphertext is the one named, and opens to the tone the item names', async () => {
    const a = audioItemOf(V.item as never)!
    const cipher = hexToBytes(V.ciphertext_hex)
    expect(sha256Hex(cipher)).toBe(a.hash)
    expect(a.size).toBe(cipher.byteLength)
    const plain = await decryptAudioFile(cipher, a.keyHex, a.nonceHex)
    expect(plain && Buffer.from(plain).toString('hex')).toBe(V.file_hex)
    expect(sha256Hex(plain!)).toBe(a.originalHash)
  })

  it('gives the vectors\' loudness at every listener, with fade-end and without', () => {
    const src = V.gain.source as unknown as Local
    const r = fadeRadius(V.gain.fade, src, V.gain.region_height)
    expect(r).toBe(V.gain.radius)
    const cap = fadeEndCap(V.gain.region_height)
    const R = fadeEndRadius(V.gain.fade_end, r, 1, cap)
    expect(R).toBe(V.gain.outer)
    for (const s of V.gain.samples) expect(audioGain(src, s.listener as unknown as Local, r, R)).toBeCloseTo(s.gain, 12)
    // Without fade-end: the step read back from the coordinate the source would carry.
    const step = placedStepGibsons(positionOf(V.gain.no_fade_end.coordinate), V.gain.region_height)
    expect(step).toBe(V.gain.no_fade_end.step)
    const D = fadeEndRadius(undefined, r, step, cap)
    expect(D).toBe(V.gain.no_fade_end.outer)
    for (const s of V.gain.no_fade_end.samples) expect(audioGain(src, s.listener as unknown as Local, r, D)).toBeCloseTo(s.gain, 12)
  })

  it('gives the vectors\u2019 caps at every height, exactly, past 2^53 too (§4.1)', () => {
    expect(V.caps.length).toBeGreaterThanOrEqual(10)
    for (const c of V.caps) {
      expect(String(fadeCapExact(c.height))).toBe(c.fade_cap)
      expect(String(fadeEndCapExact(c.height))).toBe(c.fade_end_cap)
      if (c.height < 50) {
        expect(fadeCap(c.height)).toBe(Number(c.fade_cap))
        expect(fadeEndCap(c.height)).toBe(Number(c.fade_end_cap))
      }
    }
  })

  it('clamps a fade and a fade-end past their caps, as the vectors do (§4.1)', () => {
    const src = V.gain.source as unknown as Local
    const c = V.gain.capped
    const r = fadeRadius(c.fade, src, V.gain.region_height)
    expect(r).toBe(c.radius)
    const R = fadeEndRadius(c.fade_end, r, 1, fadeEndCap(V.gain.region_height))
    expect(R).toBe(c.outer)
    for (const s of c.samples) {
      expect(audioGain(src, s.listener as unknown as Local, r, R)).toBeCloseTo(s.gain, 12)
      // Unclamped (100, and one step past it): what a reader that did not clamp would wrongly hear.
      expect(audioGain(src, s.listener as unknown as Local, 100, 101)).toBeCloseTo(s.unclamped_gain, 12)
    }
  })

  it('reads the step back from a coordinate as the vectors do (§4.1)', () => {
    expect(V.steps.length).toBeGreaterThanOrEqual(6)
    for (const c of V.steps) expect(placedStepGibsons(positionOf(c.coordinate), c.height)).toBe(c.step)
  })
})

/** A vector's coordinate, decimal strings past 2^53, as a position. */
function positionOf(c: readonly string[]): { x: bigint; y: bigint; z: bigint } {
  return { x: BigInt(c[0]), y: BigInt(c[1]), z: BigInt(c[2]) }
}
