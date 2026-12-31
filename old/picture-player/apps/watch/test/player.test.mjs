// The real player and decoder on a pretend watch with a virtual clock: node --test
import { registerHooks } from 'node:module'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const sim = globalThis.sim = { turned: [], t: 0, q: [], files: new Map(), peak: 0, decode: 0, write: 0, spike: null }
const lib = new URL('../lib/', import.meta.url).href, codec = new URL('../../../packages/codec/dcv.js', import.meta.url).href
const FS = `
const S = globalThis.sim, key = (p) => p.replace('data://', '')
let id = 1;  const open = new Map(), at = new Map()
export const O_CREAT = 1, O_RDONLY = 0, O_RDWR = 2, O_TRUNC = 4
export const mkdirSync = () => 0
export const statSync = ({ path }) => { const f = S.files.get(key(path)); return f ? { size: f.length } : undefined }
export const openSync = ({ path, flag }) => { const k = key(path); if (flag & 1) S.files.set(k, new Uint8Array(0)); else if (!S.files.has(k)) return -1; open.set(++id, k); return id }
export const openAssetsSync = openSync
export const closeSync = ({ fd }) => { open.delete(fd); return 0 }
export const readSync = ({ fd, buffer, options: o }) => { const f = S.files.get(open.get(fd)); new Uint8Array(buffer, o.offset, o.length).set(f.subarray(o.position, o.position + o.length)); return o.length }
export const writeSync = ({ fd, buffer, options: o }) => { if (S.room) { let n = 0; for (const f of S.files.values()) n += f.length; if (n + o.length > S.room) return 0 } const k = open.get(fd), a = S.files.get(k), p = at.get(fd) || 0, b = new Uint8Array(Math.max(a.length, p + o.length)); b.set(a); b.set(new Uint8Array(buffer, o.offset, o.length), p); at.set(fd, p + o.length); S.files.set(k, b)
  if (k.endsWith('.png')) { S.count++; if (S.used.has(k) && S.count - S.used.get(k) < 1000) throw new Error('a name used again too soon: ' + k); S.used.set(k, S.count); S.t += S.write; S.frameOf.set(k, S.player.info.next); let n = 0; for (const [p, f] of S.files) if (p.endsWith('.png')) n += f.length; S.peak = Math.max(S.peak, n) } return o.length }
export const writeFileSync = ({ path, data }) => { const k = key(path); S.files.set(k, new Uint8Array(0)); if (S.noWhole) return; const fd = openSync({ path, flag: 3 }); writeSync({ fd, buffer: data, options: { offset: 0, length: data.byteLength } }); open.delete(fd) }
export const renameSync = ({ oldPath, newPath }) => { const a = key(oldPath), f = S.files.get(a); if (S.noRename || !f) return -1; S.t += S.ren || 0; if (a.split('/')[0] !== key(newPath).split('/')[0]) S.moved++; S.files.delete(a); S.files.set(key(newPath), f); return 0 }
export const readdirSync = ({ path }) => [...S.files.keys()].filter((k) => k.startsWith(key(path) + '/')).map((k) => k.slice(key(path).length + 1))
export const rmSync = ({ path }) => (S.t += S.del || 0, S.files.delete(key(path)) ? 0 : -1)`
const DCV = `const S0 = globalThis.sim; export * from '${codec}'; import { createDecoder as make } from '${codec}'
export const createDecoder = (v, n, t) => { S0.turned.push(!!t); const d = make(v, n, t), S = globalThis.sim, f = d.decode; d.decode = (...a) => { S.t += a[0][a[1]] & 1 ? S.key || S.decode : S.decode; return f(...a) }; return d }`
registerHooks({
  resolve(s, c, next) {
    if (s === '@zos/fs') return { url: 'sim:fs', shortCircuit: true }
    if (s === './dcv') return { url: 'sim:dcv', shortCircuit: true }
    if (s === './fsx') return { url: lib + 'fsx.js', shortCircuit: true }
    return next(s, c)
  },
  load(u, c, next) { return u.startsWith('sim:') ? { format: 'module', source: u === 'sim:fs' ? FS : DCV, shortCircuit: true } : next(u, c) },
})
let tid = 0, beat = 0
globalThis.setTimeout = (f, ms) => { sim.q.push({ id: ++tid, at: sim.t + Math.max(1, ms), f }); return tid }
globalThis.clearTimeout = (id) => { sim.q = sim.q.filter((q) => q.id !== id) }
const { createPlayer } = await import('../lib/player.js')
const clip = new Uint8Array(readFileSync(new URL('./sync30.dcv', import.meta.url)))
const FPS = 30, N = 360

function watch({ decode, write, swap = 23, spike = 0, key = 0, del = 7, ren = 1, noRename = false, full, name = 'clip.dcv', data = clip }) {
  Object.assign(sim, { swap: undefined, noWhole: false, room: 0, t: 0, q: [], files: new Map([['download/' + name, data]]), peak: 0, decode, write, key, del, ren, noRename })
  const log = [], sound = []
  let start = null
  const player = createPlayer((src) => {
    assert.ok(sim.files.has(src.replace('data://', '')), 'shows a picture that is on the watch: ' + src)
    log.push({ t: sim.t, frame: sim.frameOf.get(src.replace('data://', '')) })
    sim.t += sim.swap === undefined ? swap : sim.swap
  }, {
    play(file, ok) { assert.ok(sim.files.has(file.replace('data://', ''))); sound.push(+/_(\d+)\.mp3/.exec(file)[1]); const good = !sim.mute; setTimeout(() => { start = sim.t; ok(good) }, 80) },
    stop() {},
  }, { phase() {}, error(m) { sim.error = m } }, () => sim.t, undefined, full)
  sim.player = player
  sim.frameOf = new Map()
  sim.used = new Map()
  sim.count = 0
  sim.moved = 0
  const run = (until) => {
    for (let k = 0; sim.q.length && k < 200000; k++) {
      sim.q.sort((a, b) => a.at - b.at)
      if (until(sim)) return
      const q = sim.q.shift()
      sim.t = Math.max(sim.t, q.at)
      if (spike && start && ++beat % 90 === 0) sim.t += spike
      q.f()
    }
  }
  return { player, log, sound, run, began: () => start }
}
/** Pictures shown after the sound began, against the time they belong to. */
function check(w, from = 0) {
  const p = w.log.filter((l) => l.t >= w.began()), late = p.map((l) => l.t - w.began() + from * 1000 - (l.frame * 1000) / FPS)
  return { shown: p.length, worst: Math.max(...late), early: Math.min(...late) }
}

test('a fast watch shows every picture on time', () => {
  const w = watch({ decode: 3, write: 4 })
  const i = w.player.load('download/clip.dcv', false, 'clip')
  assert.ok(Math.abs(i.w / i.h - 16 / 9) < 0.01)
  w.run(() => w.player.phase === 'done')
  assert.equal(w.player.phase, 'done')
  const c = check(w)
  assert.equal(w.player.info.step, 1)
  assert.ok(c.worst <= 12 && c.early >= -2, JSON.stringify(c))
  assert.equal(w.player.stat.missed, 0)
  assert.ok(sim.t < N * 1000 / FPS + 2500, 'starts within 2.5 s, took ' + sim.t)
})
test('a slow watch keeps an even, lower rate in time with the sound', () => {
  const w = watch({ decode: 8, write: 15 })
  w.player.load('download/clip.dcv', false, 'clip')
  w.run(() => w.player.phase === 'done')
  assert.equal(w.player.phase, 'done')
  const c = check(w)
  assert.equal(w.player.info.step, 2)
  assert.ok(c.worst < 35, JSON.stringify(c))
  assert.equal(w.player.stat.missed, 0)
})
test('a watch that is slower on screen than it measured settles without gaps', () => {
  const w = watch({ decode: 6, write: 8, swap: 26 })
  w.player.load('download/clip.dcv', false, 'clip')
  w.run(() => w.player.phase === 'done')
  assert.equal(w.player.phase, 'done')
  assert.equal(w.player.info.step, 2)
  assert.equal(w.player.stat.missed, 0)
  assert.ok(w.player.stat.late < w.player.stat.shown * 0.1, JSON.stringify(w.player.stat))
})
test('the numbers of the real Bip Max give 15 fps, a slow first picture does not count', () => {
  const w = watch({ decode: 6.6, write: 11.2, swap: 30.7, key: 70 })
  w.player.load('download/clip.dcv', false, 'clip')
  w.run(() => w.player.phase === 'done')
  assert.equal(w.player.phase, 'done')
  assert.equal(w.player.info.step, 2)
  assert.equal(w.player.stat.missed, 0)
  // one 70 ms key frame in each of the 12 scenes blocks for longer than a gap: one or two late pictures per scene, never a pile-up
  assert.ok(w.player.stat.late <= 18 && w.player.stat.maxLate < 67, JSON.stringify(w.player.stat))
})
for (const [what, decode, write, swap] of [['quiet', 5, 9, 21], ['with slower writes', 5, 11, 23]]) test('24 fps holds at the costs raced on the Bip Max: ' + what, () => {
  // the clip runs at 30, so all costs shrink by 24 / 30
  const k = 24 / 30, w = watch({ decode: decode * k, write: write * k, swap: swap * k, key: 30 })
  w.player.load('download/clip.dcv', false)
  w.run(() => w.player.phase === 'done')
  assert.equal(w.player.phase, 'done')
  assert.equal(w.player.info.step, 1)
  assert.equal(w.player.stat.missed, 0)
  assert.ok(w.player.stat.shown > N * 0.97, 'every picture is shown: ' + w.player.stat.shown)
})
test('little room: the oldest pictures go, the sound and the rest stay in time', () => {
  const w = watch({ decode: 3, write: 5, swap: 15, full: 8e6 }), p = w.player
  p.load('download/clip.dcv', false)
  w.run(() => p.phase === 'done')
  p.load('download/clip.dcv', false) // the next video: what the first one left counts too
  w.run(() => p.phase === 'done')
  assert.equal(p.phase, 'done')
  assert.ok(p.stat.shown > N * 0.97)
  assert.equal(p.stat.missed, 0)
  assert.ok(sim.peak < 8.3e6, `${(sim.peak / 1e6).toFixed(1)} MB of pictures`)
  const per = new Map()
  for (const f of sim.files.keys()) if (f.endsWith('.png')) per.set(f.split('/')[0], (per.get(f.split('/')[0]) || 0) + 1)
  assert.ok(Math.max(...per.values()) <= 32, 'small folders')
})
test('a slow turned view does not hold back the upright one, nor the next video', () => {
  const w = watch({ decode: 3.5, write: 8, swap: 55 }), p = w.player
  p.load('download/clip.dcv', false)
  w.run(() => p.position > 4)
  assert.ok(p.info.step > 1, 'slow while turned')
  sim.swap = 16
  p.viewChanged()
  w.run(() => p.position > 11)
  assert.equal(p.info.step, 1, 'upright again')
  sim.swap = 55
  w.run(() => p.phase === 'done')
  sim.swap = 16 // the numbers of the last video are wrong for this one, and nobody says so
  p.load('download/clip.dcv', false)
  w.run(() => p.position > 11)
  assert.equal(p.info.step, 1)
  assert.equal(p.stat.missed, 0)
})
test('a clip that only just fits (Las Vegas on the Bip Max) plays its 6 seconds at the full rate', () => {
  const k = 24 / 30, w = watch({ decode: 8.8 * k, write: 12.7 * k, swap: 19.8 * k, key: 30 }), p = w.player
  p.load('download/clip.dcv', false)
  w.run(() => p.position > 6)
  assert.equal(p.phase, 'play')
  assert.equal(p.info.step, 1)
  assert.equal(p.stat.missed, 0)
  w.run(() => p.phase === 'done') // with a scene change every second it is too much in the end: slower, but in time
  assert.equal(p.stat.missed, 0)
  assert.ok(p.stat.late < p.stat.shown * 0.1, JSON.stringify(p.stat))
})
test('a pause does not count as time the screen took', () => {
  const w = watch({ decode: 3, write: 4 }), p = w.player
  p.load('download/clip.dcv', false)
  w.run(() => p.position > 4)
  p.pause(); p.turn(true)
  w.run(() => false)
  sim.t += 10000
  p.resume()
  w.run(() => p.position > 5)
  assert.ok(p.info.swapMs < 60, `${p.info.swapMs} ms`)
  p.pause(); sim.t += 10000; p.resume()
  w.run(() => p.position > 8)
  p.seek(7) // still there: the sound is copied in the same turn
  w.run(() => p.phase === 'play' && p.position > 8)
  assert.ok(p.info.swapMs < 60, `${p.info.swapMs} ms`)
  assert.equal(p.info.step, 1)
  p.unload(); p.turn(false)
})
test('sound that did not start gets another try after a seek or a pause', () => {
  const w = watch({ decode: 3, write: 4 }), p = w.player
  sim.mute = true
  p.load('download/clip.dcv', false)
  w.run(() => p.position > 1)
  assert.equal(p.info.silent, true)
  sim.mute = false
  const n = w.sound.length
  p.pause(); p.resume()
  w.run(() => p.position > 2)
  assert.equal(p.info.silent, false)
  assert.equal(w.sound.length, n + 1)
})
test('a full watch: files of earlier runs make room, and only then it is full', () => {
  for (const [old, ok] of [[400, true], [0, false]]) {
    const w = watch({ decode: 3, write: 4 }), p = w.player
    for (let i = 0; i < old; i++) sim.files.set(`fr${i % 7}/zz_${i}.png`, new Uint8Array(48000))
    sim.room = clip.length + (old ? 19.4e6 : 1e6)
    sim.error = ''
    p.load('download/clip.dcv', false)
    w.run(() => p.phase === 'done' || p.phase === 'error')
    assert.equal(p.phase, ok ? 'done' : 'error', sim.error)
    if (!ok) assert.equal(sim.error, 'storage full')
  }
})
test('files of earlier runs go while a video plays', () => {
  const w = watch({ decode: 1, write: 2, swap: 5 }), p = w.player
  for (let i = 0; i < 60; i++) sim.files.set(`fr${i % 7}/zz_${i}.png`, new Uint8Array(100))
  p.load('download/clip.dcv', false)
  w.run(() => p.phase === 'done')
  assert.equal([...sim.files.keys()].filter((k) => k.includes('zz_')).length, 0)
  assert.equal(p.stat.missed, 0)
})
/** The clip `k` times in a row, without sound: a long video. */
function long(k) {
  const d = new DataView(clip.buffer, clip.byteOffset), u = (p) => d.getUint32(p, true), n = u(12), segs = d.getUint16(28, true), head = u(24), off = 64 + segs * 4
  const body = clip.subarray(head, u(off + n * 4)), h2 = 64 + segs * k * 4 + (n * k + 1) * 4, out = new Uint8Array(h2 + body.length * k), o = new DataView(out.buffer)
  out.set(clip.subarray(0, 64))
  o.setUint32(12, n * k, true); o.setUint32(16, 0, true); o.setUint32(20, 0, true); o.setUint32(24, h2, true); o.setUint16(28, segs * k, true)
  for (let i = 0; i < k; i++) {
    for (let s = 0; s < segs; s++) o.setUint32(64 + (i * segs + s) * 4, u(64 + s * 4) + i * n, true)
    for (let f = 0; f < n; f++) o.setUint32(64 + segs * k * 4 + (i * n + f) * 4, u(off + f * 4) - head + h2 + i * body.length, true)
    out.set(body, h2 + i * body.length)
  }
  o.setUint32(64 + segs * k * 4 + n * k * 4, out.length, true)
  return out
}
// 24 fps on the Bip Max leaves 6 ms a picture, scaled to this clip's 30 fps; a delete is 9 ms
const TIGHT = { decode: 3.5, swap: 16, del: 7.5 }
test('a long video keeps its rate, with a few files that go round', () => {
  const w = watch({ ...TIGHT, ren: 4.6, write: 5.4, data: long(10) }), p = w.player
  p.load('download/clip.dcv', false)
  let slow = 0, seen = 0
  w.run(() => { if (p.phase === 'play') { seen++; if (p.info.step > 1) slow++ } return p.phase === 'done' })
  if (process.env.TRACE) console.log(`long video: ${((slow / seen) * 100).toFixed(0)}% of the time at a lower rate, ${JSON.stringify(p.stat)}, ${(sim.peak / 1e6).toFixed(0)} MB`)
  assert.equal(p.phase, 'done')
  assert.equal(slow, 0)
  assert.equal(p.stat.missed, 0)
  assert.ok([...sim.files.keys()].filter((k) => k.endsWith('.png')).length <= 72)
  assert.equal(sim.moved, 0, 'a file stays in its folder')
  assert.ok(sim.peak < 5e6, sim.peak + ' bytes')
})
test('changing direction and video goes on with the same few files', () => {
  const w = watch({ decode: 3, write: 4, swap: 10 }), p = w.player, few = () => assert.ok([...sim.files.keys()].filter((k) => k.endsWith('.png')).length <= 140)
  for (let i = 0; i < 4; i++) {
    p.load('download/clip.dcv', false)
    w.run(() => p.position > 3); p.turn(!(i % 2)); w.run(() => p.phase === 'play' && p.position > 8); few()
    p.seek(1); w.run(() => p.phase === 'done')
    assert.equal(p.phase, 'done'); assert.equal(p.stat.missed, 0); few()
  }
})
test('where renaming does not work, files are deleted', () => {
  const w = watch({ decode: 3, write: 4, swap: 10, full: 12e6, data: long(4), noRename: true }), p = w.player
  p.load('download/clip.dcv', false)
  w.run(() => p.phase === 'done')
  assert.equal(p.phase, 'done')
  assert.equal(p.stat.missed, 0)
  assert.equal(p.info.renMs, -1)
  assert.ok(sim.peak < 12.3e6)
})
test('a picture written over an old one is the right picture', () => {
  const shots = (full) => {
    const out = new Map(), w = watch({ decode: 3, write: 4, swap: 10, full }), p = w.player, set = sim.files.set
    let hash
    sim.files.set = function (k, b) { if (k.endsWith('.png') && b.length > 1000) { hash = 0; for (let i = 0; i < b.length; i += 1) hash = (hash * 31 + b[i]) | 0; out.set(+/_(\d+)\.png/.exec(k)[1], hash) } return set.call(this, k, b) }
    p.load('download/clip.dcv', false)
    w.run(() => p.phase === 'done')
    return [...out.keys()].sort((a, b) => a - b).map((k) => out.get(k))
  }
  assert.deepEqual(shots(4e6), shots(500e6))
})
test('stalls do not accumulate', () => {
  const w = watch({ decode: 4, write: 5, spike: 250 })
  w.player.load('download/clip.dcv', false, 'clip')
  w.run(() => w.player.phase === 'done')
  assert.equal(w.player.phase, 'done')
  assert.ok(w.player.stat.late < w.player.stat.shown * 0.12, JSON.stringify(w.player.stat))
  assert.ok(Math.abs(sim.t - w.began() - N * 1000 / FPS) < 400)
})
test('hopelessly slow decoding still ends with the sound', () => {
  const w = watch({ decode: 45, write: 30 })
  w.player.load('download/clip.dcv', false, 'clip')
  w.run(() => w.player.phase === 'done')
  assert.equal(w.player.phase, 'done')
  assert.ok(Math.abs(sim.t - w.began() - N * 1000 / FPS) < 500, String(sim.t - w.began()))
  assert.equal(w.player.phase, 'done')
})
test('seek, pause and replay stay in time, storage stays small', () => {
  const w = watch({ decode: 3, write: 4 }), p = w.player
  p.load('download/clip.dcv', false, 'clip')
  w.run(() => p.position > 3)
  const before = w.log.length
  p.seek(8.5)
  w.run(() => p.phase === 'play' && p.position > 9)
  assert.equal(w.log[before].frame, 255, 'the first picture after a jump is the one of that moment')
  assert.ok(Math.abs(w.sound.at(-1) * 0.036 - 8.5) < 0.05, 'sound restarts at ' + w.sound.at(-1) * 0.036)
  assert.ok(Math.abs(w.log.at(-1).frame / FPS - 9) < 0.1)
  p.seek(1.2)
  w.run(() => p.phase === 'play' && p.position > 2)
  assert.ok(Math.abs(w.log.at(-1).frame / FPS - 2) < 0.1)
  p.pause()
  const n = w.log.length
  w.run(() => false)
  assert.equal(w.log.length, n)
  assert.ok(Math.abs(p.position - 2) < 0.1)
  p.resume()
  w.run(() => p.phase === 'done')
  p.resume()
  w.run(() => p.phase === 'play' && p.position > 1)
  assert.ok(Math.abs(w.log.at(-1).frame / FPS - 1) < 0.1)
  p.unload()
  assert.ok(sim.peak < 31e6, `${(sim.peak / 1e6).toFixed(1)} MB of pictures`)
})
test("the watch's own format holds the same pictures as the PNG, every colour opaque", async () => {
  const { createDecoder, headerSize, parseHeader } = await import(codec)
  const buf = clip.buffer.slice(clip.byteOffset, clip.byteOffset + (clip.length & ~1)), W = new Uint16Array(buf)
  const v = parseHeader(buf.slice(0, headerSize(new Uint8Array(buf)))), a = createDecoder(v), b = createDecoder(v, true)
  for (let i = 0; i < v.n; i++) {
    const p = v.offs[i] >> 1
    assert.equal(a.decode(W, p), b.decode(W, p))
    const png = a.bytes.subarray(a.fileAt), tga = b.bytes.subarray(b.fileAt)
    for (let c = 0; c < 256; c++) {
      assert.equal(tga[64 + c * 4 + 3], 255, `frame ${i}: colour ${c} is see-through`)
      for (let k = 0; k < 3; k++) assert.equal(tga[64 + c * 4 + k], png[41 + c * 3 + k])
    }
    for (let y = 0; y < v.H; y++) assert.ok(Buffer.compare(png.subarray(828 + y * v.S + 1, 828 + (y + 1) * v.S), tga.subarray(1088 + y * v.S, 1088 + (y + 1) * v.S - 1)) === 0, `frame ${i} row ${y}`)
  }
})
test('turned pictures are the upright ones turned a quarter clockwise', async () => {
  const { createDecoder, headerSize, parseHeader } = await import(codec)
  const buf = clip.buffer.slice(clip.byteOffset, clip.byteOffset + (clip.length & ~1)), W = new Uint16Array(buf)
  const v = parseHeader(buf.slice(0, headerSize(new Uint8Array(buf)))), a = createDecoder(v, true), b = createDecoder(v, true, true), T = b.line
  assert.equal(T % 16, 0)
  for (let i = 0; i < v.n; i++) {
    const p = v.offs[i] >> 1
    assert.equal(a.decode(W, p), b.decode(W, p))
    const f = b.bytes.subarray(b.fileAt, b.fileAt + b.fileLen), g = a.bytes.subarray(a.fileAt)
    assert.deepEqual([f[12] | (f[13] << 8), f[14] | (f[15] << 8), f[22] | (f[23] << 8)], [T, v.S, v.H], 'size in the head')
    assert.ok(Buffer.compare(f.subarray(64, 1088), g.subarray(64, 1088)) === 0, 'palette')
    let bad = 0
    for (let y = 0; y < v.H; y++) for (let x = 0; x < v.S - 1; x++) if (g[1088 + y * v.S + x] !== f[1088 + (x + 1) * T + v.H - 1 - y]) bad++
    assert.equal(bad, 0, `frame ${i}`)
  }
})
test('turning goes on at the same moment, in time with the sound, and a paused clip stays paused', () => {
  const w = watch({ decode: 3, write: 4 }), p = w.player
  p.load('download/clip.dcv', false)
  w.run(() => p.position > 4)
  const from = p.position
  p.turn(true)
  assert.equal(sim.turned.at(-1), true)
  assert.ok(Math.abs(p.position - from) < 0.1, 'same moment')
  w.run(() => p.phase === 'play')
  const n = w.log.length
  w.run(() => p.position > 6)
  assert.ok(Math.abs(w.sound.at(-1) * 0.036 - from) < 0.1, 'the sound starts there too')
  for (const l of w.log.slice(n)) assert.ok(Math.abs(l.t - w.began() + w.sound.at(-1) * 36 - (l.frame * 1000) / FPS) < 60, 'in time')
  p.pause()
  const at = p.position, k = w.log.length
  p.turn(false)
  w.run(() => false)
  assert.equal(p.phase, 'pause')
  assert.equal(w.log.length, k + 1, 'one picture, in the new direction')
  assert.ok(Math.abs(p.position - at) < 0.1)
  p.resume()
  w.run(() => p.phase === 'done')
  p.turn(true)
  w.run(() => false)
  assert.equal(p.phase, 'done')
  p.resume()
  w.run(() => p.phase === 'play' && p.position > 1)
  assert.ok(p.position < 1.2, 'from the beginning')
  p.unload()
  p.turn(false)
})
if (process.env.TRACE) for (const c of [[2, 3], [3, 4], [4, 6], [8, 15], [10, 25], [15, 30]]) {
  const w = watch({ decode: c[0], write: c[1] })
  w.player.load('download/clip.dcv', false, 'clip'); w.run(() => w.player.phase === 'done')
  console.log(`decode ${c[0]} write ${c[1]} swap 23 ms: ${FPS / w.player.info.step} fps, starts after ${w.began()} ms, ${JSON.stringify(w.player.stat)}, worst ${check(w).worst.toFixed(0)} ms`)
}
