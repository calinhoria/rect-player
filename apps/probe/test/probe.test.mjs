// The strip test on a pretend watch with a virtual clock: does every row run, are the times booked right, is the film in order?
import { registerHooks } from 'node:module'
import { readFileSync, writeFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
const U = globalThis.U = { t: 1e12, all: [], files: new Map(), load: 12, used: new Set(), again: 0, most: 0, film: [], bad: [], asset: readFileSync(new URL('../assets/bip-max/pack.bin', import.meta.url)) }
Date.now = () => Math.floor(U.t)
const mock = {
  '@zos/ui': `const U = globalThis.U; const names = ['IMG','TEXT','BUTTON','FILL_RECT','CANVAS','HISTOGRAM','VIEW_CONTAINER']
export const widget = Object.fromEntries(names.map((n) => [n, n])), prop = { MORE: 'MORE', VISIBLE: 'VISIBLE', X: 'X', UPDATE_DATA: 'UPDATE_DATA' }, align = { LEFT: 'l', RIGHT: 'r', CENTER_H: 'c', CENTER_V: 'v' }, text_style = { WRAP: 'wrap', ELLIPSIS: 'dots' }, setStatusBarVisible = () => {}
export const getImageInfo = () => ({ width: 288, height: 160 })
export const createWidget = (type, o) => { if (!type || type === U.no) throw new Error('unknown widget'); const w = { type, o: { ...o }, gone: false, setProperty(k, v) { if (w.gone) U.bad.push('used after delete'); if (!k) U.bad.push('unknown property'); if (k === 'MORE') { Object.assign(w.o, v); U.set(w, v) } else w.o[k] = v }, createWidget: (t, p) => { const k = createWidget(t, p); k.parent = w; return k }, drawRect() { U.t += 0.2 }, drawText(x) { if (!x.font) U.bad.push('no font'); U.t += 0.5 }, drawImage() { U.t += 5 } }; U.all.push(w); if (o.src) U.set(w, o); return w }
export const deleteWidget = (w) => { const i = U.all.indexOf(w); if (i < 0) U.bad.push('deleted twice'); w.gone = true; U.all.splice(i, 1); U.all = U.all.filter((k) => k.parent !== w) }`,
  '@zos/app': 'export const getPerformance = () => ({ memory: { system: { used: 5e6 + globalThis.U.used.size * 1000 } } })',
  '@zos/device': 'export const getDeviceInfo = () => ({ width: 432, height: 514 })',
  '@zos/display': 'export const setPageBrightTime = () => {}, resetPageBrightTime = () => {}',
  '@zos/fs': `const U = globalThis.U, open = new Map(); let id = 0
export const O_CREAT = 1, O_RDONLY = 0, O_RDWR = 2, O_TRUNC = 4, closeSync = () => 0, mkdirSync = () => 0
export const rmSync = ({ path }) => { U.t += 9; return U.files.delete(path) ? 0 : -1 }
export const readdirSync = ({ path }) => [...U.files.keys()].filter((k) => k.startsWith(path + '/')).map((k) => k.split('/').pop())
export const openAssetsSync = () => { open.set(++id, U.asset); return id }
export const openSync = ({ path, flag }) => { if (flag & 1) { open.set(++id, path); return id } if (!U.files.has(path)) return -1; open.set(++id, U.files.get(path)); return id }
export const statSync = ({ path }) => { const f = U.files.get(path); return f && { size: f.length } }
export const readSync = ({ fd, buffer, options: o }) => { new Uint8Array(buffer, o.offset, o.length).set(open.get(fd).subarray(o.position, o.position + o.length)); return o.length }
export const writeSync = ({ fd, buffer, options: o }) => { U.t += 7; U.files.set(open.get(fd), new Uint8Array(buffer.slice(o.offset, o.offset + o.length))); return o.length }`,
}
registerHooks({
  resolve: (s, c, next) => (mock[s] ? { url: 'mock:' + s, shortCircuit: true } : s === './sizes' ? next('./sizes.js', c) : next(s, c)),
  load: (u, c, next) => (u.startsWith('mock:') ? { format: 'module', source: mock[u.slice(5)], shortCircuit: true } : next(u, c)),
})
let page, q = [], ids = 0
globalThis.Page = (p) => { page = p }
globalThis.setTimeout = (f, ms) => { q.push({ f, at: U.t + ms, id: ++ids }); return ids }
globalThis.clearTimeout = (id) => { q = q.filter((x) => x.id !== id) }
const turn = () => { q.sort((a, b) => a.at - b.at || a.id - b.id); const x = q.shift(); U.t = Math.max(U.t, x.at); x.f() }
await import('../page/index.js')
const { PACK } = await import('../page/sizes.js')
const head = () => U.all.find((w) => w.type === 'TEXT').o.text
U.set = (w, v) => {
  if (!v.src || v.src === 'px.png') { U.t += v.x !== undefined ? 8 : 0 } else {
    const k = v.src.replace('data://', ''), f = U.files.get(k)
    assert.ok(f && f.length > 1000, 'a whole file ' + k)
    if (w.now !== k) { if (U.used.has(k)) U.again++; U.used.add(k); U.t += U.load; w.now = k }
  }
  U.most = Math.max(U.most, U.files.size)
  if (/^film/.test(head()) && w.type === 'IMG' && w.now && w.o.x <= 0) U.film.push([parseInt(w.now.split(/\/.{5}/)[1]), -w.o.x / 432, w.o.w / 432])
}
const buttons = () => U.all.filter((w) => w.type === 'BUTTON')
const press = (name) => { const b = buttons().find((w) => !name || w.o.text === name); assert.ok(b, 'button ' + name); b.o.click_func() }
const notes = () => JSON.parse(Buffer.from(U.files.get('notes_strips1.txt')).toString())
const shots = []
const shot = () => shots.push(U.all.filter((w) => !w.parent).map((w) => ({ type: w.type, ...w.o, click_func: undefined })))
/** Runs to the end; answers the first choice whenever a question is there. */
const answer = (stop) => { let n = 0; while (q.length) { assert.ok(n++ < 200000, 'ends'); if (stop && stop()) return; turn(); if (buttons().length && !/^strips/.test(U.all[1].o.text)) { shot(); buttons()[0].o.click_func() } } }

test('one tap runs all rows', () => {
  U.files.set('f3/old.png', new Uint8Array(9))
  page.build(); press('Start'); const t0 = U.t; answer()
  const n = notes(); assert.equal(Object.keys(n).length, 27); console.log(Object.values(n).map((v) => v.t || v.e).join('\n'), '\n', Math.round((U.t - t0) / 1000), 's')
  for (const v of Object.values(n)) assert.ok(v.t, JSON.stringify(v))
  assert.deepEqual(U.bad, []); assert.equal(U.files.size, 1, 'only the notes are left')
  assert.match(n[6].t, /^lost 0 /); assert.match(n[7].t, /^lost 0 /)
  // every picture of the film came once and in order
  for (const w of [7, 4]) { const f = U.film.filter((x) => x[2] === w).map((x) => x[0] * w + x[1]), g = f.filter((x, i) => x !== f[i - 1]); assert.equal(g.length, 200 * w); for (let i = 1; i < g.length; i++) assert.equal(g[i], g[i - 1] + 1) }
  for (let p = 0; p < 3; p++) { shot(); press('Page') }
  for (const s of shots) for (const w of s) if (/TEXT|BUTTON/.test(w.type)) assert.ok(w.x >= 0 && w.x + w.w <= 432 && w.y + w.h <= 514, JSON.stringify(w))
  if (process.env.SHOTS) writeFileSync(process.env.SHOTS, JSON.stringify(shots))
})
test('slow loads are seen as lost pictures', () => {
  U.load = 95; press('Again'); answer(); const n = notes()
  assert.ok(+n[6].t.match(/lost (\d+)/)[1] > 100, n[6].t); assert.match(n[6].t, /load 9\d>9\d/); assert.deepEqual(U.bad, []); U.load = 12
})
test('a crash in the film says where, and the rest goes on', () => {
  press('Again'); answer(() => (page.notes[6] || {}).on === 'closed at strip 100')
  q = []; U.all.length = 0; page.build()
  assert.equal(page.notes[6].e, 'closed at strip 100'); press('Go on'); answer()
  assert.equal(Object.values(notes()).filter((v) => v.t).length, 26); assert.equal(U.files.size, 1); assert.deepEqual(U.bad, [])
})
test('a widget the watch does not have only stops its own rows', () => {
  U.no = 'HISTOGRAM'; press('Again'); answer(); const v = Object.values(notes())
  assert.equal(v.filter((x) => x.e === 'unknown widget').length, 2); assert.equal(v.filter((x) => x.t).length, 25); assert.deepEqual(U.bad, [])
})
