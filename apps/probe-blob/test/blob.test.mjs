// The real page on a pretend watch: without Blob, with it, and when a way closes the app.
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import assert from 'node:assert/strict'
const U = globalThis.U = { all: [], files: new Map(), shown: [] }
const mock = {
  '@zos/ui': `const U = globalThis.U; export const widget = Object.fromEntries(['TEXT','BUTTON','FILL_RECT','CANVAS','IMG'].map((n) => [n, n])), prop = {}, align = {}, text_style = {}, setStatusBarVisible = () => {}
export const createWidget = (type, o) => { if (type === 'IMG') { if (U.crash && typeof o.src !== 'string') throw U.crash; U.shown.push(o.src) } const w = { type, o, drawImage: (p) => U.shown.push(p.image) }; U.all.push(w); return w }, deleteWidget = (w) => { U.all.splice(U.all.indexOf(w), 1) }`,
  '@zos/device': 'export const getDeviceInfo = () => ({ width: 432, height: 514 })',
  '@zos/display': 'export const setPageBrightTime = () => {}, resetPageBrightTime = () => {}',
  '@zos/fs': `const F = globalThis.U.files; export const O_CREAT = 1, O_RDONLY = 0, O_RDWR = 2, O_TRUNC = 4, closeSync = () => 0, openSync = ({ path }) => { U.path = path; return 3 }, rmSync = ({ path }) => (F.delete(path), 0), statSync = ({ path }) => { if (!F.has(path)) throw new Error('none'); return { size: F.get(path).length } }
export const readSync = ({ buffer }) => { new Uint8Array(buffer).set(F.get(U.path)); return buffer.byteLength }, writeSync = ({ buffer, options: o }) => { F.set(U.path, new Uint8Array(buffer).slice(0, o.length)); return o.length }`,
}
registerHooks({ resolve: (s, c, next) => (mock[s] ? { url: 'mock:' + s, shortCircuit: true } : next(s, c)), load: (u, c, next) => (u.startsWith('mock:') ? { format: 'module', source: mock[u.slice(5)], shortCircuit: true } : next(u, c)) })
let page; globalThis.Page = (p) => { page = p }
await import('../page/index.js')
const open = () => { U.all.length = 0; page.build() }
const press = (t) => U.all.find((w) => w.type === 'BUTTON' && w.o.text.startsWith(t)).o.click_func()
const text = () => U.all.filter((w) => w.type === 'TEXT').map((w) => w.o.text).join('\n')
const RealBlob = globalThis.Blob, make = URL.createObjectURL

test('without Blob only the normal file is tried', () => {
  delete globalThis.Blob; delete URL.createObjectURL
  open(); assert.match(text(), /not on this watch/); assert.doesNotMatch(text(), /on canvas/)
  press('Try: 1 of 1'); assert.equal(U.shown.at(-1), 'data://blob_control.png'); assert.deepEqual([...U.files.get('blob_control.png').slice(1, 4)], [80, 78, 71])
  press('Yes'); assert.match(text(), /normal file: WORKS/); assert.ok(!/Error/.test(text())); press('Start again')
})
test('with Blob every way is tried, and one that closes the app is remembered', () => {
  globalThis.Blob = RealBlob; URL.createObjectURL = make
  open(); assert.match(text(), /YES/); press('Try: 1 of 5'); press('Yes'); press('Try: 2')
  assert.ok(U.shown.at(-1) instanceof RealBlob); assert.equal(U.shown.at(-1).size, U.files.get('blob_control.png').length)
  open() // the watch closed the app here
  assert.match(text(), /Blob on image: closed the app/)
  press('Try: 3'); press('No'); press('Try: 4'); assert.match(U.shown.at(-1), /^blob:/); press('No'); press('Try: 5'); press('Yes')
  assert.match(text(), /blob: address on canvas: WORKS/); assert.doesNotMatch(text(), /not tried/); press('Start again')
})
test('an error is shown, not lost', () => { U.crash = new Error('bad src'); press('Try: 1'); press('Yes'); press('Try: 2'); assert.match(text(), /Blob on image: error: bad src/) })
