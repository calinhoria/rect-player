// The real player on a pretend watch with a virtual clock and canvases of real pixels: node --test
// film.dcv: 20 s with sound; film.json: checksums of what the encoder means the watch to show, for some pictures.
import { registerHooks } from 'node:module'
import { readFileSync } from 'node:fs'
import { crc32, inflateSync } from 'node:zlib'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const U = globalThis.U = { fds: new Map(), t: 0, q: [], files: new Map(), room: Infinity, write: 0.23, rect: 0.0965, image: 3, screen: 10 }
const FS = `const U = globalThis.U, open = U.fds, key = (p) => p.replace('data://', ''); let id = 0
const used = () => { let n = 0; for (const [k, f] of U.files) if (k !== 'film') n += f.length; return n }
export const O_CREAT = 1, O_RDONLY = 0, O_RDWR = 2, O_TRUNC = 4, mkdirSync = () => 0, closeSync = ({ fd }) => { if (!open.delete(fd)) throw new Error('closed twice'); U.open = open.size; return 0 }
export const openSync = ({ path, flag }) => { const k = key(path); if (flag & 1) U.files.set(k, Buffer.alloc(0)); else if (!U.files.has(k)) return -1; open.set(++id, k); U.open = open.size; return id }
export const openAssetsSync = openSync
export const statSync = ({ path }) => { const f = U.files.get(key(path)); return f && { size: f.length } }
export const readSync = ({ fd, buffer, options: o }) => { const f = U.files.get(open.get(fd)); new Uint8Array(buffer, o.offset, o.length).set(f.subarray(o.position, o.position + o.length)); return o.length }
export const writeSync = ({ fd, buffer, options: o }) => { if (used() + o.length > U.room) return 0; const k = open.get(fd); U.files.set(k, Buffer.concat([U.files.get(k), Buffer.from(buffer.slice(o.offset, o.offset + o.length))])); U.t += (o.length / 1024) * U.write; U.wrote += o.length; return o.length }
export const readdirSync = ({ path }) => [...U.files.keys()].filter((k) => k.startsWith(key(path) + '/')).map((k) => k.slice(key(path).length + 1))
export const rmSync = ({ path }) => (U.files.delete(key(path)) ? 0 : -1)`
const lib = new URL('../lib/', import.meta.url).href
registerHooks({
  resolve: (s, c, next) => (s === '@zos/fs' ? { url: 'sim:fs', shortCircuit: true } : /^\.\/(fsx|dcv)$/.test(s) ? { url: lib + s.slice(2) + '.js', shortCircuit: true } : next(s, c)),
  load: (u, c, next) => (u === 'sim:fs' ? { format: 'module', source: FS, shortCircuit: true } : next(u, c)),
})
const { createPlayer, forget } = await import('../lib/player.js')
const { headerSize, parseHeader } = await import('../lib/dcv.js')
const film = readFileSync(new URL('film.dcv', import.meta.url)), want = JSON.parse(readFileSync(new URL('film.json', import.meta.url), 'utf8'))
const v = parseHeader(film.buffer.slice(film.byteOffset, film.byteOffset + headerSize(film)))
let timers = 0
globalThis.setTimeout = (f, ms) => { U.q.push({ id: ++timers, at: U.t + Math.max(1, ms || 0), f }); return timers }
globalThis.clearTimeout = (id) => { U.q = U.q.filter((q) => q.id !== id) }

const pngs = new Map()
function png(b) {
  if (pngs.has(b)) return pngs.get(b)
  let w, h, pal, data = []
  for (let p = 8; p < b.length;) { const n = b.readUInt32BE(p), t = b.toString('latin1', p + 4, p + 8), d = b.subarray(p + 8, p + 8 + n); if (t === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4) } else if (t === 'PLTE') pal = d; else if (t === 'IDAT') data.push(d); p += 12 + n }
  const r = { w, h, pal, raw: inflateSync(Buffer.concat(data)) }
  pngs.set(b, r)
  return r
}
class Canvas {
  constructor(w, h) { this.w = w; this.h = h; this.px = Buffer.alloc(w * h * 3); this.seen = false }
  drawRect({ x1, y1, x2, y2, color }) {
    assert.ok(x1 >= 0 && y1 >= 0 && x2 < this.w && y2 < this.h && x1 <= x2 && y1 <= y2, 'a rectangle leaves the canvas ' + [x1, y1, x2, y2])
    U.t += U.rect; U.dirty = true
    for (let y = y1; y <= y2; y++) for (let x = x1, q = (y * this.w + x) * 3; x <= x2; x++) { this.px[q++] = color >> 16; this.px[q++] = color >> 8; this.px[q++] = color }
  }
  drawImage({ x, y, w, h, image }) {
    U.t += U.image; U.dirty = true
    assert.equal(this.seen, false, 'a start picture is drawn beside the screen')
    const f = U.files.get(image.replace('data://', ''))
    assert.ok(f && f.length > 1000, 'no picture ' + image)
    const p = png(f)
    for (let j = Math.max(0, y); j < Math.min(this.h, y + h); j++) for (let i = Math.max(0, x); i < Math.min(this.w, x + w); i++) { const c = p.raw[Math.floor(((j - y) * p.h) / h) * (p.w + 1) + 1 + Math.floor(((i - x) * p.w) / w)] * 3, q = (j * this.w + i) * 3; this.px[q] = p.pal[c]; this.px[q + 1] = p.pal[c + 1]; this.px[q + 2] = p.pal[c + 2] }
  }
}
function watch(o = {}) {
  U.fds.clear()
  Object.assign(U, { t: 1000, q: [], files: new Map([['film', film]]), room: Infinity, wrote: 0, rect: 0.0965, screen: 10, open: 0 }, o)
  const w = { events: [], sounds: [], heard: null, check: null }
  w.player = createPlayer({ play(f, go) { w.stopped = false; w.sounds.push(f); setTimeout(() => { w.heard = U.t; go(true) }, 120) }, stop() { w.stopped = true } }, { phase: (p) => w.events.push(p), error: (m) => { w.error = m } }, () => U.t)
  w.stage = (cw = 432, ch = 240, box = { x: 0, y: 0, w: cw, h: ch }, side = false) => { const canvases = [new Canvas(cw, ch), new Canvas(cw, ch)]; return w.st = { canvases, w: cw, h: ch, box, side, show(c) { c.seen = true; w.front = c }, hide(c) { c.seen = false } } }
  /** Let the watch run; every turn that drew something also costs the time of the screen. */
  w.run = (ms, until) => {
    const end = U.t + ms
    while (U.q.length && !w.error && !(until && until())) {
      U.q.sort((a, b) => a.at - b.at || a.id - b.id)
      if (U.q[0].at > end) break
      const q = U.q.shift()
      U.t = Math.max(U.t, q.at)
      q.f()
      if (w.check) w.check()
      if (U.dirty) { U.dirty = false; U.t += U.screen }
    }
    assert.equal(w.error, undefined)
    if (!until) U.t = Math.max(U.t, end)
  }
  w.open = (stage) => { const r = w.player.load('film', false, 'film1'); w.player.view(stage || w.stage()); return r }
  w.playing = () => { w.run(5000, () => w.player.phase === 'play'); assert.equal(w.player.phase, 'play') }
  return w
}
const upright = (c) => { const b = Buffer.alloc(c.px.length); for (let y = 0; y < 240; y++) for (let x = 0; x < 432; x++) { const p = (x * c.w + 239 - y) * 3, q = (y * 432 + x) * 3; b[q] = c.px[p]; b[q + 1] = c.px[p + 1]; b[q + 2] = c.px[p + 2] } return b }

for (const side of [false, true]) test(`every picture in time and exactly as the encoder means it, ${side ? 'sideways' : 'upright'}; the second time nothing is written`, () => {
  const w = watch(), stage = () => (side ? w.stage(240, 432, undefined, true) : w.stage())
  let compared = 0
  w.check = () => { const k = String(w.player.info ? w.player.info.k : -1); if (want[k] !== undefined && w.last !== k) { w.last = k; assert.equal(crc32(side ? upright(w.front) : w.front.px), want[k], 'picture ' + k); compared++ } }
  const r = w.open(stage())
  assert.ok(Math.abs(r.duration - v.n / v.fps) < 1e-9)
  w.playing()
  w.run(60000, () => w.player.phase === 'done')
  const s = w.player.stat
  assert.equal(w.player.phase, 'done'); assert.equal(s.skipped, 0); assert.equal(s.shown, v.n - 1) // the first one is there before the clock starts
  assert.ok(s.longest < 70, 'longest gap ' + s.longest); assert.ok(compared >= Object.keys(want).length - 1, 'compared ' + compared)
  assert.ok(Math.abs(U.t - w.heard - r.duration * 1000) < 60, 'the end comes with the end of the sound')
  assert.ok(w.stopped)
  U.wrote = 0; w.last = ''
  w.player.load('film', false, 'film1'); w.player.view(stage()); w.playing(); w.run(60000, () => w.player.phase === 'done')
  assert.equal(U.wrote, 0); assert.equal(w.player.stat.copied, 0)
  w.player.unload(); assert.equal(U.open, 0, 'all files are closed')
  forget('film1'); assert.deepEqual([...U.files.keys()], ['film'], 'nothing stays of a deleted clip')
})

test('the two views that fill the screen draw inside the canvas and spare what is cut off', () => {
  const w = watch(), k = 514 / 240, all = Math.round(432 * k)
  let calls = 0
  const st = w.stage(432, 514, { x: Math.round((432 - all) / 2), y: 0, w: all, h: 514 }), draw = Canvas.prototype.drawRect
  for (const c of st.canvases) c.drawRect = function (p) { calls++; draw.call(this, p) }
  w.open(st); w.playing(); w.run(60000, () => w.player.phase === 'done')
  assert.equal(w.player.stat.skipped, 0)
  assert.ok(calls / v.n < 220, 'rectangles a picture: ' + calls / v.n)
  const x = watch()
  x.open(x.stage(432, 514, { x: 0, y: Math.round((514 - 432 * 1.8) / 2), w: 432, h: Math.round(432 * 1.8) }, true)); x.playing(); x.run(60000, () => x.player.phase === 'done')
  assert.equal(x.player.stat.skipped, 0)
})

test('pause keeps the picture, going on starts the sound at the same moment', () => {
  const w = watch()
  w.open(); w.playing(); w.run(5000)
  w.player.pause()
  const at = w.player.position, k = w.player.info.k, seen = crc32(w.front.px)
  assert.ok(w.stopped && Math.abs(at - 5) < 0.1); assert.equal(w.player.phase, 'pause')
  w.run(3000); assert.equal(crc32(w.front.px), seen); assert.equal(w.player.position, at)
  w.player.resume(); w.playing()
  const f = +/_(\d+)\.mp3$/.exec(w.sounds.at(-1))[1]
  assert.ok(Math.abs((f * v.audioFrameUs) / 1e6 - at) < 0.05); assert.ok(U.files.has('fr/film1_0.mp3'), 'the whole sound stays')
  w.run(2000); assert.ok(w.player.info.k - k > 40); assert.equal(w.player.stat.skipped, 0)
  w.run(60000, () => w.player.phase === 'done'); assert.equal(w.player.phase, 'done')
  w.player.resume(); w.playing(); assert.ok(w.player.position < 0.5, 'from the start again')
})

test('a jump lands on the nearest start of a scene; another view goes on in the same scene', () => {
  const w = watch(), start = (s) => v.table[s * 6] / v.fps
  w.open(); w.playing(); w.run(1000)
  w.player.seek(12); w.playing()
  const near = Array.from({ length: v.scenes }, (_, s) => start(s)).reduce((a, b) => (Math.abs(b - 12) < Math.abs(a - 12) ? b : a))
  assert.ok(Math.abs(w.player.position - near) < 0.1, w.player.position + ' ' + near)
  w.run(1000)
  const s = w.player.info.scene
  w.player.view(w.stage(240, 432, undefined, true)); w.playing()
  assert.equal(w.player.info.scene, s)
  w.run(500); w.player.pause()
  const n = w.sounds.length
  w.player.view(w.stage()); w.run(3000)
  assert.equal(w.player.phase, 'pause'); assert.equal(w.sounds.length, n, 'a paused video stays quiet')
  w.player.resume(); w.playing(); w.run(300); assert.equal(w.player.info.scene, s)
})

test('a video left in the middle goes on in the scene it was in', () => {
  const w = watch(), i = v.table[2 * 6] + 30
  w.player.load('film', false, 'film1', i / v.fps); w.player.view(w.stage()); w.playing()
  assert.equal(w.player.info.scene, 2); assert.ok(Math.abs(w.player.position - v.table[2 * 6] / v.fps) < 0.1)
  const f = +/_(\d+)\.mp3$/.exec(w.sounds.at(-1))[1]
  assert.ok(Math.abs((f * v.audioFrameUs) / 1e6 - v.table[2 * 6] / v.fps) < 0.1, 'the sound too')
  w.player.load('film', false, 'film1', 999); w.player.view(w.stage()); w.playing() // a place that cannot be
})

test('a watch that is too slow leaves out scenes and never the sound', () => {
  for (const rect of [0.16, 0.3]) {
    const w = watch({ rect })
    const r = w.open()
    w.playing(); w.run(60000, () => w.player.phase === 'done')
    assert.equal(w.player.phase, 'done'); assert.ok(w.player.stat.skipped > 0)
    assert.ok(Math.abs(U.t - w.heard - r.duration * 1000) < 2500, 'over at ' + (U.t - w.heard))
  }
  const w = watch({ rect: 0.3 }) // pause while it waits for a scene
  w.open(); w.playing(); w.run(20000, () => w.player.stat.jumps > 0); w.player.pause(); w.player.resume(); w.playing(); w.run(500); w.player.unload(); assert.equal(U.open, 0)
})

test('without room the pictures of other clips go; when that does not help it says so', () => {
  const w = watch({ room: 900000 })
  for (let i = 0; i < 16; i++) U.files.set(`sp${i}/other_${i}.png`, Buffer.alloc(50000))
  w.open(); w.playing(); w.run(60000, () => w.player.phase === 'done')
  assert.equal(w.player.phase, 'done'); assert.ok(![...U.files.keys()].some((k) => k.includes('other')))
  const x = watch({ room: 30000 })
  x.open(); try { x.run(5000) } catch (e) {}
  assert.equal(x.error, 'storage full'); assert.equal(x.player.phase, 'error'); x.player.unload(); assert.equal(U.open, 0)
})
