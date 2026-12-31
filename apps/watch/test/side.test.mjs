// The part inside the Zepp app: list, fetch, hand to the watch. REAL=1 uses the phone app at localhost:8790 (adb forward) instead of a pretend one.
import { registerHooks } from 'node:module'
import { createServer } from 'node:http'
import { test } from 'node:test'
import assert from 'node:assert/strict'
const REAL = !!process.env.REAL, st = new Map(), seen = [], clip = Buffer.alloc(300000, 7)
globalThis.STORE = st
registerHooks({
  resolve: (s, c, next) => (s === '@zeppos/zml/base-side' ? { url: 'mock:side', shortCircuit: true } : next(s, c)),
  load: (u, c, next) => (u === 'mock:side' ? { format: 'module', source: 'export const BaseSideService = (o) => o, settingsLib = { getItem: (k) => globalThis.STORE.get(k), setItem: (k, v) => { globalThis.STORE.set(k, v) } }', shortCircuit: true } : next(u, c)),
})
let S, outcome = 'transferred', got, place = (want) => ({ filePath: want || 'data://download/tmp1' }), good = () => true
globalThis.AppSideService = (o) => { S = o }
globalThis.transferFile = { getOutbox: () => ({ enqueueFile(path, params) {
  const on = {}; got = { path, params }
  setTimeout(async () => { if (!good(path)) return on.change({ data: { readyState: 'error' } }); for (let k = 1; k <= 4; k++) { on.progress({ data: { fileSize: 400, loadedSize: k * 100 } }); await new Promise((r) => setTimeout(r, 20)) } on.change({ data: { readyState: outcome } }) }, 5)
  return { on: (e, f) => { on[e] = f } }
} }) }
await import('../app-side/index.js')
let bytes = 0
S.fetch = async ({ url, method, body }) => { const r = await fetch(url, { method, body }); return { body: await r.text() } }
S.download = (url, { filePath } = {}) => {
  const task = {}
  fetch(url).then(async (r) => { bytes = (await r.arrayBuffer()).byteLength; r.ok ? task.onSuccess({ statusCode: r.status, ...place(filePath) }) : task.onFail({ code: r.status, message: 'refused' }) }, (e) => task.onFail({ code: -1, message: 'no way there' }))
  return task
}
let called, has
S.call = (d) => { called = d }
const ask = (q) => new Promise((ok) => S.onRequest(q, (e, d) => ok(d)))
const until = async (f) => { for (let k = 0; k < 900 && !f(); k++) await new Promise((r) => setTimeout(r, 25)); assert.ok(f(), 'status: ' + st.get('status')) }
S.onInit()

test('without the phone app the watch hears it, and the settings say why', { skip: REAL }, async () => {
  assert.deepEqual(await ask({ do: 'sync', have: [1], gone: [2] }), { ok: false, why: 'Open Rect Player on the phone' })
  assert.match(st.get('status'), /localhost:8790: .+\n127\.0\.0\.1:8790: .+/)
})
test('the list, one video to the watch, and the numbers back to the phone app', async (t) => {
  const srv = REAL ? null : createServer((q, r) => {
    if (q.url === '/api/clips') return r.end(JSON.stringify({ clips: [{ id: 'a', uid: 7, title: 'One', state: 'ready', length: 5, bytes: clip.length }, { id: 'b', title: 'Two', state: 'busy', done: 40 }, { id: 'gone', title: 'Three', state: 'ready', bytes: 1 }] }))
    if (q.url === '/clips/a.dcv') return r.end(clip)
    if (q.url === '/api/sync' || q.url === '/api/has') { let b = ''; q.on('data', (d) => { b += d }); q.on('end', () => { if (q.url === '/api/has') { has = b; return r.end('{}') } assert.deepEqual(JSON.parse(b), { have: [1], gone: [2] }); r.end(JSON.stringify({ clips: [{ id: 'a', uid: 7, title: 'One', state: 'ready', length: 5, bytes: clip.length }, { id: 'b', title: 'Two', state: 'busy', done: 40 }] })) }); return }
    if (q.url === '/report') { let b = ''; q.on('data', (d) => { b += d }); q.on('end', () => { seen.push(b); r.end('{}') }); return }
    r.statusCode = 404; r.end()
  })
  if (srv) { await new Promise((ok) => srv.listen(8790, '127.0.0.1', ok)); t.after(() => { srv.closeAllConnections(); srv.close() }) }
  const { clips } = await ask({ do: 'sync', have: [1], gone: [2] }), c = clips.filter((q) => q.state === 'ready')[0]
  assert.equal(st.get('status'), '')
  const get = async (id) => { called = null; const r = await ask({ do: 'get', id }); if (r.ok) await until(() => called); return r }
  assert.deepEqual(await get(c.id), { ok: true }); assert.deepEqual(called, { end: true, failed: false, uid: c.uid })
  assert.equal(bytes, c.bytes); assert.deepEqual(got, { path: 'data://download/tmp1', params: { id: c.id, uid: c.uid, title: c.title, bytes: c.bytes } })
  assert.match(st.get('status'), /Phone app to Zepp: .* MB in .* s\nTo the watch: .* KB\/s, longest pause/)
  if (REAL) return console.log(clips, st.get('status'))
  assert.equal(clips[1].done, 40); assert.equal(has, '7')
  assert.deepEqual(await get('b'), { ok: false, why: 'It is gone' })
  let tries = 0 // the line breaks once, then it works
  good = () => ++tries > 1
  await get('a'); assert.equal(called.failed, false); assert.equal(tries, 2)
  good = () => false
  await get('a'); assert.equal(called.failed, true); assert.match(st.get('status'), /failed: the transfer broke off/)
  good = () => true
  await get('gone'); assert.equal(called.failed, true); assert.match(st.get('status'), /failed: Zepp could not download it, refused/)
  const first = ask({ do: 'get', id: 'a' }); await first; assert.equal((await ask({ do: 'get', id: 'a' })).why, 'Already sending'); await until(() => !S.busy)
  await ask({ do: 'note', text: 'hello' }); await until(() => seen.at(-1) === 'hello')
})
