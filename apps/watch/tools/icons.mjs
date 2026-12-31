// The icons, all of them made of rectangles like the videos: [x, y, width, height] on a grid, two pixels a step on the watch.
import { crc32, deflateSync } from 'node:zlib'
const CORAL = '#ff5a5f', INK = '#111116', DARK = '#141418', CREAM = '#ffefcf'

/** A triangle in steps, pointing right (d = 1) or left (-1): from x on, n columns of width w, each 2 * h lower than the last. */
const steps = (x, cy, n, w, h, d = 1) => Array.from({ length: n }, (_, i) => [d > 0 ? x + i * w : x - (i + 1) * w, cy - (n - i) * h, w, (n - i) * 2 * h])
const frame = (x, y, w, h, t = 2) => [[x, y, w, t], [x, y + h - t, w, t], [x, y + t, t, h - 2 * t], [x + w - t, y + t, t, h - 2 * t]]
/** The same in all four corners of a square of side n. */
const four = (n, list) => list.flatMap(([x, y, w, h]) => [[x, y, w, h], [n - x - w, y, w, h], [x, n - y - h, w, h], [n - x - w, n - y - h, w, h]])
const speaker = [[1, 7, 3, 4], [4, 5, 2, 8], [6, 3, 2, 12]]

// name: size of the grid, and the white rectangles; button: on a tile that turns coral under the finger
export const ICONS = {
  play: { n: 52, button: true, rects: steps(14, 26, 7, 4, 2) },
  pause: { n: 52, button: true, rects: [[14, 12, 8, 28], [30, 12, 8, 28]] },
  fwd: { n: 38, button: true, rects: [...steps(9, 19, 5, 3, 2), [26, 9, 4, 20]] },
  back: { n: 38, button: true, rects: [...steps(29, 19, 5, 3, 2, -1), [8, 9, 4, 20]] },
  turn: { n: 32, button: true, rects: [...frame(5, 8, 9, 16), ...frame(16, 15, 12, 9), [16, 7, 7, 2], [21, 9, 2, 1], [19, 10, 6, 1], [20, 11, 4, 1], [21, 12, 2, 1]] },
  fill: { n: 32, button: true, rects: four(32, [[6, 6, 7, 3], [6, 9, 3, 4]]) },
  whole: { n: 32, button: true, rects: four(32, [[7, 11, 7, 3], [11, 7, 3, 4]]) },
  vol: { n: 18, rects: [...speaker, [10, 10, 2, 5], [13, 7, 2, 8], [16, 3, 2, 12]] },
  mute: { n: 18, rects: [...speaker, [10, 5, 2, 2], [16, 5, 2, 2], [12, 7, 4, 4], [10, 11, 2, 2], [16, 11, 2, 2]] },
  knob: { n: 12, rects: [[1, 1, 10, 10]] },
}
/** The app: a play sign made of blocks of a video, large ones inside and small ones along its edges. */
const APP = [
  [12, 11, 9, 21, CORAL], [12, 33, 9, 22, CORAL],
  [22, 13, 6, 11, '#ff7a42'], [29, 16, 5, 8, '#ff8c38'], [35, 19, 4, 5, '#ffa045'], [40, 22, 3, 2, CREAM],
  [22, 25, 15, 11, '#ff8a35'], [38, 25, 8, 11, '#ffb245'], [47, 28, 4, 8, '#ffc84a'], [52, 31, 3, 4, '#ffc84a'],
  [22, 37, 12, 8, CREAM], [35, 37, 7, 7, '#ffa045'], [43, 37, 4, 4, '#ffb245'],
  [22, 46, 6, 7, '#ff7a42'], [29, 46, 5, 4, '#ff8c38'], [35, 45, 4, 2, '#ffa045'],
]
/** { n, tile: [colour, opacity, corner], rects: [x, y, w, h, colour] } of an icon in one of its states. */
export function icon(name, on = false, turned = false) {
  const { n, button, rects } = name === 'app' ? { n: 66, rects: APP } : ICONS[name]
  return {
    n, tile: name === 'app' ? [INK, 1, 0.23] : button ? [on ? CORAL : DARK, on ? 1 : 0.82, CORNER] : null,
    rects: rects.map(([x, y, w, h, c = '#ffffff']) => (turned ? [n - y - h, x, h, w, c] : [x, y, w, h, c])), // a quarter clockwise, for a video on its side
  }
}
export const CORNER = 0.3 // corner of a button, as a part of its size

export function svg({ n, tile, rects }, size = n * 2) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" width="${size}" height="${size}">` + (tile ? `<rect width="${n}" height="${n}" rx="${+(n * tile[2]).toFixed(2)}" fill="${tile[0]}"${tile[1] < 1 ? ` fill-opacity="${tile[1]}"` : ''}/>` : '') +
    rects.map(([x, y, w, h, c]) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c}"/>`).join('') + '</svg>\n'
}

const rgb = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16))
export function png({ n, tile, rects }, size = n * 2) {
  const raw = Buffer.alloc(size * (size * 4 + 1)), k = n / size, r = tile ? n * tile[2] : 0
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const s = [0, 0, 0, 0]
    for (let q = 0; q < 16; q++) { // 4 x 4 samples a pixel
      const u = (x + ((q & 3) + 0.5) / 4) * k, v = (y + ((q >> 2) + 0.5) / 4) * k
      const hit = rects.findLast(([a, b, w, h]) => u >= a && u < a + w && v >= b && v < b + h)
      let c, a = 1
      if (hit) c = hit[4]
      else if (tile && Math.hypot(Math.max(r - u, u - n + r, 0), Math.max(r - v, v - n + r, 0)) <= r) { c = tile[0]; a = tile[1] } else continue
      rgb(c).forEach((z, i) => { s[i] += z * a }); s[3] += a
    }
    const p = y * (size * 4 + 1) + 1 + x * 4
    if (s[3]) for (let i = 0; i < 3; i++) raw[p + i] = Math.round(s[i] / s[3])
    raw[p + 3] = Math.round((s[3] / 16) * 255)
  }
  const chunk = (t, d) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length); b.write(t, 4); d.copy(b, 8); b.writeUInt32BE(crc32(b.subarray(4, 8 + d.length)), 8 + d.length); return b }
  const h = Buffer.alloc(13); h.writeUInt32BE(size); h.writeUInt32BE(size, 4); h[8] = 8; h[9] = 6
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', h), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}
