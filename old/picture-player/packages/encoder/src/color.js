// Colour: OKLab x100 with lightness weighted (brightness errors are the visible ones), palettes, nearest-colour lookup.
export const LUMA = 1.6
const LIN = new Float32Array(256)
for (let i = 0; i < 256; i++) { const c = i / 255; LIN[i] = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 }

/** RGB bytes -> Float32 triples */
export function toLab(rgb, out = new Float32Array(rgb.length)) {
  for (let i = 0; i < rgb.length; i += 3) {
    const r = LIN[rgb[i]], g = LIN[rgb[i + 1]], b = LIN[rgb[i + 2]]
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
    out[i] = (0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s) * 100 * LUMA
    out[i + 1] = (1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s) * 100
    out[i + 2] = (0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s) * 100
  }
  return out
}

function toRgb(L, A, B) {
  L /= 100 * LUMA; A /= 100; B /= 100
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s].map((c) => {
    c = Math.min(1, Math.max(0, c))
    return Math.round((c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055) * 255)
  })
}

export function rng(seed) {
  let a = seed | 0
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}

/** 256 colours for a set of frames (Lab), only from visible pixels. Returns { rgb, lab } in coding order. */
export function makePalette(frames, weight, seed = 1) {
  const rand = rng(seed), want = 24000
  const vis = []
  for (let i = 0; i < weight.length; i++) if (weight[i]) vis.push(i)
  const x = new Float32Array(want * 3)
  for (let i = 0; i < want; i++) {
    const f = frames[Math.floor(((i + rand()) / want) * frames.length)], p = vis[Math.floor(rand() * vis.length)] * 3
    x[i * 3] = f[p]; x[i * 3 + 1] = f[p + 1]; x[i * 3 + 2] = f[p + 2]
  }
  const k = 256, c = new Float32Array(k * 3), d = new Float32Array(want).fill(1e9), lab = new Uint16Array(want)
  let pick = 0
  for (let j = 0; j < k; j++) { // k-means++ seeding
    c.set(x.subarray(pick * 3, pick * 3 + 3), j * 3)
    let sum = 0
    for (let i = 0; i < want; i++) {
      const a = x[i * 3] - c[j * 3], b = x[i * 3 + 1] - c[j * 3 + 1], e = x[i * 3 + 2] - c[j * 3 + 2]
      const q = a * a + b * b + e * e
      if (q < d[i]) { d[i] = q; lab[i] = j }
      sum += d[i]
    }
    let r = rand() * sum
    for (pick = 0; pick < want - 1 && (r -= d[pick]) > 0;) pick++
  }
  for (let it = 0; it < 12; it++) {
    const s = new Float64Array(k * 4)
    for (let i = 0; i < want; i++) { const j = lab[i] * 4; s[j] += x[i * 3]; s[j + 1] += x[i * 3 + 1]; s[j + 2] += x[i * 3 + 2]; s[j + 3]++ }
    for (let j = 0; j < k; j++) {
      if (s[j * 4 + 3]) for (let e = 0; e < 3; e++) c[j * 3 + e] = s[j * 4 + e] / s[j * 4 + 3]
      else { const i = Math.floor(rand() * want); c.set(x.subarray(i * 3, i * 3 + 3), j * 3) }
    }
    for (let i = 0; i < want; i++) lab[i] = nearestSlow(c, x[i * 3], x[i * 3 + 1], x[i * 3 + 2])
  }
  // coding order: brightness bands, hue snaking inside a band, so neighbouring indices are similar colours
  const cols = []
  let max = 1
  for (let j = 0; j < k; j++) max = Math.max(max, c[j * 3])
  for (let j = 0; j < k; j++) {
    const band = Math.min(15, Math.floor((c[j * 3] / max) * 16)), hue = Math.atan2(c[j * 3 + 2], c[j * 3 + 1])
    cols.push([band * 10 + (band & 1 ? -hue : hue), toRgb(c[j * 3], c[j * 3 + 1], c[j * 3 + 2])])
  }
  cols.sort((p, q) => p[0] - q[0])
  const rgb = new Uint8Array(768)
  cols.forEach((q, i) => rgb.set(q[1], i * 3))
  return { rgb, lab: toLab(rgb) }
}

function nearestSlow(c, a, b, e) {
  let best = 1e9, at = 0
  for (let j = 0; j < c.length; j += 3) {
    const x = c[j] - a, q0 = x * x
    if (q0 >= best) continue
    const y = c[j + 1] - b, z = c[j + 2] - e, q = q0 + y * y + z * z
    if (q < best) { best = q; at = j }
  }
  return at / 3
}

/** Nearest palette entry, cached on a grid in Lab. */
export function makeNearest(lab) {
  const cache = new Int16Array(96 * 64 * 64).fill(-1)
  return (l, a, b) => {
    let i = (l * 0.55 + 1) | 0, j = (a * 0.9 + 32) | 0, k = (b * 0.9 + 32) | 0
    i = i < 0 ? 0 : i > 95 ? 95 : i; j = j < 0 ? 0 : j > 63 ? 63 : j; k = k < 0 ? 0 : k > 63 ? 63 : k
    const at = (i * 64 + j) * 64 + k
    let r = cache[at]
    if (r < 0) r = cache[at] = nearestSlow(lab, (i - 0.5) / 0.55, (j - 31.5) / 0.9, (k - 31.5) / 0.9)
    return r
  }
}
