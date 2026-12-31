// The real page and the real film on a pretend watch: does the canvas show, pixel for pixel, what the encoder meant?
// WORK=the work folder of tools/make.py: shown.rgb is what the encoder meant, scene*.start are the ready pictures
import { registerHooks } from 'node:module'
import { existsSync, openSync, readSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
const asset = (f) => readFileSync(new URL('../assets/bip-max/' + f, import.meta.url))
const WORK = process.env.WORK || '', U = globalThis.U = { asset, start: (k) => readFileSync(WORK + '/scene' + k + '.start'), load: 5, loads: [], files: new Map(), t: 1e12, all: [], bad: [], film: asset('film.bin'), mp3: asset('sound.mp3'), copied: 0, rect: 0.093, screen: 14, live: false, dirty: false }
Date.now = () => Math.floor(U.t)
const mock = {
  '@zos/ui': `const U = globalThis.U; export const widget = Object.fromEntries(['TEXT','BUTTON','FILL_RECT','CANVAS','IMG'].map((n) => [n, n])), prop = { MORE: 'MORE', X: 'x', VISIBLE: 'visible' }, align = { CENTER_H: 'c', CENTER_V: 'v' }, text_style = { WRAP: 'wrap' }, setStatusBarVisible = () => {}
export const createWidget = (type, o) => { const w = { type, o: { ...o }, setProperty(k, v) { if (k === 'MORE') Object.assign(w.o, v); else w.o[k] = v } }
  if (type === 'CANVAS') w.fb = new Uint32Array(432 * 240)
  if (type === 'CANVAS') w.drawRect = (p) => { if (!(p.x1 >= 0 && p.y1 >= 0 && p.x2 >= p.x1 && p.y2 >= p.y1 && p.x2 < o.w && p.y2 < o.h)) U.bad.push(JSON.stringify(p)); U.t += U.rect; U.dirty = true; if (U.live) for (let y = p.y1; y <= p.y2; y++) w.fb.fill(p.color, y * 432 + p.x1, y * 432 + p.x2 + 1) }
  if (type === 'CANVAS') w.drawImage = (p) => { U.t += U.load; U.dirty = true; const m = /^(scene|data:[/][/]canvas7_)(\\d+)[.]png$/.exec(p.image), k = +m[2]; if (m[1] !== 'scene' && !U.files.has(p.image.slice(7))) U.bad.push('no picture ' + p.image); U.loads.push(k); if (w.o.x === 0) U.bad.push('picture loaded on the canvas on the screen'); if (U.live) { const d = U.start(k); for (let i = 0, q = 0; i < 432 * 240; i++, q += 3) w.fb[i] = (d[q] << 16) | (d[q + 1] << 8) | d[q + 2] } }
  U.all.push(w); return w }
export const deleteWidget = (w) => { U.all.splice(U.all.indexOf(w), 1) }`,
  '@zos/device': 'export const getDeviceInfo = () => ({ width: 432, height: 514 })',
  '@zos/display': 'export const setPageBrightTime = () => {}, resetPageBrightTime = () => {}, pauseDropWristScreenOff = () => {}, resetDropWristScreenOff = () => {}',
  '@zos/media': `const U = globalThis.U; let on = null; export const id = { PLAYER: 1 }, create = () => ({ event: { PREPARE: 1 }, source: { FILE: 1 }, addEventListener: (e, f) => { on = f }, setSource: (s, o) => { U.sound = o.file }, prepare: () => setTimeout(() => on(true), 30), start: () => { U.playing = U.t }, stop: () => { U.playing = 0 }, release() {} })`,
  '@zos/fs': `const U = globalThis.U, F = U.files, O = {}; let id = 0; export const O_CREAT = 1, O_RDONLY = 0, O_RDWR = 2, O_TRUNC = 4, closeSync = () => 0, openAssetsSync = ({ path }) => { O[++id] = path === 'film.bin' ? U.film : U.asset(path); return id }, openSync = ({ path, flag }) => { if (flag & 4) F.set(path, []); O[++id] = path; return id }
export const statSync = ({ path }) => { if (!F.has(path)) throw new Error('none'); return { size: Buffer.concat(F.get(path)).length } }, rmSync = ({ path }) => (F.delete(path), 0)
export const readSync = ({ fd, buffer, options: o }) => { const f = typeof O[fd] === 'string' ? Buffer.concat(F.get(O[fd])) : O[fd], d = f.subarray(o.position, o.position + o.length); new Uint8Array(buffer).set(d, o.offset); U.t += o.length / 10000; return d.length }, writeSync = ({ fd, buffer, options: o }) => { F.get(O[fd]).push(Buffer.from(new Uint8Array(buffer).slice(0, o.length))); if (U.playing) U.bad.push('writes while playing'); return o.length }`,
}
registerHooks({ resolve: (s, c, next) => (mock[s] ? { url: 'mock:' + s, shortCircuit: true } : s === '../lib/audio' ? next('../lib/audio.js', c) : next(s, c)), load: (u, c, next) => (u.startsWith('mock:') ? { format: 'module', source: mock[u.slice(5)], shortCircuit: true } : next(u, c)) })
const H32 = new Uint32Array(U.film.buffer.slice(U.film.byteOffset, U.film.byteOffset + 12)), near = new Set([1438]) // pictures around the scene changes
for (let k = 0; k < H32[1]; k++) if (U.film.readUInt16LE(12 + (H32[1] + 1) * 4 + H32[2] * 1024 + U.film.readUInt32LE(12 + k * 4) * 2) >> 15) near.add(k - 1).add(k).add(k + 1)
let page, q = [], ids = 0
globalThis.Page = (p) => { page = p }
globalThis.setTimeout = (f, ms) => { q.push({ f, at: U.t + Math.max(ms, 1), id: ++ids }); return ids }
globalThis.clearTimeout = (id) => { q = q.filter((x) => x.id !== id) }
const turn = () => { q.sort((a, b) => a.at - b.at || a.id - b.id); const x = q.shift(); U.t = Math.max(U.t, x.at); U.dirty = false; x.f(); if (U.dirty) U.t += U.screen }
await import('../page/index.js')
const button = (t) => U.all.find((w) => w.type === 'BUTTON' && (!t || w.o.text.startsWith(t)))
const press = (t) => button(t).o.click_func(), text = () => U.all.filter((w) => w.type === 'TEXT').map((w) => w.o.text).join('\n')
const run = (each) => { let n = 0; while (q.length) { assert.ok(n++ < 1e5); turn(); if (each) each() } }

test('every picture is shown in time, with sound, and nothing is written meanwhile', () => {
  page.build(); press('Play: own'); run(); console.log(text())
  assert.match(text(), /shown 1439 of 1439, skipped 0/); assert.match(text(), /with sound/); assert.deepEqual(U.loads, Array.from({ length: H32[2] }, (_, k) => k)); assert.equal(Buffer.compare(Buffer.concat(U.files.get('canvas_sound.mp3')), U.mp3), 0); assert.deepEqual(U.bad, [])
})
test('the canvas shows what the encoder meant', { skip: !existsSync(WORK + '/shown.rgb') }, () => {
  const fd = openSync(WORK + '/shown.rgb'), ref = Buffer.alloc(432 * 240 * 3); let k = -1, checked = 0, last = -1
  U.live = true; U.rect = 0.01; U.screen = 1; U.load = 1; press('Play: own')
  run(() => {
    if (!U.playing) return
    const on = U.all.filter((w) => w.type === 'CANVAS' && w.o.x === 0)
    if (!on.length) return
    assert.equal(on.length, 1, 'one canvas on the screen')
    k = Math.floor((U.t - U.playing) / (1001 / 24)) // the clock says which picture it has to be
    if (k === last || k > 1438) return
    last = k
    if (k % 97 && !near.has(k)) return
    readSync(fd, ref, 0, ref.length, k * ref.length); checked++
    let wrong = 0
    for (let i = 0, p = 0; i < 432 * 240; i++, p += 3) if (on[0].fb[i] !== ((ref[p] << 16) | (ref[p + 1] << 8) | ref[p + 2])) wrong++
    assert.equal(wrong, 0, 'picture ' + k)
  })
  assert.equal(last, 1438); console.log(checked + ' pictures compared')
})
test('a slow watch skips, keeps the time and says so', () => {
  U.live = false; U.rect = 0.2; U.screen = 20; press('Play: own'); run(); console.log(text())
  assert.ok(+text().match(/skipped (\d+)/)[1] > 100); assert.deepEqual(U.bad, [])
})
test('leaving stops the sound', () => { U.rect = 0.093; U.screen = 14; press('Play: own'); for (let i = 0; i < 40; i++) turn(); assert.ok(U.playing); page.onDestroy(); assert.equal(U.playing, 0) })
test('the pictures are written once, as real PNGs; the other button takes those of the app', () => {
  U.loads.length = 0; U.bad.length = 0; const size = Buffer.concat(U.files.get('canvas7_3.png')); assert.equal(size.toString('latin1', 1, 4), 'PNG'); assert.equal(size.length, asset('scene3.bin').length - 4)
  const kept = U.files.get('canvas7_3.png'); U.all.length = 0; page.gone = false; page.build(); press('Play: own'); run(); assert.equal(U.files.get('canvas7_3.png'), kept)
  press('Play: app'); run(); assert.match(text(), /skipped 0[^]*app pictures/); assert.equal(U.loads.length, 2 * H32[2]); assert.deepEqual(U.bad, [])
})
