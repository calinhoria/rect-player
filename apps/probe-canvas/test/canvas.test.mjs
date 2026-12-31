// The canvas test on a pretend watch where every function has a known price: are the numbers right?
import { registerHooks } from 'node:module'
import { existsSync, writeFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
const U = globalThis.U = { t: 1e12, all: [], files: new Map(), bad: [], drawn: 0 }
Date.now = () => Math.floor(U.t)
const PRICE = globalThis.PRICE = { drawPixel: 0.02, drawRect: 0.1, drawPoly: 1, drawText: 0.5, drawImage: 3, clear: 60 }
const mock = {
  '@zos/ui': `const U = globalThis.U; export const widget = Object.fromEntries(['TEXT','BUTTON','FILL_RECT','CANVAS'].map((n) => [n, n])), prop = { MORE: 'MORE' }, align = { LEFT: 'l', RIGHT: 'r', CENTER_H: 'c', CENTER_V: 'v' }, text_style = { WRAP: 'wrap', ELLIPSIS: 'dots' }, setStatusBarVisible = () => {}
const C = ['x1', 'y1', 'x2', 'y2'], O = ['center_x', 'center_y'], B = ['x', 'y', 'w', 'h'], E = [...O, 'radius_x', 'radius_y'], S = [...E, 'start_angle', 'end_angle'] // as documented
const NEED = { drawLine: C, drawRect: C, strokeRect: C, drawFill: C, drawCircle: [...O, 'radius'], strokeCircle: [...O, 'radius'], drawEllipse: E, strokeEllipse: E, drawArc: S, strokeArc: S, drawImage: B, clear: B, drawText: ['x', 'y', 'text_size'], drawPixel: ['x', 'y'], setPaint: ['color', 'line_width'] }
const M = 'setPaint drawPixel drawLine strokeRect drawRect strokeCircle drawCircle strokeEllipse drawEllipse strokeArc drawArc strokePoly drawPoly drawText drawImage clear drawFill snapshot transform secretFill'.split(' ')
export const createWidget = (type, o) => { if (!type) throw new Error('unknown widget'); const w = { type, o: { ...o }, setProperty(k, v) { if (w.gone) U.bad.push('after delete'); Object.assign(w.o, v) } }
  if (type === 'CANVAS') for (const m of M) w[m] = (p) => { const need = NEED[m]; if (need && need.some((k) => typeof p[k] !== 'number')) U.bad.push(m + ' needs ' + need); if (w.gone) U.bad.push('after delete'); if (p === undefined) throw new Error('no parameters'); if (U.dead === m && typeof p.image !== 'string') throw 'dead'; for (const k in p) if (typeof p[k] === 'number' && !(p[k] === p[k])) U.bad.push(m + ' ' + k); U.t += PRICE[m] || 0.2; U.drawn++; return m === 'snapshot' ? true : undefined }
  U.all.push(w); return w }
export const deleteWidget = (w) => { w.gone = true; U.all.splice(U.all.indexOf(w), 1) }`,
  '@zos/device': 'export const getDeviceInfo = () => ({ width: 432, height: 514 })',
  '@zos/display': 'export const setPageBrightTime = () => {}, resetPageBrightTime = () => {}',
  '@zos/fs': `const U = globalThis.U; let at = ''; export const O_CREAT = 1, O_RDONLY = 0, O_RDWR = 2, O_TRUNC = 4, closeSync = () => 0, openSync = ({ path, flag }) => { at = path; return flag & 1 || U.files.has(path) ? 1 : -1 }, statSync = ({ path }) => { const f = U.files.get(path); return f && { size: f.length } }
export const readSync = ({ buffer }) => { new Uint8Array(buffer).set(U.files.get(at)); return buffer.byteLength }, writeSync = ({ buffer }) => { U.files.set(at, new Uint8Array(buffer.slice(0))); return buffer.byteLength }`,
}
registerHooks({ resolve: (s, c, next) => (mock[s] ? { url: 'mock:' + s, shortCircuit: true } : next(s, c)), load: (u, c, next) => (u.startsWith('mock:') ? { format: 'module', source: mock[u.slice(5)], shortCircuit: true } : next(u, c)) })
let page, q = []
globalThis.Page = (p) => { page = p }
globalThis.setTimeout = (f, ms) => { q.push({ f, ms }); return q.length }
globalThis.clearTimeout = () => {}
await import('../page/index.js')
const shots = [], texts = () => U.all.map((w) => w.o.text || '').join('\n')
const shot = () => { for (const w of U.all) if (w.o.w) assert.ok(w.o.x >= 0 && w.o.x + w.o.w <= 432 && w.o.y + w.o.h <= 514, JSON.stringify(w.o)); shots.push(U.all.map((w) => ({ type: w.type, ...w.o, click_func: undefined }))) }
const press = (t) => { const b = U.all.find((w) => w.type === 'BUTTON' && w.o.text === t); assert.ok(b, t + ' in ' + texts()); b.o.click_func() }
const run = () => { while (q.length) { const x = q.shift(); U.t += Math.max(x.ms, 1); x.f(); if (U.all.some((w) => w.o.text === 'Yellow box')) { shot(); press('Yellow box') } } }

const ROWS = () => Object.keys(page.notes).filter((k) => k !== 'v').map((k) => page.notes[k])
test('every row gives the price of its function', () => {
  page.build(); shot(); const t = U.t; press('Start'); run(); assert.doesNotMatch(texts(), /Error/)
  console.log(Math.round((U.t - t) / 1000) + ' s')
  const n = ROWS(); assert.equal(n.length, 47); assert.deepEqual(U.bad, []); for (const x of n) assert.ok(!x.e, JSON.stringify(n))
  assert.ok(Math.abs(n[0].c - 0.02) < 0.004 && n[0].f > 1850 && n[0].f < 2150, JSON.stringify(n[0]))
  assert.ok(Math.abs(n[8].c - 0.1) < 0.01 && n[8].f > 380 && n[8].f < 430, JSON.stringify(n[8]))
  assert.ok(Math.abs(n[24].c - 1) < 0.05 && n[24].f > 36 && n[24].f < 42, JSON.stringify(n[24]))
  assert.equal(n[14].f, 0); assert.match(n[41].t, /gives true, YELLOW/)
  for (let i = 0; i < 6; i++) { shot(); press('Page') }
  assert.ok(shots.at(-1).some((w) => /secretFill/.test(w.text))); assert.deepEqual(U.bad, [])
  if (process.env.SHOTS) writeFileSync(process.env.SHOTS, JSON.stringify(shots))
})
test('a row that closes the app is noted and passed over', () => {
  press('Again'); const w = page.safe; page.safe = (f) => f(); U.dead = 'drawImage'
  // the app dies in the row "memory: buffer"
  const next = page.next; let stop = false
  page.next = function () { if (ROWS().length === 43) stop = true; next.call(this) }
  while (!stop) { const x = q.shift(); U.t += x.ms; x.f(); if (U.all.some((k) => k.o.text === 'Yellow box')) press('Yellow box') }
  q = []; U.all.length = 0; page.next = next; page.safe = w; U.dead = ''
  page.build(); assert.equal(page.notes[43].e, 'closed the app'); press('Go on'); run(); assert.equal(ROWS().length, 47)
})
test('the pictures and the font are in the app', () => { for (const f of ['tile.png', 'still0.png', 'sheet.png', 'icon.png', 'fonts/tiles.ttf']) assert.ok(existsSync(new URL('../assets/bip-max/' + f, import.meta.url)), f) })
test('after version 1 only the wrong rows run again', () => {
  delete page.notes.v; U.files.set('notes_canvas1.txt', new Uint8Array(Buffer.from(JSON.stringify(page.notes)))); q = []; U.all.length = 0; page.build()
  assert.equal(47 - ROWS().length, 10); press('Go on'); run(); assert.equal(ROWS().length, 47); assert.deepEqual(U.bad, [])
})
