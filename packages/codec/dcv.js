/**
 * DCV3 for Zepp OS watches (format: docs/FORMAT.md, encoder: packages/encoder/src/scenes.js).
 * No imports: the same file runs on the watch, in Node and in the preview page.
 *
 * A canvas keeps its picture; every new one only paints rectangles over it, so nothing is written to the storage for it. The
 * loop is written for QuickJS, the watch's interpreter: plain 16-bit words, one reused object for the call, whole numbers.
 */
export const MAGIC = 0x33564344 // 'DCV3'
export const OLD = 0x32564344 // 'DCV2', made for the player before this one
export const HEAD = 64
export const GRID_W = 432, GRID_H = 240 // every film is coded on this grid; w : h in the header is its true shape
export const LOAD = 0x8000 // in a picture's first word: now draw the start picture of the next scene

/** Frames per second, from the header as 16-bit words. */
export const rate = (h16) => (h16[5] ? h16[5] / 1000 : h16[4] / 100)
/** The first HEAD bytes say how many parseHeader() wants, in an own ArrayBuffer. */
export function headerSize(u8) {
  const h = new Uint32Array(u8.buffer.slice(u8.byteOffset, u8.byteOffset + HEAD))
  if (h[0] !== MAGIC) throw new Error('not a DCV3 file')
  return h[6]
}
export function parseHeader(buf) {
  const u32 = new Uint32Array(buf), u16 = new Uint16Array(buf), scenes = u16[14]
  if (u32[0] !== MAGIC) throw new Error('not a DCV3 file')
  return {
    fps: rate(u16), n: u32[3], scenes, audioAt: u32[4], audioLen: u32[5], audioFrame: u16[16], audioFrameUs: u16[17] * 10, w: u16[18], h: u16[19], maxFrame: u32[10],
    table: u32.subarray(HEAD >> 2, (HEAD >> 2) + scenes * 6), // first picture, colours, upright PNG: offset, length, turned PNG: offset, length
    offs: u32.subarray((HEAD >> 2) + scenes * 6, (HEAD >> 2) + scenes * 6 + u32[3] + 1), // where every picture begins, in bytes
  }
}
/** The scene picture i belongs to. */
export function sceneOf(v, i) {
  let a = 0, b = v.scenes - 1
  while (a < b) { const m = (a + b + 1) >> 1; if (v.table[m * 6] <= i) a = m; else b = m - 1 }
  return a
}

// widths and heights of the size codes (the same tables as in native/rects.c)
const WIDE = [1, 2, 3, 4, 5, 6, 8, 10, 13, 17, 23, 32, 48, 80, 160, 432], HIGH = [1, 2, 3, 4, 5, 6, 8, 10, 13, 17, 23, 32, 48, 80, 144, 240]
const P = { x1: 0, y1: 0, x2: 0, y2: 0, color: 0 }

/**
 * Where the lines of the grid lie on a canvas of cw x ch when the picture takes the box x, y, w, h of it, which may be larger
 * than the canvas. side: turned a quarter clockwise. What lies outside gets no width and is not drawn.
 */
export function mapping({ x, y, w, h, side }, cw, ch) {
  const line = (n, from, len, max, back) => Array.from({ length: n + 1 }, (_, i) => Math.max(0, Math.min(max, Math.round(from + (len * (back ? n - i : i)) / n))))
  return side ? { side, X: line(GRID_W, y, h, ch), Y: line(GRID_H, x, w, cw, true) } : { side: false, X: line(GRID_W, x, w, cw), Y: line(GRID_H, y, h, ch) }
}

/**
 * n rectangles from word q on, two words each: rows down from the last one * 432 + x, then width code, height code (4 bits
 * each) and colour of the scene (8 bits). Size 255 only moves down. The watch counts the last pixel of a rectangle in.
 */
export function paint(c, D, q, n, colors, m) {
  const p = P, X = m.X, Y = m.Y, e = q + n * 2
  let y = 0
  if (m.side) for (; q < e; q += 2) {
    const a = D[q], b = D[q + 1], d = (a / 432) | 0
    y += d
    if (y >= 240) y -= 240
    if (b >= 0xff00) continue
    const x = a - d * 432, l = Y[y + HIGH[(b >> 8) & 15]], r = Y[y] - 1, t = X[x], u = X[x + WIDE[b >> 12]] - 1
    if (r < l || u < t) continue
    p.x1 = l; p.x2 = r; p.y1 = t; p.y2 = u
    p.color = colors[b & 255]
    c.drawRect(p)
  } else for (; q < e; q += 2) {
    const a = D[q], b = D[q + 1], d = (a / 432) | 0
    y += d
    if (y >= 240) y -= 240
    if (b >= 0xff00) continue
    const x = a - d * 432, l = X[x], r = X[x + WIDE[b >> 12]] - 1, t = Y[y], u = Y[y + HIGH[(b >> 8) & 15]] - 1
    if (r < l || u < t) continue
    p.x1 = l; p.x2 = r; p.y1 = t; p.y2 = u
    p.color = colors[b & 255]
    c.drawRect(p)
  }
}
