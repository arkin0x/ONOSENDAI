/**
 * pictures.ts - small PNG, JPEG and WebP files by their parts, for tests of the pictures a blueprint's record holds
 * (lib/blueprint/pictureSize.ts): each says its width and height as a real one does, with no picture data after.
 */

const text = (s: string): number[] => [...s].map((c) => c.charCodeAt(0))
export const be32 = (n: number): number[] => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]
export const le24 = (n: number): number[] => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255]
const le32 = (n: number): number[] => [...le24(n), (n >>> 24) & 255]
const le16 = (n: number): number[] => [n & 255, (n >>> 8) & 255]

/** A PNG's chunk (its checksum left at zero). */
export const chunk = (kind: string, data: number[]): number[] => [...be32(data.length), ...text(kind), ...data, 0, 0, 0, 0]
export const png = (w: number, h: number, ...more: number[][]): number[] => [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...chunk('IHDR', [...be32(w), ...be32(h), 8, 6, 0, 0, 0]), ...more.flat(), ...chunk('IEND', [])]
/** A JPEG: its first part, any others, then its frame header. */
export const jpeg = (w: number, h: number, between: number[] = [], frame = 0xc0): number[] => [0xff, 0xd8, 0xff, 0xe0, 0, 16, ...text('JFIF'), 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, ...between, 0xff, frame, 0, 11, 8, h >> 8, h & 255, w >> 8, w & 255, 1, 1, 0x11, 0]

const part = (kind: string, data: number[]): number[] => [...text(kind), ...le32(data.length), ...data, ...(data.length & 1 ? [0] : [])]
export const vp8 = (w: number, h: number): number[] => part('VP8 ', [0, 0, 0, 0x9d, 0x01, 0x2a, ...le16(w), ...le16(h)])
export const vp8l = (w: number, h: number): number[] => part('VP8L', [0x2f, ...le32(((w - 1) | ((h - 1) << 14)) >>> 0)])
export const vp8x = (w: number, h: number): number[] => part('VP8X', [0, 0, 0, 0, ...le24(w - 1), ...le24(h - 1)])
export const anmf = (w: number, h: number, picture: number[]): number[] => part('ANMF', [...le24(0), ...le24(0), ...le24(w - 1), ...le24(h - 1), ...le24(100), 0, ...picture])
export const riff = (...parts: number[][]): number[] => { const data = [...text('WEBP'), ...parts.flat()]; return [...text('RIFF'), ...le32(data.length), ...data] }

export const uriOf = (bytes: number[], kind = 'png'): string => `data:image/${kind};base64,${btoa(String.fromCharCode(...bytes))}`

/** A prize's picture as the app makes one, 256 a side. */
export const PIC = uriOf(png(256, 256))
