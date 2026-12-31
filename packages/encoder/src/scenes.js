// Pictures -> a DCV3 clip (docs/FORMAT.md). The film is cut into scenes; every scene starts from a ready picture and goes on in
// rectangles, so scenes do not depend on each other and are encoded side by side while the film is still being read.
import { execFile, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { availableParallelism } from 'node:os'
import { join } from 'node:path'
import { crc32, deflateSync } from 'node:zlib'
import { GRID_H as H, GRID_W as W, HEAD, LOAD, MAGIC } from '../../codec/dcv.js'

// what a Bip Max does (measured): a rectangle takes 0.0965 ms, the screen about 10, and some time has to stay free
const CALL_MS = 0.0965, REST_MS = 14.7, MAX_CALLS = 280
const LOAD_AT = 2, LOAD_COST = 150, CUT_COST = 40 // the picture of a scene in which the next start picture is drawn; what that and the cut cost, in rectangles
const LONGEST = 8, SHORTEST = 4 // seconds, pictures: a jump in the film goes to the start of a scene, so no scene may be long
const FACE = 8, LOOK = 6 // a mistake in a face counts so many times; faces are looked for in every 6th picture

const native = new URL('../native/', import.meta.url).pathname
/** The three C programs, compiled when they are missing or older than their source. */
function tools() {
  mkdirSync(native + 'bin', { recursive: true })
  for (const t of ['rects', 'faces', 'start']) {
    const src = native + t + '.c', bin = native + 'bin/' + t
    if (existsSync(bin) && statSync(bin).mtimeMs > statSync(src).mtimeMs) continue
    const r = spawnSync('cc', ['-O3', '-ffast-math', '-march=native', '-o', bin, src, '-lm'], { encoding: 'utf8' })
    if (r.error || r.status) throw new Error('a C compiler is needed (on a Mac: xcode-select --install): ' + (r.error ? r.error.message : r.stderr.slice(-300)))
  }
}
/** At low priority: the computer stays usable. */
const run = (name, args, env) => new Promise((ok, no) => execFile('nice', ['-n', '15', native + 'bin/' + name, ...args], { env: { ...process.env, ...env }, maxBuffer: 1 << 28 }, (e, out) => (e ? no(new Error(name + ' failed: ' + String(e.message).slice(-300))) : ok(out))))

const chunk = (t, d) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length); b.write(t, 4); d.copy(b, 8); b.writeUInt32BE(crc32(b.subarray(4, 8 + d.length)), 8 + d.length); return b }
export function png(w, h, palette, pixels) {
  const head = Buffer.alloc(13), raw = Buffer.alloc((w + 1) * h)
  head.writeUInt32BE(w); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 3
  for (let y = 0; y < h; y++) pixels.copy(raw, y * (w + 1) + 1, y * w, (y + 1) * w)
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('PLTE', palette), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))])
}
/** A quarter clockwise: point (x, y) goes to column H - 1 - y of row x. */
function quarter(a) {
  const b = Buffer.alloc(W * H)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) b[x * H + H - 1 - y] = a[y * W + x]
  return b
}

const overlap = (a, b) => {
  const w = Math.min(a[2], b[2]) - Math.max(a[0], b[0]), h = Math.min(a[3], b[3]) - Math.max(a[1], b[1]), s = w * h
  return w > 0 && h > 0 ? s / ((a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - s) : 0
}
/** Lines "picture x y x2 y2" for n pictures, out of the places the face finder reports ("picture row column size score"). */
export function faceBoxes(text, n) {
  const found = [], boxes = []
  for (let k = 0; k < n; k += LOOK) found.push([])
  for (const l of text.split('\n')) if (l) { const [k, r, c, z, q] = l.split(' ').map(Number); found[k / LOOK].push([c - z / 2, r - z / 2, c + z / 2, r + z / 2, q]) }
  for (let i = 0; i < found.length; i++) { // together with the ones looked at before and after it
    const near = found.slice(Math.max(0, i - 1), i + 2)
    let d = near.flat().sort((a, b) => b[4] - a[4])
    boxes.push([])
    while (d.length) {
      const best = d[0], same = d.filter((q) => overlap(best, q) > 0.2)
      d = d.filter((q) => overlap(best, q) <= 0.2)
      if (same.reduce((s, q) => s + q[4], 0) / near.length > 3) boxes[i].push([0, 1, 2, 3].map((j) => same.reduce((s, q) => s + q[j], 0) / same.length))
    }
  }
  let out = ''
  for (let k = 0; k < n; k++) for (const [x, y, x2, y2] of boxes[Math.min(boxes.length - 1, Math.round(k / LOOK))]) {
    const e = (x2 - x) / 8
    out += `${k} ${Math.max(0, Math.floor(x - e))} ${Math.max(0, Math.floor(y - e))} ${Math.min(W, Math.floor(x2 + e))} ${Math.min(H, Math.floor(y2 + e))}\n`
  }
  return out
}

async function encodeScene(p, n, calls, more, shown) {
  await run('start', [p + '.rgb', p + '.pal', p + '.start', p + '.idx'])
  writeFileSync(p + '.faces', faceBoxes(String(await run('faces', [native + 'facefinder', p + '.rgb', '0', String(n), String(LOOK), '24'])), n))
  const at = more ? Math.min(LOAD_AT, n - 1) : -1
  await run('rects', [p + '.rgb', String(calls), p + '.bin', ...(shown ? [p + '.out'] : [])], { IMG: p + '.start', PAL: p + '.pal', FACES: p + '.faces', FW: String(FACE), K: '12', MING: '3000', SNAP: '1', CUT: String(CUT_COST), ...(more ? { LESS: `${at}:${LOAD_COST}` } : {}) })
  const bin = readFileSync(p + '.bin'), pal = readFileSync(p + '.pal'), idx = readFileSync(p + '.idx'), few = idx.subarray(0, 384), pixels = idx.subarray(384)
  const frames = []
  for (let q = 0; q < bin.length;) { const k = bin.readUInt16LE(q), b = Buffer.from(bin.subarray(q, q + 2 + k * 4)); if (frames.length === at) b.writeUInt16LE(k | LOAD, 0); frames.push(b); q += b.length }
  if (frames.length !== n) throw new Error('a scene came back incomplete')
  const colours = Buffer.alloc(1024)
  for (let i = 0; i < 256; i++) colours.writeUInt32LE((pal[i * 3] << 16) | (pal[i * 3 + 1] << 8) | pal[i * 3 + 2], i * 4)
  const s = { n, frames, colours, upright: png(W, H, few, pixels), turned: png(H, W, few, quarter(pixels)), shown: shown && readFileSync(p + '.out') }
  await Promise.all(['.rgb', '.pal', '.start', '.idx', '.faces', '.bin', '.out'].map((e) => rm(p + e, { force: true })))
  return s
}

/**
 * pictures: async iterable of Buffers, raw RGB, in pieces of any size. log(pictures done) after every scene.
 * shown: also return what the watch will show, as raw RGB (for tests). Result: { file, stats }.
 */
export async function encode(pictures, dir, { fps, w, h, audio = { data: new Uint8Array(0), frame: 0 }, title = '', thumb = new Uint8Array(0), log = () => {}, shown = false }) {
  tools()
  const size = W * H * 3, calls = Math.max(100, Math.min(MAX_CALLS, Math.floor((1000 / fps - REST_MS) / CALL_MS))), longest = Math.round(LONGEST * fps)
  const width = Math.max(1, Math.min(3, availableParallelism() - 1)), busy = new Set(), jobs = []
  let scene = [], last = null, rest = Buffer.alloc(0), cut = false, done = 0
  const flush = async (more) => {
    const n = scene.length, p = join(dir, 'scene' + jobs.length)
    writeFileSync(p + '.rgb', Buffer.concat(scene))
    scene = []
    const job = encodeScene(p, n, calls, more, shown).then((s) => { busy.delete(job); done += n; log(done); return s })
    job.catch(() => {}) // reported below, by the one that waits for it
    busy.add(job); jobs.push(job)
    while (busy.size >= width) await Promise.race(busy)
  }
  for await (const piece of pictures) {
    rest = rest.length ? Buffer.concat([rest, piece]) : piece
    let q = 0
    for (; rest.length - q >= size; q += size) {
      const pic = Buffer.from(rest.subarray(q, q + size))
      if (last) {
        let d = 0
        for (let y = 0; y < H; y += 2) for (let i = y * W * 3, e = i + W * 3; i < e; i += 6) d += Math.abs(pic[i] - last[i]) + Math.abs(pic[i + 1] - last[i + 1]) + Math.abs(pic[i + 2] - last[i + 2])
        if (d > 25 * 3 * (W / 2) * (H / 2)) cut = true
        if ((cut && scene.length >= SHORTEST) || scene.length >= longest) { await flush(true); cut = false }
      }
      scene.push(pic)
      last = pic
    }
    rest = q ? Buffer.from(rest.subarray(q)) : rest
  }
  if (!last) throw new Error('this file has no video')
  await flush(false)
  const scenes = await Promise.all(jobs), n = scenes.reduce((a, s) => a + s.n, 0), frames = scenes.flatMap((s) => s.frames)

  const al = (x) => (x + 3) & ~3, name = Buffer.from(title, 'utf8').subarray(0, 120), table = HEAD + scenes.length * 24, data = table + (n + 1) * 4
  let at = data
  const offs = frames.map((f) => { const a = at; at += f.length; return a }), end = at
  at = al(at)
  const places = scenes.map((s) => { const colours = at, up = at + 1024, turned = up + al(s.upright.length); at = turned + al(s.turned.length); return { colours, up, turned } })
  const pAudio = at, pThumb = al(pAudio + audio.data.length), pName = al(pThumb + thumb.length), file = Buffer.alloc(pName + name.length)
  const u32 = (p, x) => file.writeUInt32LE(x, p), u16 = (p, x) => file.writeUInt16LE(x, p)
  u32(0, MAGIC); u16(4, W); u16(6, H); u16(8, Math.round(fps * 100)); u16(10, Math.round(fps * 1000)); u32(12, n)
  u32(16, audio.data.length ? pAudio : 0); u32(20, audio.data.length); u32(24, data); u16(28, scenes.length)
  u16(32, audio.frame); u16(34, 3600); u16(36, w); u16(38, h); u32(40, frames.reduce((a, f) => Math.max(a, f.length), 0))
  u32(48, thumb.length ? pThumb : 0); u32(52, thumb.length); u32(56, pName); u32(60, name.length)
  let first = 0
  scenes.forEach((s, i) => { [first, places[i].colours, places[i].up, s.upright.length, places[i].turned, s.turned.length].forEach((x, j) => u32(HEAD + i * 24 + j * 4, x)); first += s.n })
  offs.forEach((a, i) => u32(table + i * 4, a)); u32(table + n * 4, end)
  frames.forEach((f, i) => f.copy(file, offs[i]))
  scenes.forEach((s, i) => { s.colours.copy(file, places[i].colours); s.upright.copy(file, places[i].up); s.turned.copy(file, places[i].turned) })
  file.set(audio.data, pAudio); file.set(thumb, pThumb); file.set(name, pName)
  const pictureBytes = scenes.reduce((a, s) => a + s.upright.length + s.turned.length, 0)
  return { file, stats: { frames: n, fps, scenes: scenes.length, rectangles: end - data, pictures: pictureBytes, sound: audio.data.length }, shown: shown ? Buffer.concat(scenes.map((s) => s.shown)) : undefined }
}
