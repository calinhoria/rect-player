// Copies the decoder and the built-in clips into the app and draws its icons. Runs before every build.
// Built-in clips: apps/watch/clips/*.dcv
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { crc32, deflateSync } from 'node:zlib'
const root = new URL('../', import.meta.url).pathname
copyFileSync(root + '../../packages/codec/dcv.js', root + 'lib/dcv.js')

function png(size, at) { // at(x, y) in -1..1 -> [r, g, b, a], 4x4 samples per pixel
  const raw = Buffer.alloc(size * (size * 4 + 1))
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const s = [0, 0, 0, 0]
    for (let k = 0; k < 16; k++) { const c = at(((x + ((k & 3) + 0.5) / 4) / size) * 2 - 1, ((y + ((k >> 2) + 0.5) / 4) / size) * 2 - 1); for (let i = 0; i < 3; i++) s[i] += c[i] * c[3]; s[3] += c[3] }
    const p = y * (size * 4 + 1) + 1 + x * 4
    if (s[3]) for (let i = 0; i < 3; i++) raw[p + i] = s[i] / s[3]
    raw[p + 3] = (s[3] / 16) * 255
  }
  const chunk = (t, d) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length); b.write(t, 4); d.copy(b, 8); b.writeUInt32BE(crc32(b.subarray(4, 8 + d.length)), 8 + d.length); return b }
  const h = Buffer.alloc(13); h.writeUInt32BE(size); h.writeUInt32BE(size, 4); h[8] = 8; h[9] = 6
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', h), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}
const tri = (x, y, cx, w, h) => { const t = (x - cx + w / 2) / w; return t >= 0 && t <= 1 && Math.abs(y) <= (h / 2) * (1 - t) }
const box = (x, y, cx, w, h) => Math.abs(x - cx) <= w / 2 && Math.abs(y) <= h / 2
const button = (glyph) => (on) => (x, y) => (x * x + y * y > 0.98 ? [0, 0, 0, 0] : glyph(x, y) ? [255, 255, 255, 1] : on ? [255, 90, 95, 1] : [20, 20, 24, 0.82])
const line = (x, y, x0, y0, x1, y1, w) => { const dx = x1 - x0, dy = y1 - y0, t = Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / (dx * dx + dy * dy))); return Math.hypot(x - x0 - t * dx, y - y0 - t * dy) <= w / 2 }
const plain = (glyph) => () => (x, y) => (glyph(x, y) ? [255, 255, 255, 1] : [0, 0, 0, 0])
const corners = (out) => (x, y) => [1, -1].some((sx) => [1, -1].some((sy) => {
  const a = x * sx, b = y * sy, c = out ? 0.5 : 0.18, d = out ? 0.2 : 0.48 // the corner itself, and how far its arms reach
  return line(a, b, c, c, d, c, 0.12) || line(a, b, c, c, c, d, 0.12)
}))
const icons = {
  play: [104, button((x, y) => tri(x, y, 0.07, 0.72, 0.8))],
  pause: [104, button((x, y) => box(x, y, -0.2, 0.2, 0.7) || box(x, y, 0.2, 0.2, 0.7))],
  fwd: [76, button((x, y) => tri(x, y, -0.06, 0.6, 0.72) || box(x, y, 0.36, 0.14, 0.7))],
  back: [76, button((x, y) => tri(-x, y, -0.06, 0.6, 0.72) || box(-x, y, 0.36, 0.14, 0.7))],
  // turn: three quarters of a circle with an arrow head; fill / whole: corners pointing out / in
  turn: [64, button((x, y) => { const r = Math.hypot(x, y), a = Math.atan2(y, x); return (Math.abs(r - 0.42) < 0.065 && !(a > -1.45 && a < -0.1)) || (x > -0.12 && x < 0.24 && Math.abs(y + 0.42) < 0.24 * (1 - (x + 0.12) / 0.36)) })],
  fill: [64, button(corners(true))],
  whole: [64, button(corners(false))],
  vol: [36, plain((x, y) => box(x, y, -0.62, 0.3, 0.5) || (x > -0.6 && x < -0.05 && Math.abs(y) < 0.25 + (x + 0.6) * 0.85) || [0.42, 0.78].some((r) => Math.abs(Math.hypot(x, y) - r) < 0.085 && Math.abs(Math.atan2(y, x)) < 0.8))],
  mute: [36, plain((x, y) => box(x, y, -0.62, 0.3, 0.5) || (x > -0.6 && x < -0.05 && Math.abs(y) < 0.25 + (x + 0.6) * 0.85) || line(x, y, 0.25, -0.28, 0.8, 0.28, 0.17) || line(x, y, 0.25, 0.28, 0.8, -0.28, 0.17))],
  knob: [24, plain((x, y) => x * x + y * y < 0.96)],
}
const turned = (f) => (x, y) => f(y, -x) // a quarter clockwise, for a video that lies on its side
const app = (x, y) => { // rounded red tile with a play sign
  const r = 0.5, dx = Math.max(Math.abs(x) - 1 + r, 0), dy = Math.max(Math.abs(y) - 1 + r, 0)
  if (dx * dx + dy * dy > r * r) return [0, 0, 0, 0]
  return tri(x, y, 0.08, 0.84, 0.94) ? [255, 255, 255, 1] : [229, 72, 77, 1]
}
const targets = ['bip-max', 'bip-6'], names = new Set()
for (const t of targets) {
  const dir = root + 'assets/' + t + '/', clips = root + 'clips/'
  mkdirSync(dir, { recursive: true })
  for (const f of readdirSync(dir)) if (f.endsWith('.dcv')) rmSync(dir + f)
  for (const f of readdirSync(dir)) if (f.endsWith('.png')) rmSync(dir + f)
  for (const [n, [size, f]] of Object.entries(icons)) for (const on of [false, true]) for (const t of [false, true]) writeFileSync(dir + n + (on ? '_on' : '') + (t ? '_t' : '') + '.png', png(size, t ? turned(f(on)) : f(on)))
  copyFileSync(root + 'glyphs.bin', dir + 'glyphs.bin')
  writeFileSync(dir + 'icon.png', png(t === 'bip-6' ? 124 : 132, app))
  writeFileSync(dir + 'px.png', png(4, () => [0, 0, 0, 0]))
  if (existsSync(clips)) for (const f of readdirSync(clips).filter((q) => q.endsWith('.dcv'))) { copyFileSync(clips + f, dir + f); names.add(f) }
}
writeFileSync(root + 'lib/bundled.js', '// written by tools/assets.mjs\nexport const BUNDLED = ' + JSON.stringify([...names]) + `\nexport const BUILD = '${new Date().toTimeString().slice(0, 8)}'\n`)
console.log('assets ready, built-in clips: ' + ([...names].join(', ') || 'none'))
