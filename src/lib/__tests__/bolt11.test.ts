/**
 * bolt11.test.ts - the amount and expiry of a Lightning invoice, read here.
 *
 * Vectors are the example invoices published in BOLT #11
 * (11-payment-encoding.md); fakeBolt11 covers amounts and expiries the spec lacks.
 */

import { describe, expect, it } from 'vitest'
import { Bolt11Error, checkBolt11, decodeBolt11, tryDecodeBolt11 } from '../bolt11'
import { fakeBolt11 } from '../../store/fixtures/fakeBolt11'

/** `pvjluez`, the spec examples' timestamp. */
const SPEC_TS = 1496314658

const DONATION_ANY_AMOUNT =
  'lnbc1pvjluezsp5zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zygspp5qqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqypqdpl2pkx2ctnv5sxxmmwwd5kgetjypeh2ursdae8g6twvus8g6rfwvs8qun0dfjkxaq9qrsgq357wnc5r2ueh7ck6q93dj32dlqnls087fxdwk8qakdyafkq3yap9us6v52vjjsrvywa6rt52cm9r9zqt8r2t7mlcwspyetp5h2tztugp9lfyql'
const COFFEE_2500U_ONE_MINUTE =
  'lnbc2500u1pvjluezsp5zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zygspp5qqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqypqdq5xysxxatsyp3k7enxv4jsxqzpu9qrsgquk0rl77nj30yxdy8j9vdx85fkpmdla2087ne0xh8nhedh8w27kyke0lp53ut353s06fv3qfegext0eh0ymjpf39tuven09sam30g4vgpfna3rh'
const LIST_20M_HASHED =
  'lnbc20m1pvjluezsp5zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zygspp5qqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqypqhp58yjmdan79s6qqdhdzgynm4zwqd5d7xmw5fk98klysy043l2ahrqs9qrsgq7ea976txfraylvgzuxs8kgcw23ezlrszfnh8r6qtfpr6cxga50aj6txm9rxrydzd06dfeawfk6swupvz4erwnyutnjq7x39ymw6j38gp7ynn44'
const TESTNET_20M =
  'lntb20m1pvjluezsp5zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zygshp58yjmdan79s6qqdhdzgynm4zwqd5d7xmw5fk98klysy043l2ahrqspp5qqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqypqfpp3x9et2e20v6pu37c5d9vax37wxq72un989qrsgqdj545axuxtnfemtpwkc45hx9d2ft7x04mt8q7y6t0k2dge9e7h8kpy9p34ytyslj3yu569aalz2xdk8xkd7ltxqld94u8h2esmsmacgpghe9k8'
const PICO_ONE_WEEK =
  'lnbc9678785340p1pwmna7lpp5gc3xfm08u9qy06djf8dfflhugl6p7lgza6dsjxq454gxhj9t7a0sd8dgfkx7cmtwd68yetpd5s9xar0wfjn5gpc8qhrsdfq24f5ggrxdaezqsnvda3kkum5wfjkzmfqf3jkgem9wgsyuctwdus9xgrcyqcjcgpzgfskx6eqf9hzqnteypzxz7fzypfhg6trddjhygrcyqezcgpzfysywmm5ypxxjemgw3hxjmn8yptk7untd9hxwg3q2d6xjcmtv4ezq7pqxgsxzmnyyqcjqmt0wfjjq6t5v4khxsp5zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zygsxqyjw5qcqp2rzjq0gxwkzc8w6323m55m4jyxcjwmy7stt9hwkwe2qxmy8zpsgg7jcuwz87fcqqeuqqqyqqqqlgqqqqn3qq9q9qrsgqrvgkpnmps664wgkp43l22qsgdw4ve24aca4nymnxddlnp8vh9v2sdxlu5ywdxefsfvm0fq3sesf08uf6q9a2ke0hc9j6z6wlxg5z5kqpu2v9wz'
const COFFEE_25M_UPPER =
  'LNBC25M1PVJLUEZPP5QQQSYQCYQ5RQWZQFQQQSYQCYQ5RQWZQFQQQSYQCYQ5RQWZQFQYPQDQ5VDHKVEN9V5SXYETPDEESSP5ZYG3ZYG3ZYG3ZYG3ZYG3ZYG3ZYG3ZYG3ZYG3ZYG3ZYG3ZYG3ZYGS9Q5SQQQQQQQQQQQQQQQQSGQ2A25DXL5HRNTDTN6ZVYDT7D66HYZSYHQS4WDYNAVYS42XGL6SGX9C4G7ME86A27T07MDTFRY458RTJR0V92CNMSWPSJSCGT2VCSE3SGPZ3UAPA'
const BAD_CHECKSUM =
  'lnbc2500u1pvjluezpp5qqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqypqdpquwpc4curk03c9wlrswe78q4eyqc7d8d0xqzpuyk0sg5g70me25alkluzd2x62aysf2pyy8edtjeevuv4p2d5p76r4zkmneet7uvyakky2zr4cusd45tftc9c5fh0nnqpnl2jfll544esqchsrnt'
const NO_SEPARATOR =
  'pvjluezpp5qqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqypqdpquwpc4curk03c9wlrswe78q4eyqc7d8d0xqzpuyk0sg5g70me25alkluzd2x62aysf2pyy8edtjeevuv4p2d5p76r4zkmneet7uvyakky2zr4cusd45tftc9c5fh0nnqpnl2jfll544esqchsrny'
const MIXED_CASE =
  'LNBC2500u1pvjluezpp5qqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqypqdpquwpc4curk03c9wlrswe78q4eyqc7d8d0xqzpuyk0sg5g70me25alkluzd2x62aysf2pyy8edtjeevuv4p2d5p76r4zkmneet7uvyakky2zr4cusd45tftc9c5fh0nnqpnl2jfll544esqchsrny'
const TOO_SHORT =
  'lnbc1pvjluezpp5qqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqypqdpl2pkx2ctnv5sxxmmwwd5kgetjypeh2ursdae8g6na6hlh'
const INVALID_MULTIPLIER =
  'lnbc2500x1pvjluezpp5qqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqypqdq5xysxxatsyp3k7enxv4jsxqzpusp5zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zygs9qrsgqrrzc4cvfue4zp3hggxp47ag7xnrlr8vgcmkjxk3j5jqethnumgkpqp23z9jclu3v0a7e0aruz366e9wqdykw6dxhdzcjjhldxq0w6wgqcnu43j'
const SUB_MSAT =
  'lnbc2500000001p1pvjluezpp5qqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqypqdq5xysxxatsyp3k7enxv4jsxqzpusp5zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zygs9qrsgq0lzc236j96a95uv0m3umg28gclm5lqxtqqwk32uuk4k6673k6n5kfvx3d2h8s295fad45fdhmusm8sjudfhlf6dcsxmfvkeywmjdkxcp99202x'

describe('decodeBolt11', () => {
  it.each([
    ['no amount, default expiry', DONATION_ANY_AMOUNT, 'bc', null, SPEC_TS, 3600],
    ['2500u, one minute', COFFEE_2500U_ONE_MINUTE, 'bc', 250_000_000, SPEC_TS, 60],
    ['20m', LIST_20M_HASHED, 'bc', 2_000_000_000, SPEC_TS, 3600],
    ['testnet 20m', TESTNET_20M, 'tb', 2_000_000_000, SPEC_TS, 3600],
    ['pico, one week', PICO_ONE_WEEK, 'bc', 967_878_534, 1572468703, 604800],
    ['upper case', COFFEE_25M_UPPER, 'bc', 2_500_000_000, SPEC_TS, 3600],
    ['lightning: prefix', `lightning:${COFFEE_2500U_ONE_MINUTE}`, 'bc', 250_000_000, SPEC_TS, 60],
  ] as const)('reads the spec example: %s', (_name, invoice, currency, msats, timestamp, expiry) => {
    expect(decodeBolt11(invoice)).toEqual({ currency, amountMsats: msats, timestamp, expiry, expiresAt: timestamp + expiry })
  })

  it.each([
    ['bad checksum', BAD_CHECKSUM],
    ['no separator', NO_SEPARATOR],
    ['mixed case', MIXED_CASE],
    ['too short', TOO_SHORT],
    ['invalid multiplier', INVALID_MULTIPLIER],
    ['sub-millisatoshi', SUB_MSAT],
    ['empty', ''],
    ['no data', 'lnbc'],
    ['not an invoice', 'lnbc-d1'],
  ])('refuses the spec\'s invalid example: %s', (_name, invoice) => {
    expect(() => decodeBolt11(invoice)).toThrow(Bolt11Error)
    expect(tryDecodeBolt11(invoice)).toBeNull()
  })

  it('refuses an unknown currency, a non-Lightning prefix and a leading zero', () => {
    expect(() => decodeBolt11(fakeBolt11(1000, SPEC_TS + 3600, 3600, 'lnxy'))).toThrow(Bolt11Error)
    expect(() => decodeBolt11(fakeBolt11(1000, SPEC_TS + 3600, 3600, 'bc'))).toThrow(Bolt11Error)
    expect(() => decodeBolt11(fakeBolt11(null, SPEC_TS + 3600, 3600, 'lnbc0'))).toThrow(Bolt11Error)
  })

  it.each([1, 999, 1000, 21_000, 62_001, 1_234_567, 2_000_000_000, 100_000_000_000])('round-trips %i msats', (msats) => {
    const inv = decodeBolt11(fakeBolt11(msats, 1_800_000_900, 900))
    expect(inv).toEqual({ currency: 'bc', amountMsats: msats, timestamp: 1_800_000_000, expiry: 900, expiresAt: 1_800_000_900 })
  })

  it('reads the regtest and signet prefixes', () => {
    expect(decodeBolt11(fakeBolt11(5000, SPEC_TS, 3600, 'lnbcrt')).currency).toBe('bcrt')
    expect(decodeBolt11(fakeBolt11(5000, SPEC_TS, 3600, 'lntbs')).currency).toBe('tbs')
  })
})

describe('checkBolt11', () => {
  const NOW = 1_800_000_000
  const ms = NOW * 1000
  it('takes one within the cap and what was stated', () => {
    const c = checkBolt11(fakeBolt11(21_000, NOW + 600), 21_000, 21_000, ms)
    expect(c.ok && c.decoded.amountMsats).toBe(21_000)
    expect(checkBolt11(fakeBolt11(20_000, NOW + 600), 21_000, null, ms).ok).toBe(true)
  })
  it('refuses no amount, over the cap, over what was stated, expired, unreadable', () => {
    expect(checkBolt11(fakeBolt11(null, NOW + 600), 21_000, null, ms)).toEqual({ ok: false, reason: 'no_amount' })
    expect(checkBolt11(DONATION_ANY_AMOUNT, 1e12, null, SPEC_TS * 1000)).toEqual({ ok: false, reason: 'no_amount' })
    // HOSAKA says 21 sats; the invoice asks for 210,000.
    expect(checkBolt11(fakeBolt11(210_000_000, NOW + 600), 21_000, 21_000, ms)).toEqual({ ok: false, reason: 'over_cap' })
    expect(checkBolt11(fakeBolt11(21_001, NOW + 600), 21_000, null, ms)).toEqual({ ok: false, reason: 'over_cap' })
    expect(checkBolt11(fakeBolt11(20_000, NOW + 600), 50_000, 10_000, ms)).toEqual({ ok: false, reason: 'over_stated' })
    expect(checkBolt11(fakeBolt11(21_000, NOW - 1), 21_000, null, ms)).toEqual({ ok: false, reason: 'expired' })
    expect(checkBolt11(fakeBolt11(21_000, NOW), 21_000, null, ms)).toEqual({ ok: false, reason: 'expired' })
    expect(checkBolt11(COFFEE_2500U_ONE_MINUTE, 250_000_000)).toEqual({ ok: false, reason: 'expired' })
    expect(checkBolt11('lnbc-d1', 21_000, null, ms)).toEqual({ ok: false, reason: 'unreadable' })
    expect(checkBolt11(BAD_CHECKSUM, 1e12, null, ms)).toEqual({ ok: false, reason: 'unreadable' })
  })
})
