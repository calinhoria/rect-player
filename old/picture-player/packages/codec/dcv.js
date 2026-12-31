/**
 * DCV decoder for Zepp OS watches (format: docs/FORMAT.md, encoder: encoder/).
 * No imports: the same file runs on the watch, in Node, in QuickJS and in the preview page.
 *
 * The picture is kept in memory as the bytes of a complete, uncompressed palette PNG, so "output" is one write of a
 * ready slice. The encoder supplies the PNG checksums.
 *
 * The hot loop is written for QuickJS (the watch's interpreter), where every operation costs and a file byte does not:
 * the stream is plain 16-bit words, one per block for the common cases, with nothing to unpack. Everything stays a
 * 32-bit integer (no doubles), typed arrays are locals, and long runs of moved blocks are one set of native copies.
 */
export const MAGIC = 0x32564344 // 'DCV2'
export const HEAD = 64
export const KEY = 387 // words a key frame starts with: palette, its CRC, number of tiles; then 8 words per tile
export const PRE = 828 // PNG bytes before the rows
export const POST = 20 // checksums + IEND

// A block is one word: blocks to skip before it (5 bits) << 11 | code. Codes:
export const SPLIT = 1296 // below: four 4x4 blocks, base 6: 0 skip, 1 copy, 2 fill, 3 two colours, 4 four colours, 5 tile
export const FILL = 1300 // + colour
export const TWO = 1590 // two colours, doubled 4x4 pattern
export const FAR = 1598 // next word: more blocks to skip
export const END = 1599 // nothing more in this frame
export const COPY = 1600 // + blocks - 1; next word: where from
export const AGAIN = 1800 // + blocks - 1; from the same direction as the last copy

// 4 pixels as one word: mask nibble -> 0xFF bytes; NIB2: every bit doubled (8 pixels = low word, high word)
const NIB = new Int32Array(16)
const LO2 = new Int32Array(16)
const HI2 = new Int32Array(16)
const REP = new Int32Array(256) // a colour four times
for (let n = 0; n < 16; n++) {
  NIB[n] = (n & 1 ? 0xff : 0) | (n & 2 ? 0xff00 : 0) | (n & 4 ? 0xff0000 : 0) | (n & 8 ? 0xff000000 : 0)
  LO2[n] = (n & 1 ? 0xffff : 0) | (n & 2 ? 0xffff0000 : 0)
  HI2[n] = (n & 4 ? 0xffff : 0) | (n & 8 ? 0xffff0000 : 0)
}
for (let n = 0; n < 256; n++) REP[n] = n | (n << 8) | (n << 16) | (n << 24)
// split code -> four 3-bit block types
const SUB = new Uint16Array(SPLIT)
for (let i = 0; i < SPLIT; i++) SUB[i] = (i % 6) | (((i / 6) | 0) % 6 << 3) | (((i / 36) | 0) % 6 << 6) | (((i / 216) | 0) << 9)

/** Read the first HEAD bytes of the file, then parseHeader() wants headerSize() bytes in an own ArrayBuffer (offset 0). */
export function headerSize(u8) {
  const h = new Uint32Array(u8.buffer.slice(u8.byteOffset, u8.byteOffset + HEAD))
  if (h[0] !== MAGIC) throw new Error('not a DCV file')
  return h[6]
}

/** Frames per second, from the header as 16-bit words. Field 5 has a digit more; older files leave it 0. */
export const rate = (h16) => (h16[5] ? h16[5] / 1000 : h16[4] / 100)

export function parseHeader(buf) {
  const u32 = new Uint32Array(buf)
  const u16 = new Uint16Array(buf)
  if (u32[0] !== MAGIC) throw new Error('not a DCV file')
  const v = {
    S: u16[2], H: u16[3], fps: rate(u16), n: u32[3],
    audioAt: u32[4], audioLen: u32[5], dataAt: u32[6], segs: u16[14],
    audioFrame: u16[16], audioFrameUs: u16[17] * 10, w: u16[18], h: u16[19], maxFrame: u32[10], 
    thumbAt: u32[12], thumbLen: u32[13], titleAt: u32[14], titleLen: u32[15],
  }
  let p = HEAD
  v.segStart = u32.subarray(p >> 2, (p >> 2) + v.segs) // key frames
  p += v.segs * 4
  v.offs = u32.subarray(p >> 2, (p >> 2) + v.n + 1)
  return v
}

function crc32(b, a, e) {
  let c = -1
  for (let i = a; i < e; i++) {
    c ^= b[i]
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1
  }
  return ~c
}
function be32(b, p, x) { b[p] = x >>> 24; b[p + 1] = x >>> 16; b[p + 2] = x >>> 8; b[p + 3] = x }
function str(b, p, s) { for (let i = 0; i < s.length; i++) b[p + i] = s.charCodeAt(i) }

/** Head of the watch's own picture format, a palette TGA (what zeus turns every PNG of an app into): rows of `line` bytes, `width` of them visible. */
export function tga(b, at, line, width, height) {
  b[at] = 46; b[at + 1] = 1; b[at + 2] = 1; b[at + 6] = 1; b[at + 7] = 32
  b[at + 12] = line; b[at + 13] = line >> 8; b[at + 14] = height; b[at + 15] = height >> 8; b[at + 16] = 8; b[at + 17] = 32
  str(b, at + 18, 'SOMH')
  b[at + 22] = width; b[at + 23] = width >> 8; b[at + 26] = 1
}

/**
 * native: make the watch's own picture format in place of a PNG. turned: make every picture turned a quarter clockwise
 * (always in the watch's own format).
 */
export function createDecoder(v, native, turned) {
  if (turned) return createTurned(v)
  const S = v.S, H = v.H, size = S * H
  const mbw = S >> 3, mbh = H >> 3
  // [reference picture][head][rows][checksums, IEND]
  const pre = native ? 1088 : PRE
  const mem = new ArrayBuffer(size + pre + size + POST)
  const b = new Uint8Array(mem)
  const h16 = new Uint16Array(mem)
  const w32 = new Int32Array(mem)
  // a TGA has no filter bytes: it starts one byte late, which puts them behind the visible width of every row
  const at = native ? size + 1 : size, rows = size + pre, tail = rows + size
  if (native) {
    tga(b, at, S, S - 1, H)
  } else {
  b[at] = 0x89; str(b, at + 1, 'PNG\r\n\x1a\n')
  be32(b, at + 8, 13); str(b, at + 12, 'IHDR')
  be32(b, at + 16, S - 1); be32(b, at + 20, H)
  b[at + 24] = 8; b[at + 25] = 3
  be32(b, at + 29, crc32(b, at + 12, at + 29))
  be32(b, at + 33, 768); str(b, at + 37, 'PLTE')
  be32(b, at + 813, size + 11); str(b, at + 817, 'IDAT')
  b[at + 821] = 0x78; b[at + 822] = 1; b[at + 823] = 1
  b[at + 824] = size; b[at + 825] = size >> 8; b[at + 826] = ~size; b[at + 827] = ~size >> 8
  str(b, tail + 12, 'IEND')
  be32(b, tail + 16, 0xae426082)
  }
  const edge = new Uint8Array(mbh) // block rows whose PNG filter bytes were overwritten
  const S4 = S >> 2

  const tiles = new Int32Array(1024 * 4), tiles16 = new Uint16Array(tiles.buffer), pal16 = new Uint16Array(386), pal8 = new Uint8Array(pal16.buffer)

  function setScene(W, p) {
    pal16.set(W.subarray(p, p + 386))
    if (native) for (let i = 0, q = at + 64; i < 768; i += 3, q += 4) { b[q] = pal8[i]; b[q + 1] = pal8[i + 1]; b[q + 2] = pal8[i + 2]; b[q + 3] = 255 }
    else b.set(pal8, at + 41)
    const n = W[p + 386]
    tiles16.set(W.subarray(p + KEY, p + KEY + n * 8))
    b.fill(0, 0, size)
    b.fill(0, rows, tail)
    return p + KEY + n * 8
  }

  // W: the file as 16-bit words, p: first word of the block data
  function blocks(W, p) {
    const u = b, w = w32, s = S, s2 = S4 * 2, s1 = S4, s3 = S4 * 3, s4 = S, cols = mbw, nib = NIB, rep = REP, tl = tiles, sub = SUB, e = edge
    let mx = 0, my = 0, way = 0
    for (;;) {
      let op = W[p++]
      if (op > 2047) {
        mx += op >> 11
        op &= 2047
        while (mx >= cols) { mx -= cols; my++ }
      }
      const off = my * 8 * s + mx * 8
      if (op < 1296) {
        if (mx === 0) e[my] = 1
        let types = sub[op], i = (off + rows) >> 2, o = off
        for (let k = 0; k < 4; k++) {
          const ty = types & 7
          if (ty === 0) {
          } else if (ty === 1) {
            const from = o + W[p++] - 32768
            let j = from >> 2
            const sh = (from & 3) * 8
            if (sh === 0) {
              w[i] = w[j]; w[i + s1] = w[j + s1]; w[i + s2] = w[j + s2]; w[i + s3] = w[j + s3]
            } else {
              const up = 32 - sh
              w[i] = (w[j] >>> sh) | (w[j + 1] << up); j += s1
              w[i + s1] = (w[j] >>> sh) | (w[j + 1] << up); j += s1
              w[i + s2] = (w[j] >>> sh) | (w[j + 1] << up); j += s1
              w[i + s3] = (w[j] >>> sh) | (w[j + 1] << up)
            }
          } else if (ty === 5) {
            const m = W[p++]
            w[i] = tl[m]; w[i + s1] = tl[m + 1]; w[i + s2] = tl[m + 2]; w[i + s3] = tl[m + 3]
          } else if (ty === 2) {
            const a = rep[W[p++]]
            w[i] = a; w[i + s1] = a; w[i + s2] = a; w[i + s3] = a
          } else if (ty === 3) {
            const c = W[p], m = W[p + 1], a = rep[c & 255], z = rep[c >> 8]
            p += 2
            w[i] = a ^ (z & nib[m & 15]); w[i + s1] = a ^ (z & nib[(m >> 4) & 15])
            w[i + s2] = a ^ (z & nib[(m >> 8) & 15]); w[i + s3] = a ^ (z & nib[m >> 12])
          } else {
            const c = W[p], d = W[p + 1], l = W[p + 2], h = W[p + 3], n = l & h
            const a = rep[c & 255], x = rep[c >> 8], y = rep[d & 255], z = rep[d >> 8]
            p += 4
            w[i] = a ^ (x & nib[l & 15]) ^ (y & nib[h & 15]) ^ (z & nib[n & 15])
            w[i + s1] = a ^ (x & nib[(l >> 4) & 15]) ^ (y & nib[(h >> 4) & 15]) ^ (z & nib[(n >> 4) & 15])
            w[i + s2] = a ^ (x & nib[(l >> 8) & 15]) ^ (y & nib[(h >> 8) & 15]) ^ (z & nib[(n >> 8) & 15])
            w[i + s3] = a ^ (x & nib[l >> 12]) ^ (y & nib[h >> 12]) ^ (z & nib[n >> 12])
          }
          types >>= 3
          if (k === 1) { i += s4 - 1; o += 4 * s - 4 } else { i++; o += 4 }
        }
      } else if (op >= COPY) {
        if (mx === 0) e[my] = 1
        let n = op - AGAIN
        if (n < 0) { n = op - COPY; way = W[p++] - 32768 }
        mx += n
        let from = off + way, to = off + rows, len = n * 8 + 8
        for (let k = 0; k < 8; k++) { u.copyWithin(to, from, from + len); from += s; to += s }
      } else if (op < TWO) {
        if (mx === 0) e[my] = 1
        const a = rep[op - FILL]
        let i = (off + rows) >> 2
        for (let k = 0; k < 4; k++) { w[i] = a; w[i + 1] = a; w[i + s1] = a; w[i + s1 + 1] = a; i += s2 }
      } else if (op === TWO) {
        if (mx === 0) e[my] = 1
        const c = W[p], a = rep[c & 255], z = rep[c >> 8]
        let m = W[p + 1], i = (off + rows) >> 2
        p += 2
        for (let k = 0; k < 4; k++) {
          const l = a ^ (z & LO2[m & 15]), h = a ^ (z & HI2[m & 15])
          w[i] = l; w[i + 1] = h; w[i + s1] = l; w[i + s1 + 1] = h
          i += s2; m >>= 4
        }
      } else if (op === END) return
      else { // FAR
        mx += W[p++]
        while (mx >= cols) { mx -= cols; my++ }
        continue
      }
      if (++mx === cols) { mx = 0; my++ }
    }
  }

  return {
    buffer: mem, bytes: b, fileAt: at, fileLen: native ? 1088 + size : PRE + size + POST, rows, size,
    /**
     * Decode the next frame (in order, starting at any key frame). W = Uint16Array over file data, p = index of the
     * frame's first word. Returns false if the picture is the same as before. The PNG file is
     * buffer[fileAt, fileAt + fileLen) until the next call.
     */
    decode(W, p) {
      const flags = W[p++]
      if (flags & 1) p = setScene(W, p)
      if (flags & 2) return false
      h16[tail >> 1] = W[p]; h16[(tail >> 1) + 1] = W[p + 1]; h16[(tail >> 1) + 2] = W[p + 2]; h16[(tail >> 1) + 3] = W[p + 3]
      blocks(W, p + 4)
      for (let r = 0; r < mbh; r++) {
        if (!edge[r]) continue
        edge[r] = 0
        let q = rows + r * 8 * S
        b[q] = 0; b[q += S] = 0; b[q += S] = 0; b[q += S] = 0; b[q += S] = 0; b[q += S] = 0; b[q += S] = 0; b[q + S] = 0
      }
      b[rows] = 0
      b.copyWithin(0, rows, tail) // becomes the reference picture
      if (native) b[rows] = 255 // in the TGA this byte is the opacity of the last colour
      return true
    },
  }
}

// ─── turned pictures ───
// 16 pattern bits of a 4x4 block turned a quarter clockwise: TA for the low byte, TB for the high one
const TA = new Uint16Array(256), TB = new Uint16Array(256)
for (let n = 0; n < 256; n++) for (let i = 0; i < 8; i++) if ((n >> i) & 1) {
  const r = i >> 2, c = i & 3
  TA[n] |= 1 << (c * 4 + 3 - r)
  TB[n] |= 1 << (c * 4 + 1 - r)
}

/**
 * The same stream, every block written straight to its turned place: point (x, y) goes to column H - 1 - y of row x.
 * Turning a finished picture would touch every pixel and cost several times what a frame may take; this costs about a
 * seventh more than decoding upright. A loop of its own, so that the upright one pays nothing for it.
 */
function createTurned(v) {
  const S = v.S, H = v.H, T = (H + 15) & ~15, size = T * S, cols = S >> 3 // rows of the format are multiples of 16 bytes
  const at = size, rows = size + 1088, tail = rows + size
  const mem = new ArrayBuffer(tail + 8), b = new Uint8Array(mem), w32 = new Int32Array(mem) // [reference picture][head][rows]
  tga(b, at, T, H, S)
  const tiles = new Int32Array(1024 * 4), tiles8 = new Uint8Array(tiles.buffer), pal16 = new Uint16Array(386), pal8 = new Uint8Array(pal16.buffer)

  function setScene(W, p) {
    pal16.set(W.subarray(p, p + 386))
    for (let i = 0, q = at + 64; i < 768; i += 3, q += 4) { b[q] = pal8[i]; b[q + 1] = pal8[i + 1]; b[q + 2] = pal8[i + 2]; b[q + 3] = 255 }
    const n = W[p + 386]
    p += KEY
    for (let q = 0; q < n * 16; q += 16) for (let r = 3; r >= 0; r--) {
      const l = W[p++], h = W[p++]
      tiles8[q + r] = l; tiles8[q + r + 4] = l >> 8; tiles8[q + r + 8] = h; tiles8[q + r + 12] = h >> 8
    }
    b.fill(0, 0, size)
    b.fill(0, rows, tail)
    return p
  }

  function blocks(W, p) {
    const u = b, w = w32, s = S, t = T, s1 = T >> 2, s2 = s1 * 2, s3 = s1 * 3, nib = NIB, rep = REP, tl = tiles, sub = SUB, ta = TA, tb = TB
    const first = rows, low = H - 8, low4 = H - 4
    let mx = 0, my = 0, way = 0
    for (;;) {
      let op = W[p++]
      if (op > 2047) {
        mx += op >> 11
        op &= 2047
        while (mx >= cols) { mx -= cols; my++ }
      }
      const base = (first + mx * 8 * t + low - my * 8) >> 2
      if (op < 1296) {
        // the parts keep their order in the stream: the upper left one is now the upper right one
        let types = sub[op], i = base + 1, o = my * 8 * s + mx * 8
        for (let k = 0; k < 4; k++) {
          const ty = types & 7
          if (ty === 0) {
          } else if (ty === 1) {
            const from = o + W[p++] - 32768, y = (from / s) | 0, q = (from - y * s) * t + low4 - y
            let j = q >> 2
            const sh = (q & 3) * 8
            if (sh === 0) {
              w[i] = w[j]; w[i + s1] = w[j + s1]; w[i + s2] = w[j + s2]; w[i + s3] = w[j + s3]
            } else {
              const up = 32 - sh
              w[i] = (w[j] >>> sh) | (w[j + 1] << up); j += s1
              w[i + s1] = (w[j] >>> sh) | (w[j + 1] << up); j += s1
              w[i + s2] = (w[j] >>> sh) | (w[j + 1] << up); j += s1
              w[i + s3] = (w[j] >>> sh) | (w[j + 1] << up)
            }
          } else if (ty === 5) {
            const m = W[p++]
            w[i] = tl[m]; w[i + s1] = tl[m + 1]; w[i + s2] = tl[m + 2]; w[i + s3] = tl[m + 3]
          } else if (ty === 2) {
            const a = rep[W[p++]]
            w[i] = a; w[i + s1] = a; w[i + s2] = a; w[i + s3] = a
          } else if (ty === 3) {
            const c = W[p], g = W[p + 1], m = ta[g & 255] | tb[g >> 8], a = rep[c & 255], z = rep[c >> 8]
            p += 2
            w[i] = a ^ (z & nib[m & 15]); w[i + s1] = a ^ (z & nib[(m >> 4) & 15])
            w[i + s2] = a ^ (z & nib[(m >> 8) & 15]); w[i + s3] = a ^ (z & nib[m >> 12])
          } else {
            const c = W[p], d = W[p + 1], g = W[p + 2], f = W[p + 3]
            const l = ta[g & 255] | tb[g >> 8], h = ta[f & 255] | tb[f >> 8], n = l & h
            const a = rep[c & 255], x = rep[c >> 8], y = rep[d & 255], z = rep[d >> 8]
            p += 4
            w[i] = a ^ (x & nib[l & 15]) ^ (y & nib[h & 15]) ^ (z & nib[n & 15])
            w[i + s1] = a ^ (x & nib[(l >> 4) & 15]) ^ (y & nib[(h >> 4) & 15]) ^ (z & nib[(n >> 4) & 15])
            w[i + s2] = a ^ (x & nib[(l >> 8) & 15]) ^ (y & nib[(h >> 8) & 15]) ^ (z & nib[(n >> 8) & 15])
            w[i + s3] = a ^ (x & nib[l >> 12]) ^ (y & nib[h >> 12]) ^ (z & nib[n >> 12])
          }
          types >>= 3
          if (k === 1) { i = base; o += 4 * s - 4 } else { i += t; o += 4 } // t words are 4 rows
        }
      } else if (op >= COPY) {
        let n = op - AGAIN
        if (n < 0) { n = op - COPY; way = W[p++] - 32768 }
        const from = my * 8 * s + mx * 8 + way, y = (from / s) | 0
        let q = (from - y * s) * t + low - y, to = base * 4
        mx += n
        // a strip of blocks side by side now stands upright
        for (let k = n * 8 + 8; k > 0; k--) { u.copyWithin(to, q, q + 8); q += t; to += t }
      } else if (op < TWO) {
        const a = rep[op - FILL]
        let i = base
        for (let k = 0; k < 4; k++) { w[i] = a; w[i + 1] = a; w[i + s1] = a; w[i + s1 + 1] = a; i += s2 }
      } else if (op === TWO) {
        const c = W[p], g = W[p + 1], a = rep[c & 255], z = rep[c >> 8]
        let m = ta[g & 255] | tb[g >> 8], i = base
        p += 2
        for (let k = 0; k < 4; k++) {
          const l = a ^ (z & LO2[m & 15]), h = a ^ (z & HI2[m & 15])
          w[i] = l; w[i + 1] = h; w[i + s1] = l; w[i + s1 + 1] = h
          i += s2; m >>= 4
        }
      } else if (op === END) return
      else { // FAR
        mx += W[p++]
        while (mx >= cols) { mx -= cols; my++ }
        continue
      }
      if (++mx === cols) { mx = 0; my++ }
    }
  }

  return {
    buffer: mem, bytes: b, fileAt: at, fileLen: 1088 + size, rows, size, line: T,
    decode(W, p) {
      const flags = W[p++]
      if (flags & 1) p = setScene(W, p)
      if (flags & 2) return false
      blocks(W, p + 4) // 4 words of PNG checksums
      b.fill(0, rows, rows + T) // the column of PNG filter bytes is the first row here: zeros for the copies to come
      b.copyWithin(0, rows, tail) // becomes the reference picture
      b.copyWithin(rows, rows + T, rows + T * 2) // on the screen it repeats its neighbour
      return true
    },
  }
}
