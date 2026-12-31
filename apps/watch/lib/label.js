// Text turned a quarter clockwise, as a picture: the watch cannot turn a TEXT widget. Letters come from glyphs.bin.
import * as fsx from './fsx'

export const LABELS = 'lb', LINE = 32
let font = null, letters = null

function open() {
  if (font) return true
  const f = fsx.open('glyphs.bin', true)
  if (!f) return false
  try {
    const n = new Uint16Array(f.read(new ArrayBuffer(4), 0, 4))[0], size = 4 + n * 8
    const head = new Uint8Array(f.read(new ArrayBuffer(size), 0, size)).slice(4), h16 = new Uint16Array(head.buffer), h32 = new Uint32Array(head.buffer)
    letters = {}
    let end = size
    for (let i = 0; i < n; i++) { letters[h16[i * 4]] = { w: h16[i * 4 + 1], at: h32[i * 2 + 1] }; end = Math.max(end, h32[i * 2 + 1] + h16[i * 4 + 1] * LINE) }
    font = new Uint8Array(f.read(new ArrayBuffer((end + 3) & ~3), 0, end))
    fsx.mkdir(LABELS)
    return true
  } catch (e) { console.log('rect: letters: ' + e); font = null; return false } finally { f.close() }
}
const letter = (c) => letters[c] || letters[63] // ? for one we do not have

function str(b, p, s) { for (let i = 0; i < s.length; i++) b[p + i] = s.charCodeAt(i) }
/** Head of the watch's own picture format, a palette TGA (what zeus turns every PNG of an app into): rows of `line` bytes, `width` of them visible. */
function tga(b, at, line, width, height) {
  b[at] = 46; b[at + 1] = 1; b[at + 2] = 1; b[at + 6] = 1; b[at + 7] = 32
  b[at + 12] = line; b[at + 13] = line >> 8; b[at + 14] = height; b[at + 15] = height >> 8; b[at + 16] = 8; b[at + 17] = 32
  str(b, at + 18, 'SOMH')
  b[at + 22] = width; b[at + 23] = width >> 8; b[at + 26] = 1
}

/**
 * The picture of a text at most `max` long: { src, w: its length, h: LINE }, or null if it cannot be made. The file is used
 * again under the same name, so a name has to stand for one text.
 */
export function label(name, text, max = 1000, cell = 0) {
  if (!open()) return null
  let codes = [], w = 0
  for (let i = 0; i < text.length; i++) codes.push(text.charCodeAt(i))
  const wide = (c) => cell || letter(c).w
  for (const c of codes) w += wide(c)
  if (w > max) {
    w += wide(0x2026)
    while (codes.length && w > max) w -= wide(codes.pop())
    while (codes.length && codes[codes.length - 1] === 32) w -= wide(codes.pop())
    codes.push(0x2026)
  }
  const rows = Math.max(16, (w + 15) & ~15), size = 1088 + rows * LINE, path = LABELS + '/' + name + '_' + w + '.png'
  if (fsx.size(path) !== size) {
    const b = new Uint8Array(size)
    tga(b, 0, LINE, LINE, rows)
    for (let i = 0; i < 256; i++) { const q = 64 + i * 4; b[q] = b[q + 1] = b[q + 2] = 255; b[q + 3] = i } // white, the value is the opacity
    let x = 0
    for (const c of codes) {
      const g = letter(c), left = x + ((wide(c) - g.w) >> 1)
      for (let v = 0, p = g.at; v < LINE; v++) for (let u = 0; u < g.w; u++, p++) if (font[p] && left + u >= 0 && left + u < rows) b[1088 + (left + u) * LINE + LINE - 1 - v] = font[p]
      x += wide(c)
    }
    try { fsx.write(path, b.buffer, 0, size) } catch (e) { fsx.remove(path); return null }
  }
  return { src: 'data://' + path, w, rows }
}
/** The letters of clock(): all in cells of one width, so the time does not wobble. */
export const CELL = 17
export const digit = (c) => label('d' + c.charCodeAt(0), c, 1000, c === ':' ? 9 : CELL)
