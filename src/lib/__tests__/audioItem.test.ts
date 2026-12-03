/**
 * audioItem.test.ts: hidden audio's item (DECK-0007 §2): written, read back,
 * refused when it is not one, its file sealed and opened, and how loud it is
 * where the listener stands (§4).
 */

import { describe, expect, it } from 'vitest'
import {
  AUDIO_KIND, audioFileName, fadeAt, audioGain, audioInnerTemplate, audioItemOf, decryptAudioFile, encryptAudioFile, fadeRadius,
  fetchableUrl, inscribedRadius, regionBase, sourceLocal, titleFromFileName, type AudioItem, type Local,
  fadeEndRadius, fadeCap, fadeEndCap, isqrt, placedStepGibsons, fadeStartRange, fadeEndRange, clampWhole, typedWhole, fadeEndChosen, sphereTags, deployFadeEnd, placingSpheres,
} from '../audioItem'
import { positionHex } from '../events'
import { toneWav } from './audioFixture'

const at = { x: 90_000n, y: 4_000n, z: 71n }

const item: AudioItem = {
  title: 'Trickling water',
  about: 'from the east wall',
  url: 'https://blossom.test/' + 'ab'.repeat(32),
  mime: 'audio/mpeg',
  hash: 'ab'.repeat(32),
  originalHash: 'cd'.repeat(32),
  size: 1234,
  keyHex: 'ef'.repeat(32),
  nonceHex: '01'.repeat(12),
  autoplay: true,
  loop: true,
  retrigger: 'once',
  walkOnly: false,
}

const tag = (tags: string[][], name: string): string[] | undefined => tags.find((t) => t[0] === name)

describe('the item, written (DECK-0007 §2)', () => {
  it('is kind 1063 with NIP-94 file tags, NIP-17 encryption tags, its place and `-`', () => {
    const t = audioInnerTemplate(item, at, 0, 100)
    expect(t.kind).toBe(AUDIO_KIND)
    expect(t.content).toBe('from the east wall')
    expect(t.tags[0]).toEqual(['C', positionHex(at, 0)])
    expect(tag(t.tags, 'title')).toEqual(['title', 'Trickling water'])
    expect(tag(t.tags, 'url')).toEqual(['url', item.url])
    expect(tag(t.tags, 'm')).toEqual(['m', 'audio/mpeg'])
    expect(tag(t.tags, 'x')).toEqual(['x', item.hash])
    expect(tag(t.tags, 'ox')).toEqual(['ox', item.originalHash])
    expect(tag(t.tags, 'size')).toEqual(['size', '1234'])
    expect(tag(t.tags, 'encryption-algorithm')).toEqual(['encryption-algorithm', 'aes-gcm'])
    expect(tag(t.tags, 'decryption-key')).toEqual(['decryption-key', item.keyHex])
    expect(tag(t.tags, 'decryption-nonce')).toEqual(['decryption-nonce', item.nonceHex])
    expect(tag(t.tags, 'autoplay')).toEqual(['autoplay'])
    expect(tag(t.tags, 'loop')).toEqual(['loop'])
    expect(t.tags.filter((x) => x[0] === '-')).toEqual([['-']])
  })

  it('writes retrigger only on a one-shot, fade only when chosen, walk only when set', () => {
    const looped = audioInnerTemplate(item, at, 0, 1)
    expect(tag(looped.tags, 'retrigger')).toBeUndefined()
    expect(tag(looped.tags, 'fade')).toBeUndefined()
    expect(tag(looped.tags, 'walk')).toBeUndefined()
    const shot = audioInnerTemplate({ ...item, loop: false, retrigger: 'auto', fade: 12.7, walkOnly: true, autoplay: false }, at, 0, 1)
    expect(tag(shot.tags, 'loop')).toBeUndefined()
    expect(tag(shot.tags, 'autoplay')).toBeUndefined()
    expect(tag(shot.tags, 'retrigger')).toEqual(['retrigger', 'auto'])
    expect(tag(shot.tags, 'fade')).toEqual(['fade', '12'])
    expect(tag(shot.tags, 'walk')).toEqual(['walk'])
  })

  it('reads back as it was written', () => {
    const t = audioInnerTemplate(item, at, 0, 1)
    expect(audioItemOf(t)).toEqual(item)
    const shot = { ...item, loop: false, retrigger: 'auto' as const, fade: 40, walkOnly: true }
    expect(audioItemOf(audioInnerTemplate(shot, at, 0, 1))).toEqual(shot)
  })
})

describe('the item, read (DECK-0007 §2.2)', () => {
  const base = audioInnerTemplate(item, at, 0, 1)
  const without = (name: string): typeof base => ({ ...base, tags: base.tags.filter((t) => t[0] !== name) })
  const replaced = (name: string, value: string): typeof base => ({ ...base, tags: base.tags.map((t) => (t[0] === name ? [name, value] : t)) })

  it('is refused unless it is encrypted audio this client can fetch', () => {
    expect(audioItemOf({ ...base, kind: 1 })).toBeNull()
    expect(audioItemOf(without('encryption-algorithm'))).toBeNull()
    expect(audioItemOf(replaced('encryption-algorithm', 'chacha20'))).toBeNull()
    expect(audioItemOf(without('decryption-key'))).toBeNull()
    expect(audioItemOf(replaced('decryption-key', 'ef'.repeat(16)))).toBeNull()
    expect(audioItemOf(replaced('decryption-nonce', '01'.repeat(16)))).toBeNull()
    expect(audioItemOf(replaced('m', 'image/png'))).toBeNull()
    expect(audioItemOf(without('m'))).toBeNull()
    expect(audioItemOf(replaced('x', 'zz'))).toBeNull()
    expect(audioItemOf(without('url'))).toBeNull()
    expect(audioItemOf(replaced('url', 'http://blossom.test/a'))).toBeNull()
    expect(audioItemOf(replaced('url', 'javascript:alert(1)'))).toBeNull()
    // Only a blob by its hash: never another endpoint on the server, or on the finder's network.
    expect(audioItemOf(replaced('url', 'https://blossom.test/admin/delete?all=1'))).toBeNull()
    for (const host of ['192.168.1.1', '10.0.0.1', '127.0.0.1', '[::1]', '[fe80::1]', '2130706433', 'router.local', 'printer', 'nas.lan', 'box.internal', 'localhost']) {
      expect(audioItemOf(replaced('url', `https://${host}/${item.hash}`)), host).toBeNull()
    }
    for (const tail of ['?cmd=reboot', '#f', '?']) expect(audioItemOf(replaced('url', `${item.url}${tail}`)), tail).toBeNull()
    expect(audioItemOf(replaced('url', `https://user:pw@blossom.test/${item.hash}`))).toBeNull()
    expect(audioItemOf(replaced('url', `https://blossom.test/${item.hash}`))).not.toBeNull()
    expect(audioItemOf(replaced('url', `https://cdn.test/media/${item.hash}.mp3`))?.url).toBe(`https://cdn.test/media/${item.hash}.mp3`)
    expect(audioItemOf(replaced('url', `https://cdn.test/${item.hash}.toolongextension`))).toBeNull()
    expect(audioItemOf({ ...base, tags: 'nope' as unknown as string[][] })).toBeNull()
  })

  it('reads what is optional as absent, and a malformed fade or retrigger as the default', () => {
    expect(audioItemOf(without('ox'))?.originalHash).toBe('')
    expect(audioItemOf(without('size'))?.size).toBe(0)
    expect(audioItemOf(without('title'))?.title).toBe('audio')
    const shot = audioInnerTemplate({ ...item, loop: false, retrigger: 'auto' }, at, 0, 1)
    expect(audioItemOf({ ...shot, tags: shot.tags.map((t) => (t[0] === 'retrigger' ? ['retrigger', 'always'] : t)) })?.retrigger).toBe('once')
    for (const bad of ['-1', '01', '1.5', '1e3', '', '99999999999999999999']) {
      expect(audioItemOf({ ...base, tags: [...base.tags, ['fade', bad]] })?.fade).toBeUndefined()
    }
    expect(audioItemOf({ ...base, tags: [...base.tags, ['fade', '0']] })?.fade).toBe(0)
    // A looping item has no trigger to retrigger: its retrigger reads once.
    expect(audioItemOf({ ...base, tags: [...base.tags, ['retrigger', 'auto']] })?.retrigger).toBe('once')
  })

  it('fetches only over https (http to this machine only while developing, as tests run), and only by the hash', () => {
    const h = 'ab'.repeat(32)
    expect(fetchableUrl('https://cdn.example/x')).toBe(true)
    expect(fetchableUrl(`https://cdn.example/${h}`, h)).toBe(true)
    expect(fetchableUrl(`https://cdn.example/${h.toUpperCase()}.MP3`, h)).toBe(true)
    expect(fetchableUrl('https://cdn.example/x', h)).toBe(false)
    expect(fetchableUrl(`https://cdn.example/${h}/x`, h)).toBe(false)
    expect(import.meta.env.DEV).toBe(true)
    expect(fetchableUrl('http://localhost:3000/x')).toBe(true)
    expect(fetchableUrl('http://127.0.0.1/x')).toBe(true)
    expect(fetchableUrl('http://example.com/x')).toBe(false)
    expect(fetchableUrl('data:audio/mpeg;base64,AAAA')).toBe(false)
  })
})

describe('the file (DECK-0007 §2.1)', () => {
  it('seals with a fresh key and nonce, and opens with them only', async () => {
    const tone = toneWav()
    const a = await encryptAudioFile(tone)
    const b = await encryptAudioFile(tone)
    expect(a.keyHex).toMatch(/^[0-9a-f]{64}$/)
    expect(a.nonceHex).toMatch(/^[0-9a-f]{24}$/)
    expect(a.keyHex).not.toBe(b.keyHex)
    // AES-GCM: as long as the file plus its 16-byte tag.
    expect(a.cipher.byteLength).toBe(tone.byteLength + 16)
    expect(await decryptAudioFile(a.cipher, a.keyHex, a.nonceHex)).toEqual(tone)
    expect(await decryptAudioFile(a.cipher, b.keyHex, a.nonceHex)).toBeNull()
    expect(await decryptAudioFile(a.cipher, a.keyHex, b.nonceHex)).toBeNull()
    const tampered = a.cipher.slice()
    tampered[10] ^= 1
    expect(await decryptAudioFile(tampered, a.keyHex, a.nonceHex)).toBeNull()
  })

  it('downloads under its title and its type', () => {
    expect(audioFileName({ title: 'Temple / drone?', mime: 'audio/mpeg' })).toBe('Temple drone.mp3')
    expect(audioFileName({ title: '', mime: 'audio/x-unknown' })).toBe('audio.audio')
    expect(audioFileName({ title: 'water', mime: 'audio/ogg; codecs=opus' })).toBe('water.ogg')
    // Bidirectional controls cannot dress a file up as another type.
    expect(audioFileName({ title: 'song\u202eexe.', mime: 'audio/mpeg' })).toBe('song exe..mp3')
    expect(titleFromFileName('temple_drone  02.mp3')).toBe('temple drone 02')
  })
})

describe('how loud it is (DECK-0007 §4)', () => {
  const H = 6
  const side = 2 ** H

  it('places the source at its gibson centre in the region frame', () => {
    const base = regionBase(at, H)
    expect(base).toEqual({ x: (at.x >> 6n) << 6n, y: (at.y >> 6n) << 6n, z: (at.z >> 6n) << 6n })
    expect(sourceLocal(at, H)).toEqual([Number(at.x - base.x) + 0.5, Number(at.y - base.y) + 0.5, Number(at.z - base.z) + 0.5])
  })

  it('a sphere may reach past the nearest wall, up to its cap (owner, 2026-12-03); without a fade it is half the way to that wall', () => {
    const src: Local = [10.5, 32, 50]
    expect(inscribedRadius(src, side)).toBe(10.5)
    expect(fadeRadius(undefined, src, H)).toBe(5.25)
    expect(fadeRadius(4, src, H)).toBe(4)
    // Past the wall 10.5 away, and held at the cap, 55 at height 6.
    expect(fadeRadius(30, src, H)).toBe(30)
    expect(fadeRadius(500, src, H)).toBe(55)
    expect(fadeRadius(-3, src, H)).toBe(0)
  })

  it('is full inside the inner sphere, 0 at the outer sphere and beyond, and never rises between', () => {
    const src: Local = [32, 32, 32]
    const r = 8
    const R = 24
    expect(audioGain(src, [32, 32, 32], r, R)).toBe(1)
    expect(audioGain(src, [32 + 8, 32, 32], r, R)).toBe(1)
    expect(audioGain(src, [32 + 24, 32, 32], r, R)).toBe(0)
    expect(audioGain(src, [32 + 30, 32, 32], r, R)).toBe(0)
    expect(audioGain(src, [32, 32 - 1000, 32], r, R)).toBe(0)
    let last = 1
    for (let d = 0; d <= 30; d += 0.25) {
      const g = audioGain(src, [32 + d, 32, 32], r, R)
      expect(g).toBeGreaterThanOrEqual(0)
      expect(g).toBeLessThanOrEqual(last + 1e-12)
      last = g
    }
    // Just inside the outer sphere it is all but silent: no click as it stops.
    expect(audioGain(src, [32 + 23.9, 32, 32], r, R)).toBeLessThan(1e-4)
    // The same every way: only the distance counts.
    const d = 16 / Math.sqrt(3)
    expect(audioGain(src, [32 + d, 32 + d, 32 + d], r, R)).toBeCloseTo(audioGain(src, [32 + 16, 32, 32], r, R), 12)
  })

  it('sounds even: half way between the spheres is half as loud, -10 dB (Stevens), not the old -6 dB', () => {
    const src: Local = [0, 0, 0]
    const half = audioGain(src, [12, 0, 0], 8, 16)
    expect(half).toBeCloseTo(0.5 ** (5 / 3), 12)
    expect(20 * Math.log10(half)).toBeCloseTo(-10.03, 2)
    // Three quarters of the way: -30 dB, where a smoothstep on the amplitude was -16.5 dB.
    expect(20 * Math.log10(audioGain(src, [14, 0, 0], 8, 16))).toBeLessThan(-25)
  })

  it('the region does not cut it: a source 2 gibsons from a corner fills that corner, past the walls too (owner, 2026-11-29)', () => {
    // A height-6 region; the source 2 gibsons from the low corner on every axis.
    const src: Local = [2.5, 2.5, 2.5]
    const r = fadeRadius(undefined, src, H)
    expect(r).toBe(1.25)
    const R = fadeEndRadius(30, r, 1, fadeEndCap(H))
    expect(R).toBe(30)
    // The corner inside the region, sqrt(3) * 2.5 gibsons away: heard.
    const corner = audioGain(src, [0, 0, 0], r, R)
    expect(corner).toBeGreaterThan(0.5)
    expect(corner).toBeLessThan(1)
    // So is the far side of a wall, for a finder who walks out with the key.
    expect(audioGain(src, [-5, 2.5, 2.5], r, R)).toBeGreaterThan(0)
    expect(audioGain(src, [-50, 2.5, 2.5], r, R)).toBe(0)
  })

  it('the outer sphere: the hider\u2019s when it is larger than the inner, else the inner plus one step (old items too)', () => {
    expect(fadeEndRadius(30, 8, 4, 1000)).toBe(30)
    expect(fadeEndRadius(undefined, 8, 4, 1000)).toBe(12)
    expect(fadeEndRadius(8, 8, 4, 1000)).toBe(12)
    expect(fadeEndRadius(5, 8, 4, 1000)).toBe(12)
    expect(fadeEndRadius(undefined, 5.25, 1, 1000)).toBe(6.25)
    // Not clamped to the region: past its side is fine, up to the cap.
    expect(fadeEndRadius(900, 8, 4, 1000)).toBe(900)
  })

  it('the outer sphere is held at its cap (owner, 2026-12-03), the default too', () => {
    expect(fadeEndRadius(5000, 8, 4, 40)).toBe(40)
    expect(fadeEndRadius(40, 8, 4, 40)).toBe(40)
    // The automatic one step past the inner sphere is held as well.
    expect(fadeEndRadius(undefined, 30, 64, 40)).toBe(40)
  })

  it('the caps: FADE START half the region\u2019s space diagonal, rounded down, FADE END a tenth more, the same anywhere (owner, 2026-12-03)', () => {
    // isqrt is exact: the largest r with r * r <= n, at any size.
    for (const n of [0n, 1n, 2n, 3n, 4n, 15n, 16n, 17n, 3072n, (1n << 120n) + 12345n, 3n << 68n]) {
      const r = isqrt(n)
      expect(r * r <= n && (r + 1n) * (r + 1n) > n).toBe(true)
    }
    // floor(sqrt(3) * 2^(H-1)), then max(cap + 1, floor(11 cap / 10)).
    const caps = [[0, 0, 1], [1, 1, 2], [2, 3, 4], [3, 6, 7], [4, 13, 14], [5, 27, 29], [6, 55, 60], [9, 443, 487], [34, 14_878_203_147, 16_366_023_461]]
    for (const [h, start, end] of caps) {
      expect(fadeCap(h)).toBe(start)
      expect(fadeEndCap(h)).toBe(end)
      expect(fadeEndCap(h)).toBeGreaterThan(fadeCap(h))
    }
    // From the centre of the region, FADE START at its cap reaches all but a hair of every corner: the region is all but all full volume.
    const half = side / 2
    expect(Math.hypot(half, half, half) - fadeCap(H)).toBeLessThan(1)
    // And FADE END at its cap passes every corner from the centre, so the whole region hears it.
    expect(fadeEndCap(H)).toBeGreaterThan(Math.hypot(half, half, half))
    // Held whatever the hider wrote, wherever the source is.
    for (const src of [[32.5, 32.5, 32.5], [0.5, 32.5, 32.5], [0.5, 0.5, 0.5]] as Local[]) {
      expect(fadeRadius(1e9, src, H)).toBe(55)
      expect(fadeEndRadius(1e9, fadeRadius(1e9, src, H), 1, fadeEndCap(H))).toBe(60)
    }
  })

  it('one step is read back from where the item was placed: the cell its deploy snapped to', () => {
    const base = (1n << 70n)
    // Snapped at step 3 (cells of 8): the centre of its cell, 4 past the cell's corner on every axis.
    const snapped = { x: base + 8n * 5n + 4n, y: base + 8n * 2n + 4n, z: base + 4n }
    expect(placedStepGibsons(snapped, 6)).toBe(8)
    // Placed on an exact gibson: one gibson.
    expect(placedStepGibsons({ x: base + 10n, y: base + 16n, z: base + 16n }, 6)).toBe(1)
    // Never past the height.
    expect(placedStepGibsons({ x: base + 32n, y: base + 32n, z: base + 32n }, 3)).toBe(1)
    expect(placedStepGibsons({ x: base + 32n, y: base + 32n, z: base + 32n }, 6)).toBe(64)
  })
})

describe('reading and writing the outer sphere (fade-end)', () => {
  it('an old item without fade-end reads with none; the ears give it the inner sphere plus one step', () => {
    const ev = audioInnerTemplate({ ...item, fade: 6 }, at, 0, 1)
    const a = audioItemOf(ev)!
    expect(a.fade).toBe(6)
    expect(a.fadeEnd).toBeUndefined()
  })

  it('writes fade-end only when the hider chose it, and reads it back', () => {
    const t = audioInnerTemplate({ ...item, fade: 6, fadeEnd: 20 }, at, 0, 1)
    expect(t.tags).toContainEqual(['fade', '6'])
    expect(t.tags).toContainEqual(['fade-end', '20'])
    expect(audioItemOf(t)!.fadeEnd).toBe(20)
    const none = audioInnerTemplate({ ...item, fade: 6 }, at, 0, 1)
    expect(none.tags.some((x) => x[0] === 'fade-end')).toBe(false)
    expect(sphereTags({ fadeEnd: 7.2 })).toEqual([['fade-end', '8']])
  })

  it('reads a fade-end that is not a decimal integer as absent', () => {
    for (const v of ['-3', '1.5', '07', 'far']) {
      const t = audioInnerTemplate({ ...item, fade: 6 }, at, 0, 1)
      const ev = { ...t, tags: [...t.tags, ['fade-end', v]] }
      expect(audioItemOf(ev)!.fadeEnd).toBeUndefined()
    }
  })
})

describe('FADE END while placing: the STEP placed at, not the step read back', () => {
  const base = 1n << 70n
  // An exact gibson that happens to be the centre of a cell of 4 on every axis.
  const lucky = { x: base + 6n, y: base + 2n, z: base + 10n }
  const plain = { x: base + 6n, y: base + 2n, z: base + 11n }

  it('at STEP 2^0 the default is written out, so the ring does not jump with the cursor and readers hear what it showed', () => {
    expect(placedStepGibsons(lucky, 6)).toBe(4)
    expect(placedStepGibsons(plain, 6)).toBe(1)
    expect(placingSpheres({ fade: 1 }, lucky, 6, 0)).toEqual({ inner: 1, outer: 2 })
    expect(placingSpheres({ fade: 1 }, plain, 6, 0)).toEqual({ inner: 1, outer: 2 })
    expect(deployFadeEnd(undefined, 1, lucky, 6, 0)).toBe(2)
    // Whole gibsons, rounded up past an AUTO sphere.
    expect(deployFadeEnd(undefined, undefined, plain, 6, 0)).toBe(Math.ceil(fadeRadius(undefined, sourceLocal(plain, 6), 6) + 1))
  })

  it('snapped to a cell, the default is left to the reader, who reads back that very step', () => {
    const snapped = { x: base + 44n, y: base + 20n, z: base + 4n }
    expect(deployFadeEnd(undefined, 2, snapped, 6, 3)).toBeUndefined()
    expect(placingSpheres({ fade: 2 }, snapped, 6, 3)).toEqual({ inner: 2, outer: 10 })
    // A chosen one past FADE START is written as chosen; one not past it falls back to the default.
    expect(deployFadeEnd(30, 2, snapped, 6, 3)).toBe(30)
    expect(deployFadeEnd(2, 2, snapped, 6, 3)).toBeUndefined()
    expect(deployFadeEnd(2, 2, lucky, 6, 0)).toBe(3)
    // One past the cap (60 at height 6) is written at the cap.
    expect(deployFadeEnd(500, 2, snapped, 6, 3)).toBe(60)
    expect(placingSpheres({ fade: 2, fadeEnd: 500 }, snapped, 6, 3)).toEqual({ inner: 2, outer: 60 })
  })

  it('an automatic FADE END that would pass the cap is written at the cap rounded down, the whole number the bar shows', () => {
    // Snapped to the region's centre cell at height 6: one step is 64, so the
    // default (15.75 + 64) passes FADE END's cap, 60.
    const centre = { x: base + 32n, y: base + 32n, z: base + 32n }
    expect(placedStepGibsons(centre, 6)).toBe(64)
    expect(deployFadeEnd(undefined, undefined, centre, 6, 6)).toBe(60)
    expect(placingSpheres({}, centre, 6, 6)).toEqual({ inner: 15.75, outer: 60 })
    // FADE START at its cap (55) with no FADE END: the default passes the cap, so the cap is written.
    expect(deployFadeEnd(undefined, 55, centre, 6, 6)).toBe(60)
    // Under the cap it is still left to the reader.
    expect(deployFadeEnd(undefined, 2, { x: base + 44n, y: base + 20n, z: base + 4n }, 6, 3)).toBeUndefined()
  })
})

describe('the FADE START and FADE END steppers on the deploy bar (owner, 2026-11-29: "adjustable by units of one")', () => {
  it('FADE START runs from 1 to its cap, and stops one short of FADE END as shown', () => {
    expect(fadeStartRange(40, 1024)).toEqual({ min: 1, max: 40 })
    expect(fadeStartRange(40.5, 1024)).toEqual({ min: 1, max: 40 })
    // FADE END at 142: FADE START stops at 141, whatever the room.
    expect(fadeStartRange(4000, 142)).toEqual({ min: 1, max: 141 })
    // Shown rounded: an automatic FADE END of 8.75 reads 9, so FADE START stops at 8.
    expect(fadeStartRange(4000, 8.75)).toEqual({ min: 1, max: 8 })
    expect(fadeStartRange(0.5, 1024)).toBeNull()
  })

  it('FADE END runs from one past FADE START as shown to the cap, rounded down', () => {
    expect(fadeEndRange(64, 1024)).toEqual({ min: 65, max: 1024 })
    // An automatic FADE START of 7.45 reads 7: FADE END may come down to 8, still past the sphere.
    expect(fadeEndRange(7.45, 1024)).toEqual({ min: 8, max: 1024 })
    expect(fadeEndRange(7.75, 1024)).toEqual({ min: 9, max: 1024 })
    // The cap is never passed.
    expect(fadeEndRange(10, fadeEndCap(6))).toEqual({ min: 11, max: 60 })
    expect(fadeEndRange(0, 0.5)).toEqual({ min: 1, max: 1 })
  })

  it('one tap is one gibson, held inside the range: no powers of two', () => {
    const end = fadeEndRange(128, 8192)
    expect(clampWhole(140 + 1, end)).toBe(141)
    expect(clampWhole(129 - 1, end)).toBe(129)
    expect(clampWhole(141 - 1, end)).toBe(140)
    const start = fadeStartRange(4000, 142)!
    expect(clampWhole(64 + 1, start)).toBe(65)
    expect(clampWhole(141 + 1, start)).toBe(141)
    expect(clampWhole(1 - 1, start)).toBe(1)
  })

  it('a typed number is any whole number, held inside the range', () => {
    const end = fadeEndRange(64, 8192)
    expect(typedWhole('300', end)).toBe(300)
    expect(typedWhole('12', end)).toBe(65)
    expect(typedWhole('99999', end)).toBe(8192)
    expect(typedWhole(' 1 2 3 ', end)).toBe(123)
    expect(typedWhole('', end)).toBeNull()
  })

  it('FADE END is chosen only when it is past FADE START', () => {
    expect(fadeEndChosen(undefined, 4)).toBe(false)
    expect(fadeEndChosen(4, 4)).toBe(false)
    expect(fadeEndChosen(5, 4)).toBe(true)
    expect(fadeEndChosen(4.2, 4)).toBe(true)
  })
})

describe('the FADE START sphere a deploy writes', () => {
  it('a deploy writes it in whole gibsons, held at its cap wherever it lands (owner, 2026-12-03)', () => {
    expect(fadeAt(undefined, 6)).toBeUndefined()
    expect(fadeAt(4.7, 6)).toBe(4)
    // Past the nearest wall is fine now; the cap at height 6 is 55.
    expect(fadeAt(30, 6)).toBe(30)
    expect(fadeAt(500, 6)).toBe(55)
  })
})
