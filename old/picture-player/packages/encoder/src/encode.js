// DCV encoder. Every block takes the cheapest mode by distortion + lambda * price, and the price is file bits plus the time
// the watch needs for it. A few passes over the clip settle the tiles and the lambda that hits the target size.
import { crc32 } from 'node:zlib'
import { availableParallelism } from 'node:os'
import { closeSync, openSync, readSync } from 'node:fs'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import { MAGIC, HEAD, FILL, TWO, FAR, END, COPY, AGAIN, parseHeader, createDecoder } from '../../codec/dcv.js'
import { toLab, makePalette, makeNearest } from './color.js'

const VR = 31 // vector range
/** Prices in bits. The second number is the work for the watch's interpreter, about its count of bytecodes; slow = bits per unit of it. */
const prices = (slow) => {
  const c = (bits, work) => bits + slow * work
  return { split: c(16, 45), fill8: c(16, 90), two8: c(48, 130), copy8: c(32, 150), again8: c(16, 140), run: c(0, 12), copy: c(16, 85), fill: c(16, 40), two: c(32, 95), four: c(64, 190), tile: c(16, 50) }
}

// ─── frames, read from the raw file when needed ───
const fds = new Map()
function rgbAt(ctx, f, out) {
  if (!fds.has(ctx.raw)) fds.set(ctx.raw, openSync(ctx.raw, 'r'))
  readSync(fds.get(ctx.raw), out, 0, out.length, f * out.length)
  return out
}
/** An open file keeps its disk space even when it is deleted. */
function forget(path) { if (fds.has(path)) { closeSync(fds.get(path)); fds.delete(path) } }
/** Lab picture with the (unused) filter column in front of every row. */
function labAt(ctx, f, out) {
  const { S, H } = ctx, W = (S - 1) * 3
  const rgb = rgbAt(ctx, f, ctx.rgb || (ctx.rgb = new Uint8Array(W * H)))
  for (let y = 0; y < H; y++) toLab(rgb.subarray(y * W, y * W + W), out.subarray((y * S + 1) * 3, (y * S + S) * 3))
  return out
}

// ─── scenes ───
function scenes(ctx, n, fps, maxKey) {
  const size = (ctx.S - 1) * ctx.H * 3, diff = [0], cuts = [0]
  let a = new Uint8Array(size), b = new Uint8Array(size)
  rgbAt(ctx, 0, a)
  for (let f = 1; f < n; f++) {
    rgbAt(ctx, f, b)
    let d = 0, c = 0
    for (let p = 0; p < size; p += 21, c++) d += Math.abs(b[p] + 2 * b[p + 1] + b[p + 2] - a[p] - 2 * a[p + 1] - a[p + 2])
    diff.push(d / c / 4)
    const t = a; a = b; b = t
  }
  for (let f = 1; f < n; f++) {
    const near = Math.max(diff[f - 1] || 0, diff[f + 1] || 0), since = f - cuts[cuts.length - 1]
    if ((diff[f] > 14 && diff[f] > near * 2.2 && since >= fps * 0.4) || since >= maxKey) cuts.push(f)
  }
  return cuts
}

// ─── look ahead: how much later frames lean on every block (in the spirit of x264's mb-tree) ───
/** For frames a..e of one scene: Float32 per frame and block, 1 = only this frame, n = seen for about n frames. */
function importance(ctx, a, e) {
  const { S, H } = ctx
  const mbw = S >> 3, mbh = H >> 3, M = mbw * mbh
  const out = Array.from({ length: e - a }, () => new Float32Array(M).fill(1))
  const vec = new Int8Array(M * 2)
  let cur = labAt(ctx, e - 1, new Float32Array(S * H * 3)), old = new Float32Array(S * H * 3)
  for (let f = e - 1; f > a; f--) {
    if (f < e - 1) { const t = cur; cur = old; old = t }
    labAt(ctx, f - 1, old)
    const w = out[f - a], to = out[f - 1 - a]
    for (let i = 0; i < M; i++) {
      const X = (i % mbw) * 8, Y = ((i / mbw) | 0) * 8
      let m = 0, v = 0
      for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { const l = cur[((Y + y) * S + X + x) * 3]; m += l; v += l * l }
      v = v - (m * m) / 64 + 64 * 4
      let best = Infinity, bx = 0, by = 0
      const test = (dx, dy) => {
        if (X + dx < 1 || Y + dy < 0 || X + dx + 8 > S || Y + dy + 8 > H || dx < -31 || dx > 31 || dy < -31 || dy > 31) return
        let d = 0
        for (let y = 0; y < 8 && d < best; y++) for (let x = X ? 0 : 1; x < 8; x++) { const q = cur[((Y + y) * S + X + x) * 3] - old[((Y + y + dy) * S + X + x + dx) * 3]; d += q * q }
        if (d < best) { best = d; bx = dx; by = dy }
      }
      if (X) test(0, 0); else test(1, 0)
      if (best > 64) {
        test(vec[i * 2], vec[i * 2 + 1])
        if (i) test(vec[i * 2 - 2], vec[i * 2 - 1])
        for (let s = 4; s; s >>= 1) for (let k = 0; k < 3; k++) { const x = bx, y = by; test(x + s, y); test(x - s, y); test(x, y + s); test(x, y - s); if (x === bx && y === by) break }
      }
      vec[i * 2] = bx; vec[i * 2 + 1] = by
      const keep = Math.max(0, 1 - best / v) * w[i]
      if (keep < 0.02) continue
      const px = Math.max(0, X + bx), py = Y + by, cx = px >> 3, cy = py >> 3, fx = (px & 7) / 8, fy = (py & 7) / 8
      const at = cy * mbw + cx
      to[at] += keep * (1 - fx) * (1 - fy)
      if (fx) to[at + 1] += keep * fx * (1 - fy)
      if (fy) to[at + mbw] += keep * (1 - fx) * fy
      if (fx && fy) to[at + mbw + 1] += keep * fx * fy
    }
  }
  return out
}

/** The 8 bytes the watch puts behind the rows: Adler-32 and the CRC of the IDAT chunk. */
function checksums(raw) {
  const n = raw.length
  let a = 1, b = 0
  for (let i = 0; i < n; i++) { a += raw[i]; b += a; if ((i & 2047) === 2047) { a %= 65521; b %= 65521 } }
  a %= 65521; b %= 65521
  const out = Buffer.alloc(8)
  out.writeUInt16BE(b, 0); out.writeUInt16BE(a, 2)
  const c = crc32(Uint8Array.from([73, 68, 65, 84, 0x78, 1, 1, n & 255, n >> 8, ~n & 255, (~n >> 8) & 255]))
  out.writeUInt32BE(crc32(out.subarray(0, 4), crc32(raw, c)), 4)
  return new Uint8Array(out)
}

// ─── one pass over a scene ───
function pass(ctx, sg, lam0, tiles, collect, maxFrames, keep) {
  const { S, H, weight } = ctx, { start, end, imp } = sg, pal = sg.lab, near = sg.near, T = prices(ctx.slow)
  const mbw = S >> 3, mbh = H >> 3
  const sy = [], frameAt = [], recon = []
  const cur = new Uint8Array(S * H), prev = new Uint8Array(S * H)
  const pl = new Float32Array(S * H * 3) // previous picture in Lab
  const mode = new Uint16Array(mbw * mbh), mbVec = new Int16Array(mbw * mbh * 2), lastVec = new Int16Array(mbw * mbh * 2)
  const args = Array.from({ length: mbw * mbh }, () => [])
  let err = 0, errN = 0, sse = 0
  const src = new Float32Array(S * H * 3)
  let lam = lam0, vx = 0, vy = 0

  const dPal = (p, c) => { p *= 3; c *= 3; const a = src[p] - pal[c], b = src[p + 1] - pal[c + 1], d = src[p + 2] - pal[c + 2]; return a * a + b * b + d * d }
  const dPrev = (off, from, n, stop) => {
    let s = 0
    for (let y = 0; y < n; y++, off += S, from += S) {
      for (let x = 0; x < n; x++) {
        if (!weight[off + x]) continue
        const p = (off + x) * 3, q = (from + x) * 3
        const a = src[p] - pl[q], b = src[p + 1] - pl[q + 1], d = src[p + 2] - pl[q + 2]
        s += a * a + b * b + d * d
      }
      if (s > stop) return s
    }
    return s
  }
  // book of ready tiles, in Lab
  const NT = tiles.length >> 4, tl = new Float32Array(NT * 48), tm = new Float32Array(NT), gain = new Float32Array(NT), seen = []
  for (let k = 0; k < NT; k++) for (let i = 0; i < 16; i++) { const c = tiles[k * 16 + i] * 3; tl.set(pal.subarray(c, c + 3), k * 48 + i * 3); tm[k] += pal[c] / 16 }
  const tv = new Float32Array(48), B = { j: 0, k: 0, d: 0 }
  function bestTile(off, tw, limit) {
    let mean = 0
    for (let i = 0; i < 16; i++) { const p = (off + (i >> 2) * S + (i & 3)) * 3; tv[i * 3] = src[p]; tv[i * 3 + 1] = src[p + 1]; tv[i * 3 + 2] = src[p + 2]; mean += src[p] / 16 }
    B.j = limit; B.k = -1
    for (let k = 0; k < NT; k++) {
      const m = tm[k] - mean
      if (tw === 16 && m * m * 16 >= B.j) continue
      let d = 0
      for (let i = 0, q = k * 48; i < 16 && d < B.j; i++, q += 3) {
        if (!sw[i]) continue
        const a = tv[i * 3] - tl[q], b = tv[i * 3 + 1] - tl[q + 1], c = tv[i * 3 + 2] - tl[q + 2]
        d += a * a + b * b + c * c
      }
      if (d < B.j) { B.j = d; B.k = k; B.d = d }
    }
  }
  const okVec = (x, y, n, dx, dy) => x + dx >= 0 && y + dy >= 0 && x + dx + n <= S && y + dy + n <= H && dx >= -VR && dx <= VR && dy >= -VR && dy <= VR

  // best copy of an n x n block; candidates first, then a shrinking cross
  const V = { x: 0, y: 0, d: 0, j: 0 }
  const tried = new Int32Array(64 * 64); let stamp = 0
  function search(x, y, n, cands, step) {
    const off = y * S + x
    V.j = Infinity
    stamp++
    const test = (dx, dy) => {
      if (!okVec(x, y, n, dx, dy) || (!dx && !dy)) return
      const key = (dy + 32) * 64 + dx + 32
      if (tried[key] === stamp) return
      tried[key] = stamp
      const d = dPrev(off, off + dy * S + dx, n, V.j)
      if (d < V.j) { V.j = d; V.d = d; V.x = dx; V.y = dy }
    }
    for (let i = 0; i < cands.length; i += 2) test(cands[i], cands[i + 1])
    if (V.j === Infinity) { test(1, 0); test(-1, 0); test(0, 1); test(0, -1) }
    if (V.j === Infinity) return
    for (let s = step; s >= 1; s >>= 1) {
      for (let k = 0; k < (s === 1 ? 6 : 2); k++) {
        const bx = V.x, by = V.y
        test(bx + s, by); test(bx - s, by); test(bx, by + s); test(bx, by - s)
        if (s > 1) { test(bx + s, by + s); test(bx - s, by - s); test(bx + s, by - s); test(bx - s, by + s) }
        if (V.x === bx && V.y === by) break
      }
    }
  }

  // two colours + pattern for 16 samples (each a list of pixels: 1 for a 4x4 block, 4 for an 8x8 one)
  const P = { j: 0, d: 0, a: 0, b: 0, m: 0 }
  const da = new Float32Array(16), sl = new Float32Array(16), sa = new Float32Array(16), sb = new Float32Array(16), sw = new Float32Array(16)
  function samples(off, step) {
    let tw = 0
    for (let i = 0; i < 16; i++) {
      const o = off + (i & 3) * step + (i >> 2) * step * S
      let l = 0, a = 0, b = 0, w = 0
      for (let y = 0; y < step; y++) for (let x = 0; x < step; x++) {
        const p = o + y * S + x
        if (!weight[p]) continue
        l += src[p * 3]; a += src[p * 3 + 1]; b += src[p * 3 + 2]; w++
      }
      if (w) { l /= w; a /= w; b /= w }
      sl[i] = l; sa[i] = a; sb[i] = b; sw[i] = w
      tw += w
    }
    return tw
  }
  function pattern() {
    let l0 = 0, a0 = 0, b0 = 0, w0 = 0
    for (let i = 0; i < 16; i++) { l0 += sl[i] * sw[i]; a0 += sa[i] * sw[i]; b0 += sb[i] * sw[i]; w0 += sw[i] }
    l0 /= w0; a0 /= w0; b0 /= w0
    // main axis by a few power iterations
    let ux = 1, uy = 0.3, uz = 0.3
    for (let it = 0; it < 4; it++) {
      let X = 0, Y = 0, Z = 0
      for (let i = 0; i < 16; i++) { const a = sl[i] - l0, b = sa[i] - a0, c = sb[i] - b0, t = (a * ux + b * uy + c * uz) * sw[i]; X += a * t; Y += b * t; Z += c * t }
      const n = Math.sqrt(X * X + Y * Y + Z * Z)
      if (n < 1e-6) break
      ux = X / n; uy = Y / n; uz = Z / n
    }
    let m = 0
    for (let i = 0; i < 16; i++) if ((sl[i] - l0) * ux + (sa[i] - a0) * uy + (sb[i] - b0) * uz > 0) m |= 1 << i
    P.j = Infinity
    for (let it = 0; it < 3; it++) {
      let l1 = 0, a1 = 0, b1 = 0, w1 = 0, l2 = 0, a2 = 0, b2 = 0, w2 = 0
      for (let i = 0; i < 16; i++) {
        const w = sw[i]
        if ((m >> i) & 1) { l2 += sl[i] * w; a2 += sa[i] * w; b2 += sb[i] * w; w2 += w } else { l1 += sl[i] * w; a1 += sa[i] * w; b1 += sb[i] * w; w1 += w }
      }
      if (!w1 || !w2) return
      const A = near(l1 / w1, a1 / w1, b1 / w1), B = near(l2 / w2, a2 / w2, b2 / w2)
      if (A === B) return
      const A3 = A * 3, B3 = B * 3
      let base = 0
      for (let i = 0; i < 16; i++) {
        const x = sl[i] - pal[A3], y = sa[i] - pal[A3 + 1], z = sb[i] - pal[A3 + 2], X = sl[i] - pal[B3], Y = sa[i] - pal[B3 + 1], Z = sb[i] - pal[B3 + 2]
        const d1 = (x * x + y * y + z * z) * sw[i]
        base += d1
        da[i] = (X * X + Y * Y + Z * Z) * sw[i] - d1
      }
      let q = 0, d = base
      for (let i = 0; i < 16; i++) if (da[i] < 0) { q |= 1 << i; d += da[i] }
      if (!q || q === 65535) return
      if (d < P.j) { P.j = P.d = d; P.a = A; P.b = B; P.m = q }
      if (q === m) return
      m = q
    }
  }
  // four colours, 2 bits a pixel
  const Q = { j: 0, d: 0, c: [0, 0, 0, 0], r: [0, 0, 0, 0] }
  function four(off) {
    Q.j = Infinity
    const cl = []
    let ord = []
    for (let i = 0; i < 16; i++) if (sw[i]) ord.push(i)
    ord.sort((a, b) => sl[a] - sl[b])
    for (let k = 0; k < 4; k++) { const i = ord[Math.floor(((k + 0.5) / 4) * ord.length)]; cl.push([sl[i], sa[i], sb[i]]) }
    const lb = new Uint8Array(16)
    for (let it = 0; it < 4; it++) {
      const s = [0, 1, 2, 3].map(() => [0, 0, 0, 0])
      for (const i of ord) {
        let best = 1e9
        for (let k = 0; k < 4; k++) { const d = (sl[i] - cl[k][0]) ** 2 + (sa[i] - cl[k][1]) ** 2 + (sb[i] - cl[k][2]) ** 2; if (d < best) { best = d; lb[i] = k } }
        const q = s[lb[i]]; q[0] += sl[i]; q[1] += sa[i]; q[2] += sb[i]; q[3]++
      }
      for (let k = 0; k < 4; k++) if (s[k][3]) cl[k] = [s[k][0] / s[k][3], s[k][1] / s[k][3], s[k][2] / s[k][3]]
    }
    const c = cl.map((q) => near(q[0], q[1], q[2])).sort((a, b) => a - b)
    let d = 0
    for (let y = 0; y < 4; y++) {
      let row = 0
      for (let x = 0; x < 4; x++) {
        const p = off + y * S + x
        if (!weight[p]) continue
        let best = 1e9, k0 = 0
        for (let k = 0; k < 4; k++) { const e = dPal(p, c[k]); if (e < best) { best = e; k0 = k } }
        d += best
        row |= ((k0 & 1) << x) | ((k0 >> 1) << (x + 4))
      }
      Q.r[y] = row
    }
    Q.c = c; Q.d = Q.j = d
  }
  function fillBest(tw, per) { // uses the samples: [colour, distortion]
    let l = 0, a = 0, b = 0
    for (let i = 0; i < 16; i++) { l += sl[i] * sw[i]; a += sa[i] * sw[i]; b += sb[i] * sw[i] }
    const k = near(l / tw, a / tw, b / tw)
    let d = per
    for (let i = 0; i < 16; i++) d += ((sl[i] - pal[k * 3]) ** 2 + (sa[i] - pal[k * 3 + 1]) ** 2 + (sb[i] - pal[k * 3 + 2]) ** 2) * sw[i]
    return [k, d]
  }
  const spread = (off) => { // what averaging 2x2 loses, constant for fill and pattern of an 8x8 block
    let s = 0
    for (let i = 0; i < 16; i++) for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) {
      const p = off + (i & 3) * 2 + x + ((i >> 2) * 2 + y) * S
      if (weight[p]) s += (src[p * 3] - sl[i]) ** 2 + (src[p * 3 + 1] - sa[i]) ** 2 + (src[p * 3 + 2] - sb[i]) ** 2
    }
    return s
  }
  const copy = (off, from, n) => { for (let y = 0; y < n; y++, off += S, from += S) for (let x = 0; x < n; x++) cur[off + x] = prev[from + x] }
  const paint = (off, n, a, b, m, sh) => { for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) cur[off + y * S + x] = (m >> ((y >> sh) * 4 + (x >> sh))) & 1 ? b : a }

  for (let f = 0; f < Math.min(end - start, maxFrames); f++) {
    labAt(ctx, start + f, src)
    const key = f === 0, need = imp[f]
    for (let i = 0; i < S * H; i++) { const c = prev[i] * 3; pl[i * 3] = pal[c]; pl[i * 3 + 1] = pal[c + 1]; pl[i * 3 + 2] = pal[c + 2] }
    vx = vy = 0
    let left = 0
    for (let my = 0; my < mbh; my++) for (let mx = 0; mx < mbw; mx++) {
      const i = my * mbw + mx, x = mx * 8, y = my * 8, off = y * S + x, ar = args[i]
      ar.length = 0
      lam = lam0 / need[i] ** ctx.alpha
      mbVec[i * 2] = mbVec[i * 2 + 1] = 0
      let D = dPrev(off, off, 8, Infinity)
      let best = D, m = 0
      const quit = lam * 6
      if (best > quit) {
        // copy
        const U = i - mbw
        const c = [vx, vy, lastVec[i * 2], lastVec[i * 2 + 1]]
        if (mx) c.push(mbVec[i * 2 - 2], mbVec[i * 2 - 1])
        if (my) c.push(mbVec[U * 2], mbVec[U * 2 + 1])
        if (my && mx + 1 < mbw) c.push(mbVec[U * 2 + 2], mbVec[U * 2 + 3])
        let bx = 0, by = 0
        if (!key) {
          if (okVec(x, y, 8, vx, vy) && (vx || vy)) {
            const d = dPrev(off, off + vy * S + vx, 8, best), j = d + lam * (left === 1 ? T.run : T.again8)
            if (j < best) { best = j; m = 1; bx = vx; by = vy; D = d }
          }
          search(x, y, 8, c, best > lam * 50 ? 8 : 2)
          const j = V.j + lam * T.copy8
          if (j < best) { best = j; m = 2; bx = V.x; by = V.y; D = V.d }
          if (V.j < Infinity) { mbVec[i * 2] = V.x; mbVec[i * 2 + 1] = V.y }
        }
        const kx = V.j < Infinity ? V.x : 0, ky = V.j < Infinity ? V.y : 0
        if (best > lam * T.fill8) {
          const tw = samples(off, 2)
          const per = spread(off)
          const fb = fillBest(tw, per)
          if (fb[1] + lam * T.fill8 < best) { best = fb[1] + lam * T.fill8; m = 3; ar.length = 0; ar.push(fb[0]); D = fb[1] }
          if (per + lam * T.two8 < best) {
            pattern()
            const j = P.j + per + lam * T.two8
            if (j < best) { best = j; m = 4; ar.length = 0; ar.push(P.a, P.b, P.m); D = P.d + per }
          }
          if (best > lam * (T.split + T.fill)) {
            // four 4x4 blocks: painted into cur as they are chosen, the next one predicts from them
            let J = lam * T.split, Ds = 0, types = 0, mul = 1
            const sx = vx, syy = vy, sub = []
            for (let k = 0; k < 4 && J < best; k++, mul *= 6) {
              const X = x + (k & 1) * 4, Y = y + (k >> 1) * 4, oo = Y * S + X
              let d = dPrev(oo, oo, 4, Infinity), bj = d, t = 0, a = []
              if (bj > lam * Math.min(T.fill, T.copy)) {
                const w = samples(oo, 1)
                if (!key) {
                  search(X, Y, 4, [vx, vy, kx, ky, bx, by], 2)
                  if (V.j + lam * T.copy < bj) { bj = V.j + lam * T.copy; t = 1; a = [V.x, V.y]; d = V.d }
                }
                const q = fillBest(w, 0)
                if (q[1] + lam * T.fill < bj) { bj = q[1] + lam * T.fill; t = 2; a = [q[0]]; d = q[1] }
                if (bj > lam * T.tile) {
                  pattern()
                  if (P.j + lam * T.two < bj) { bj = P.j + lam * T.two; t = 3; a = [P.a, P.b, P.m]; d = P.d }
                  let tj = Infinity
                  if (NT) { bestTile(oo, w, bj - lam * T.tile); if (B.k >= 0) tj = B.j + lam * T.tile }
                  if (Math.min(bj, tj) > lam * T.four) {
                    four(oo)
                    if (Q.j + lam * T.four < bj) { bj = Q.j + lam * T.four; t = 4; a = [...Q.c, ...Q.r]; d = Q.d }
                  }
                  if (collect && t >= 3) { const v = new Float32Array(50); for (let q = 0; q < 16; q++) v.set(src.subarray((oo + (q >> 2) * S + (q & 3)) * 3, (oo + (q >> 2) * S + (q & 3)) * 3 + 3), q * 3); v[48] = bj / lam; v[49] = lam; seen.push(v) }
                  if (tj < bj) { gain[B.k] += (bj - tj) / lam; bj = tj; t = 5; a = [B.k]; d = B.d }
                }
              }
              if (t === 0) copy(oo, oo, 4)
              else if (t === 1) { copy(oo, oo + a[1] * S + a[0], 4); vx = a[0]; vy = a[1] }
              else if (t === 2) paint(oo, 4, a[0], 0, 0, 0)
              else if (t === 3) paint(oo, 4, a[0], a[1], a[2], 0)
              else if (t === 5) { for (let q = 0; q < 16; q++) cur[oo + (q >> 2) * S + (q & 3)] = tiles[a[0] * 16 + q] }
              else for (let r = 0; r < 4; r++) for (let q = 0; q < 4; q++) cur[oo + r * S + q] = a[4 * 0 + (((a[4 + r] >> q) & 1) | (((a[4 + r] >> (q + 4)) & 1) << 1))]
              sub.push(a)
              types += t * mul
              J += bj; Ds += d
            }
            if (J < best && types && sub.length === 4) { best = J; m = 5 + types; ar.length = 0; for (const a of sub) ar.push(a); D = Ds } else {
              vx = sx; vy = syy
              copy(off, off, 8)
            }
          }
        }
        if (m === 1 || m === 2) { copy(off, off + by * S + bx, 8); ar.push(bx, by); vx = bx; vy = by }
        else if (m === 3) paint(off, 8, ar[0], 0, 0, 0)
        else if (m === 4) paint(off, 8, ar[0], ar[1], ar[2], 1)
      }
      mode[i] = m
      left = m === 0 ? 0 : m < 3 ? 1 : m < 5 ? 2 : 3
      sse += D
    }

    // words
    frameAt.push(sy.length)
    let way = 0, run = 0, any = 0
    const M = mbw * mbh, WAY = 32768
    const put = (code) => { if (run > 31) { sy.push(FAR, run); run = 0 } sy.push((run << 11) | code); run = 0; any = 1 }
    for (let i = 0; i < M;) {
      const m = mode[i], ar = args[i], mx = i % mbw
      if (m === 0) { run++; i++; continue }
      if (m < 3) {
        const to = ar[1] * S + ar[0]
        let n = 1
        while (mx + n < mbw && n < 200 && (mode[i + n] === 1 || mode[i + n] === 2) && args[i + n][0] === ar[0] && args[i + n][1] === ar[1]) n++
        if (to === way) put(AGAIN + n - 1); else { put(COPY + n - 1); sy.push(to + WAY); way = to }
        i += n
        continue
      }
      if (m === 3) put(FILL + ar[0])
      else if (m === 4) { put(TWO); sy.push(ar[0] | ((ar[0] ^ ar[1]) << 8), ar[2]) }
      else {
        put(m - 5)
        for (let k = 0, t = m - 5; k < 4; k++, t = (t / 6) | 0) {
          const a = ar[k], ty = t % 6
          if (ty === 1) sy.push(a[1] * S + a[0] + WAY)
          else if (ty === 2) sy.push(a[0])
          else if (ty === 3) sy.push(a[0] | ((a[0] ^ a[1]) << 8), a[2])
          else if (ty === 5) sy.push(a[0] * 4)
          else if (ty === 4) {
            let l = 0, h = 0
            for (let r = 0; r < 4; r++) { l |= (a[4 + r] & 15) << (r * 4); h |= (a[4 + r] >> 4) << (r * 4) }
            sy.push(a[0] | ((a[0] ^ a[1]) << 8), (a[0] ^ a[2]) | ((a[0] ^ a[1] ^ a[2] ^ a[3]) << 8), l, h)
          }
        }
      }
      i++
    }
    sy.push(END)
    for (let y = 0; y < H; y++) cur[y * S] = 0
    if (!any && !key) sy.length = frameAt[f]
    for (let p = 0; p < S * H; p += 1) if (weight[p]) { err += Math.sqrt(dPal(p, cur[p])); errN++ }
    if (keep) recon.push(checksums(cur))
    prev.set(cur)
    lastVec.set(mbVec)
  }
  frameAt.push(sy.length)
  return { sy: Uint16Array.from(sy), frameAt, recon, err, errN, gain, seen }
}

/** Book of tiles for a scene, from the blocks that were expensive. Only tiles that save more than their 16 bytes stay. */
function trainTiles(seen, near, price) {
  const MAX = 1024, step = Math.max(1, seen.length / 14000), X = []
  for (let i = 0; i < seen.length; i += step) X.push(seen[i | 0])
  const n = X.length, K = Math.min(MAX, n >> 3)
  if (K < 8) return new Uint8Array(0)
  X.sort((a, b) => a[0] + a[21] + a[45] - b[0] - b[21] - b[45])
  let C = []
  for (let k = 0; k < K; k++) C.push(Float32Array.from(X[((k + 0.5) * n / K) | 0].subarray(0, 48)))
  const save = new Float64Array(K)
  for (let it = 0; it < 6; it++) {
    const sum = C.map(() => new Float64Array(49)), mean = C.map((c) => { let m = 0; for (let z = 0; z < 48; z += 3) m += c[z]; return m / 16 })
    save.fill(0)
    for (const x of X) {
      let best = Infinity, at = 0, m = 0
      for (let z = 0; z < 48; z += 3) m += x[z] / 16
      for (let k = 0; k < K; k++) {
        const g = mean[k] - m
        if (g * g * 16 >= best) continue
        const c = C[k]
        let d = 0
        for (let z = 0; z < 48; z++) { const e = x[z] - c[z]; d += e * e; if ((z & 15) === 15 && d >= best) break }
        if (d < best) { best = d; at = k }
      }
      const g = x[48] - best / x[49] - price
      if (g > 0) save[at] += g * step
      const s = sum[at], w = (g > 0 ? 1 : 0.1) / x[49] // blocks a tile cannot serve anyway should not pull it
      s[48] += w
      for (let z = 0; z < 48; z++) s[z] += x[z] * w
    }
    if (it < 5) C.forEach((c, k) => { if (sum[k][48]) for (let z = 0; z < 48; z++) c[z] = sum[k][z] / sum[k][48]; else c.set(X[(Math.imul(k + it * 7, 2654435761) >>> 0) % n].subarray(0, 48)) })
  }
  const keep = [...save.keys()].filter((k) => save[k] > 128 * 1.1).sort((a, b) => save[b] - save[a])
  const out = new Uint8Array(keep.length * 16)
  keep.forEach((k, j) => { for (let i = 0; i < 16; i++) out[j * 16 + i] = near(C[k][i * 3], C[k][i * 3 + 1], C[k][i * 3 + 2]) })
  return out
}
function pruneTiles(tiles, gain) {
  const keep = [...gain.keys()].filter((k) => gain[k] > 128).sort((a, b) => gain[b] - gain[a]), out = new Uint8Array(keep.length * 16)
  keep.forEach((k, j) => out.set(tiles.subarray(k * 16, k * 16 + 16), j * 16))
  return out
}

/**
 * src: { path, n } from readFrames(), g: geometry(). Returns { file: Uint8Array, stats }.
 */
export async function encode(src, g, opt = {}) {
  const { fps = 12, kbps = 15, lam: fixed = 0, audio = { data: new Uint8Array(0), frame: 0 }, title = '', thumb = new Uint8Array(0), keySec = 15, alpha = 1, slow = 1, log = () => {} } = opt
  const { S, H, weight } = g
  const n = src.n, base = { S, H, weight, raw: src.path, alpha, slow }
  let starts
  try { starts = scenes(base, n, fps, Math.round(keySec * fps)) } finally { forget(src.path) } // the workers open it themselves
  const segs = starts.map((start, i) => ({ start, end: starts[i + 1] ?? n, tiles: new Uint8Array(0) }))
  const pool = makePool({ ...base, segs })
  try {
  await Promise.all(segs.map(async (s, i) => Object.assign(s, await pool.run({ prep: i }))))
  /** The whole clip once: scenes in parallel. */
  const run = async (lam, keep = false, train = '', part = 1) => {
    const parts = await Promise.all(segs.map((_, i) => pool.run({ seg: i, pal: segs[i], lam, keep, train, max: part < 1 ? Math.max(8, Math.ceil((segs[i].end - segs[i].start) * part)) : 1e9 })))
    const r = { words: 0, err: 0, errN: 0, sy: [], frameAt: [], recon: [], lam }
    let base = 0
    for (const p of parts) {
      r.words += p.words
      r.err += p.err; r.errN += p.errN
      if (keep) { for (let f = 0; f < p.frameAt.length - 1; f++) r.frameAt.push(p.frameAt[f] + base); r.sy.push(p.sy); base += p.sy.length; r.recon.push(...p.recon) }
    }
    if (keep) { r.frameAt.push(base); const all = new Uint16Array(base); let q = 0; for (const y of r.sy) { all.set(y, q); q += y.length } r.sy = all }
    r.err /= r.errN
    r.bytes = r.words * 2 + n * 14
    for (const s of segs) r.bytes += 772 + s.tiles.length
    if (train) segs.forEach((s, i) => { s.tiles = parts[i].tiles })
    log(`lambda ${lam.toFixed(1)}: ${(r.bytes / 1024).toFixed(1)} KB, error ${r.err.toFixed(2)}`)
    return r
  }
  const target = (kbps * 1024 * n) / fps
  let lam = fixed || 60
  let r = await run(lam, false, 'new')
  if (!fixed) lam *= (r.bytes / target) ** 1.3
  r = await run(lam, false, 'prune')
  const full = r.bytes
  if (!fixed) {
    // several lambdas at once, then between the two that bracket the target
    const l0 = lam * (r.bytes / target) ** 1.3
    // on the first part of every scene, scaled by what the pass before spent there
    const part = n > 60 ? Math.min(0.4, 600 / n) : 1
    const tries = await Promise.all([l0 * 0.75, l0, l0 * 1.33, lam].map((l) => run(l, false, '', part)))
    const ref = tries.pop()
    for (const t of tries) t.bytes *= full / ref.bytes
    let a = tries[0], b = tries[2]
    for (const t of tries) { if (t.bytes >= target && t.lam > a.lam) a = t; if (t.bytes <= target && t.lam < b.lam) b = t }
    const at = a === b || a.bytes === b.bytes ? 0 : Math.log(target / a.bytes) / Math.log(b.bytes / a.bytes)
    lam = a.lam * (b.lam / a.lam) ** Math.min(2, Math.max(-1, at))
  }
  r = await run(lam, true)

  // ─── file ───
  const al = (n) => (n + 3) & ~3
  const pSeg = HEAD, pOff = pSeg + segs.length * 4, dataAt = pOff + 4 * (n + 1)
  const chunks = []
  const offs = []
  let at = dataAt, writes = 0
  for (let f = 0; f < n; f++) {
    offs.push(at)
    const key = segs.some((s) => s.start === f), same = r.frameAt[f] === r.frameAt[f + 1]
    const w = [(key ? 1 : 0) | (same ? 2 : 0)]
    if (key) {
      const s = segs.find((q) => q.start === f), d = Buffer.alloc(774 + s.tiles.length)
      d.set(s.rgb)
      d.writeUInt32BE(crc32(s.rgb, crc32(Buffer.from('PLTE'))), 768)
      d.writeUInt16LE(s.tiles.length >> 4, 772)
      d.set(s.tiles, 774)
      for (let i = 0; i < d.length; i += 2) w.push(d.readUInt16LE(i))
    }
    if (!same) {
      writes++
      for (let i = 0; i < 8; i += 2) w.push(r.recon[f][i] | (r.recon[f][i + 1] << 8))
      w.push(...r.sy.subarray(r.frameAt[f], r.frameAt[f + 1]))
    }
    chunks.push(Uint16Array.from(w))
    at += w.length * 2
  }
  offs.push(at)
  const name = Buffer.from(title, 'utf8').subarray(0, 120), pThumb = al(at) + audio.data.length, pName = pThumb + thumb.length
  const file = new Uint8Array(pName + name.length), dv = new DataView(file.buffer)
  const u16 = (p, x) => dv.setUint16(p, x, true), u32 = (p, x) => dv.setUint32(p, x, true)
  u32(0, MAGIC); u16(4, S); u16(6, H); u16(8, Math.round(fps * 100)); u16(10, fps < 65 ? Math.round(fps * 1000) : 0); u32(12, n)
  u32(16, audio.data.length ? al(at) : 0); u32(20, audio.data.length); u32(24, dataAt); u16(28, segs.length); u16(30, 0)
  u16(32, audio.frame); u16(34, 3600); u16(36, g.w); u16(38, g.h)
  u32(40, chunks.reduce((m, c) => Math.max(m, c.length * 2), 0))
  u32(48, thumb.length ? pThumb : 0); u32(52, thumb.length); u32(56, pName); u32(60, name.length)
  segs.forEach((q, i) => u32(pSeg + i * 4, q.start))
  offs.forEach((o, i) => u32(pOff + i * 4, o))
  chunks.forEach((c, i) => file.set(new Uint8Array(c.buffer), offs[i]))
  file.set(audio.data, al(at))
  file.set(thumb, pThumb)
  file.set(name, pName)

  verify(file)
  return { file, stats: { frames: n, fps, header: dataAt, video: at - dataAt, error: r.err, lambda: lam, scenes: starts, tiles: segs.map((q) => q.tiles.length >> 4), writes, words: r.sy.length } }
  } finally { pool.close() }
}

/** Run the watch decoder over the file. The checksums were made from the encoder's own pictures, so they prove every pixel. */
export function verify(file) {
  const v = parseHeader(file.buffer.slice(0, new DataView(file.buffer).getUint32(24, true)))
  const dec = createDecoder(v), W = new Uint16Array(file.buffer.slice(0, v.offs[v.n]))
  for (let f = 0; f < v.n; f++) {
    if (!dec.decode(W, v.offs[f] >> 1)) continue
    const want = checksums(dec.bytes.subarray(dec.rows, dec.rows + dec.size))
    for (let i = 0; i < 8; i++) if (dec.bytes[dec.rows + dec.size + i] !== want[i]) throw new Error(`frame ${f} does not decode to the picture it was made from`)
  }
}

// ─── worker threads: one scene at one lambda per job ───
function makePool(data) {
  const n = Math.max(1, Math.min(+process.env.DCV_THREADS || 8, availableParallelism() - 2))
  const idle = [], queue = [], all = []
  const next = () => { while (idle.length && queue.length) { const w = idle.pop(), q = queue.shift(); w.q = q; w.postMessage(q.job) } }
  for (let i = 0; i < n; i++) {
    const w = new Worker(new URL(import.meta.url), { workerData: { dcv: data } })
    w.on('message', (m) => { const q = w.q; w.q = null; idle.push(w); q.ok(m); next() })
    w.on('error', (e) => { if (w.q) w.q.no(e); for (const q of queue.splice(0)) q.no(e) })
    all.push(w); idle.push(w)
  }
  return { run: (job) => new Promise((ok, no) => { queue.push({ job, ok, no }); next() }), close: () => all.forEach((w) => w.terminate()) }
}
if (!isMainThread && workerData && workerData.dcv) {
  const ctx = workerData.dcv, nears = []
  parentPort.on('message', (j) => {
    if (j.prep !== undefined) {
      const s = ctx.segs[j.prep]
      const imp = importance(ctx, s.start, s.end)
      const some = [], len = s.end - s.start, step = Math.max(1, len / 48)
      for (let f = 0; f < len; f += step) some.push(labAt(ctx, s.start + (f | 0), new Float32Array(ctx.S * ctx.H * 3)))
      return parentPort.postMessage({ ...makePalette(some, ctx.weight), imp })
    }
    const near = nears[j.seg] || (nears[j.seg] = makeNearest(j.pal.lab))
    const r = pass(ctx, { ...j.pal, near }, j.lam, j.pal.tiles, j.train === 'new', j.max, j.keep)
    if (j.train) r.tiles = j.train === 'new' ? trainTiles(r.seen, near, prices(ctx.slow).tile) : pruneTiles(j.pal.tiles, r.gain)
    r.seen = null
    r.words = r.sy.length
    if (!j.keep) { r.sy = r.recon = r.frameAt = null }
    parentPort.postMessage(r)
  })
}
