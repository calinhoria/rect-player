// The list page on every size of screen: empty and with videos; asking the phone for one.
import { registerHooks } from 'node:module'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
const U = globalThis.U = { kept: {}, all: [], clips: [], pushed: [] }
const mock = {
  '../lib/notes': 'export const recall = (k, o) => globalThis.U.kept[k] ?? o, remember = (k, v) => { globalThis.U.kept[k] = v }',
  '@zos/display': 'export const setPageBrightTime = () => { globalThis.U.bright = true }, resetPageBrightTime = () => { globalThis.U.bright = false }, pauseDropWristScreenOff = () => 0, resetDropWristScreenOff = () => 0',
  '@zos/ui': `const U = globalThis.U
export const widget = { IMG: 'IMG', TEXT: 'TEXT', FILL_RECT: 'FILL_RECT', BUTTON: 'BUTTON' }, prop = { MORE: 'more' }, align = { LEFT: 1, CENTER_H: 2, CENTER_V: 3 }, text_style = { ELLIPSIS: 1, WRAP: 2 }
export const createWidget = (type, o) => { const w = { type, o: { ...o }, setProperty(k, v) { Object.assign(w.o, v) } }; U.all.push(w); return w }
export const deleteWidget = (w) => { U.all = U.all.filter((q) => q !== w) }`,
  '@zos/device': 'export const getDeviceInfo = () => globalThis.SCREEN',
  '@zos/router': 'export const push = (o) => globalThis.U.pushed.push(o)',
  '@zeppos/zml/base-page': 'export const BasePage = (o) => o',
  '../lib/bundled': "export const BUILD = '12:34:56'",
  '../lib/fsx': 'export const list = () => [], remove = () => 0',
  '../lib/player': "export const DIR = 'fr', FOLDERS = 16",
  '../lib/clips': "export const partly = () => globalThis.U.part || 0; export const clock = () => '1:00', megabytes = () => '3.2 MB', deleteClip = (c) => { globalThis.U.clips = globalThis.U.clips.filter((q) => q !== c) }, listClips = () => globalThis.U.clips",
}
registerHooks({
  resolve: (s, c, next) => (mock[s] ? { url: 'mock:' + s, shortCircuit: true } : next(s, c)),
  load: (u, c, next) => (u.startsWith('mock:') ? { format: 'module', source: mock[u.slice(5)], shortCircuit: true } : next(u, c)),
})
globalThis.Page = (p) => { U.page = p }
const sizes = [...new Set(JSON.parse(readFileSync(new URL('../tools/devices.json', import.meta.url), 'utf8')).map((d) => d.w + 'x' + d.h))]
for (const size of sizes) test('the list on ' + size, async () => {
  const [width, height] = size.split('x').map(Number)
  globalThis.SCREEN = { width, height }
  await import('../page/index.js?' + size)
  const p = U.page, head = () => p.head.o.text
  for (const n of [0, 1, 3]) {
    U.all = []; U.clips = Array.from({ length: n }, (_, i) => ({ id: 'c' + i, title: 'Video ' + i, thumb: 'x', path: 'p' + i, uid: i + 1, duration: 60, bytes: 1 }))
    p.onInit(); p.build()
    const cards = U.all.filter((w) => w.type === 'BUTTON'), ask = cards.find((w) => w.o.text === 'Sync')
    assert.equal(cards.length, n + 1); assert.ok(ask)
    for (const w of U.all) assert.ok(w.o.x >= 0 && w.o.x + (w.o.w || 0) <= width, 'inside')
    const solid = U.all.filter((w) => w.o.h && (w.type === 'TEXT' || w === ask)).sort((a, b) => a.o.y - b.o.y)
    for (let i = 1; i < solid.length; i++) assert.ok(solid[i].o.y >= solid[i - 1].o.y + solid[i - 1].o.h, `${n}: "${solid[i].o.text}" lies on "${solid[i - 1].o.text}"`)
    if (!n) assert.ok(ask.o.y + ask.o.h <= height * 0.85, 'to be seen without scrolling')
    if (n) { cards[1].o.click_func(); assert.equal(JSON.parse(U.pushed.at(-1).params).id, 'c0') }
    const tick = () => new Promise((r) => setTimeout(r, 1)), notes = [], texts = () => U.all.filter((w) => w.type === 'TEXT').map((w) => w.o.text)
    const fits = () => { for (const w of U.all) assert.ok(w.o.x >= 0 && w.o.x + (w.o.w || 0) <= width, 'inside') }
    const btn = (t) => U.all.find((w) => w.type === 'BUTTON' && w.o.text === t), phone = (...u) => u.map((k) => ({ id: 'p' + k, uid: k, title: 'Video ' + (k - 1), bytes: 1048576 * 4, len: 60, state: 'ready' }))
    for (const [answer, says] of [[() => Promise.resolve({ ok: false, why: 'Open Rect Player on the phone' }), 'Open Rect Player on the phone'], [() => Promise.reject(new Error('x')), 'Phone not there']]) {
      p.request = (q) => { assert.equal(q.do, 'sync'); return answer() }
      btn('Sync').o.click_func(); assert.equal(head(), 'Asking the phone'); await tick(); assert.equal(head(), says); assert.equal(U.clips.length, n)
    }
    let list
    p.request = (q) => { notes.push(q); return Promise.resolve(q.do === 'sync' ? { ok: true, clips: list } : { ok: true }) }
    const sync = async (l) => { list = l; btn('Sync').o.click_func(); await tick() }
    await sync(phone(...Array.from({ length: n }, (_, i) => i + 1))); assert.equal(head(), 'All up to date'); assert.equal(U.clips.length, n)
    if (n) { // an empty phone does not empty the watch at the first tap
      await sync([]); assert.equal(head(), `Delete all ${n}? Sync again`); assert.equal(U.clips.length, n)
      const [, first] = U.all.filter((w) => w.type === 'BUTTON'); first.o.longpress_func(); p.held = false; first.o.click_func(); assert.deepEqual(U.kept.gone, [1])
      await sync(phone(8, 9)); assert.deepEqual(notes.find((q) => q.gone && q.gone.length)?.gone, [1]); assert.deepEqual(U.kept.gone, []); assert.equal(U.clips.length, 0)
    } else await sync([...phone(8, 9), { id: 'b', title: 'Two', state: 'busy' }])
    // two to fetch, one after the other
    assert.equal(notes.at(-1).id, 'p8'); assert.equal(U.bright, true); assert.equal(btn('Sync'), undefined); fits()
    assert.ok(texts().includes('about 0% of 3.2 MB,  1 of 2'), texts().join()); p.coming.at -= 10000; p.progress(); assert.ok(texts().some((x) => /^about 2[0-9]%/.test(x)), texts().join())
    const on = {}
    p.onReceivedFile({ params: { title: 'One' }, on: (e, f) => { on[e] = f } }); on.progress({ data: { fileSize: 1048576 * 4, loadedSize: 1048576 * 2 } }); assert.ok(texts().some((x) => /^50% of/.test(x)), texts().join())
    assert.equal(p.bar.fill.o.w, Math.round(p.bar.w / 2))
    on.change({ data: { readyState: 'error' } }); assert.ok(p.coming, 'the phone may try again')
    on.change({ data: { readyState: 'transferred' } }); await tick(); assert.equal(notes.at(-1).id, 'p9'); assert.equal(p.coming.uid, 9)
    p.onCall({ end: true, uid: 8 }); on.change({ data: { readyState: 'transferred' } }); assert.equal(p.coming.uid, 9, 'late words about the first one')
    p.onCall({ end: true, uid: 9 }); assert.equal(p.coming, null); assert.equal(U.bright, false); assert.equal(head(), n ? `2 new${n > 1 ? `, ${n - 1} deleted` : ''}` : '2 new')
    await sync(phone(8, 9)); p.onCall({ end: true, failed: true, uid: 8 }); assert.equal(head(), 'It broke off, Sync again'); assert.equal(p.coming, null); assert.equal(p.queue.length, 0)
    U.kept = {}
    p.onDestroy()
  }
})
