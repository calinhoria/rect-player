// The search on pretend watches: one that lets the app out of its folder and has /tmp in memory, one that does not.
import { registerHooks } from 'node:module'
import { writeFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
const HOME = '/mnt/data/js_apps/data/00114CB7'
const U = globalThis.U = { all: [], files: new Map(), out: true, crash: '', wrote: [] }
const DIRS = ['/', '/tmp', '/mnt', '/mnt/data', '/mnt/data/log', '/mnt/data/ota', '/mnt/data/syslog', '/mnt/ramdump', '/mnt/system', '/mnt/data/js_apps', '/mnt/data/js_apps/data', HOME]
U.real = (p) => {
  if (U.crash && p === U.crash) throw new Error('CRASH')
  if (/^(?!data:)\w+:\//.test(p)) return null
  p = p.replace('data://', '')
  if (!U.out) { const q = []; for (const x of p.split('/')) if (x === '..') q.pop(); else if (x && x !== '.') q.push(x); return HOME + (q.length ? '/' + q.join('/') : '') }
  const q = []
  for (const x of (p[0] === '/' ? p : HOME + '/' + p).split('/')) if (x === '..') q.pop(); else if (x && x !== '.') q.push(x)
  return '/' + q.join('/')
}
U.dir = (p) => DIRS.includes(p)
U.list = (p) => [...new Set([...DIRS, ...U.files.keys()].filter((k) => k !== p && k.startsWith(p === '/' ? '/' : p + '/')).map((k) => k.slice(p === '/' ? 1 : p.length + 1).split('/')[0]).filter(Boolean))]
const mock = {
  '@zos/ui': `const U = globalThis.U; export const widget = Object.fromEntries(['IMG','TEXT','BUTTON','FILL_RECT'].map((n) => [n, n])), prop = { MORE: 'MORE' }, align = { LEFT: 'l', CENTER_H: 'c', CENTER_V: 'v' }, text_style = { WRAP: 'wrap' }, setStatusBarVisible = () => {}
export const createWidget = (type, o) => { const w = { type, o: { ...o }, setProperty(k, v) { Object.assign(w.o, v) } }; U.all.push(w); return w }
export const deleteWidget = (w) => { U.all.splice(U.all.indexOf(w), 1) }`,
  '@zos/device': 'export const getDeviceInfo = () => ({ width: 432, height: 514 })',
  '@zos/display': 'export const setPageBrightTime = () => {}, resetPageBrightTime = () => {}',
  '@zos/fs': `const U = globalThis.U, open = new Map(); let id = 0
export const O_CREAT = 1, O_RDONLY = 0, O_RDWR = 2, O_TRUNC = 4, closeSync = ({ fd }) => { open.delete(fd); return 0 }
export const rmSync = ({ path }) => { const p = U.real(path); return p && U.files.delete(p) ? 0 : -1 }
export const readdirSync = ({ path }) => { const p = U.real(path); return p && U.dir(p) ? U.list(p) : undefined }
export const statSync = ({ path }) => { const p = U.real(path), f = p && U.files.get(p); return f ? { size: f.length } : p && U.dir(p) ? { size: 0 } : undefined }
export const openSync = ({ path, flag }) => { const p = U.real(path); if (!p) return -1; if (flag & 1) { if (!U.dir(p.replace(/\\/[^/]*$/, '') || '/')) return -1; U.wrote.push(p); if (flag & 4) U.files.set(p, new Uint8Array(0)) } else if (!U.files.has(p)) return -1; open.set(++id, p); return id }
export const readSync = ({ fd, buffer, options: o }) => { new Uint8Array(buffer).set(U.files.get(open.get(fd)).subarray(0, o.length)); return o.length }
export const writeSync = ({ fd, buffer, options: o }) => { U.files.set(open.get(fd), new Uint8Array(buffer.slice(0, o.length))); return o.length }`,
}
registerHooks({ resolve: (s, c, next) => (mock[s] ? { url: 'mock:' + s, shortCircuit: true } : next(s, c)), load: (u, c, next) => (u.startsWith('mock:') ? { format: 'module', source: mock[u.slice(5)], shortCircuit: true } : next(u, c)) })
let page, q = []
globalThis.Page = (p) => { page = p }
globalThis.setTimeout = (f) => { q.push(f); return q.length }
globalThis.clearTimeout = () => {}
await import('../page/index.js')
const shots = []
const texts = () => U.all.map((w) => w.o.text || '').join('\n')
const shot = () => { for (const w of U.all) if (w.o.w) assert.ok(w.o.x >= 0 && w.o.x + w.o.w <= 432 && w.o.y + w.o.h <= 514, JSON.stringify(w.o)); assert.doesNotMatch(texts(), /Error/); shots.push(U.all.map((w) => ({ type: w.type, ...w.o, click_func: undefined }))) }
const press = (t) => { const b = U.all.find((w) => w.type === 'BUTTON' && w.o.text === t); assert.ok(b, t + ' in ' + texts()); b.o.click_func() }
const run = () => { while (q.length) q.shift()() }
const open = () => { q = []; U.all.length = 0; page.build() }
const pages = () => { for (let i = 0; i < 3; i++) { shot(); press('Page') } }
const restart = () => { for (const k of [...U.files.keys()]) if (k.startsWith('/tmp/')) U.files.delete(k); open() }

test('finds the folder in memory and asks for a picture from it', () => {
  open(); shot(); press('Start'); run(); pages()
  const dirs = page.n.found.filter((f) => !f.no).map((f) => f.dir)
  assert.ok(dirs.includes('/tmp') && dirs.includes('/mnt/data/log') && dirs.includes('../../../syslog'), dirs.join())
  assert.ok(!U.wrote.some((p) => /ota|dump|system/.test(p)), 'system folders are never written')
  open(); assert.match(texts(), /All files are still there/)
  restart(); assert.match(texts(), /GONE/); assert.deepEqual([...new Set(page.n.found.filter((f) => f.now === 'gone').map((f) => U.real(f.dir)))], ['/tmp']); pages()
  press('Picture'); shot(); while (U.all.some((w) => w.o.text === 'Yes')) { press('Yes'); run() } pages()
  press('Clean up'); assert.deepEqual([...U.files.keys()], [HOME + '/notes_memory1.txt'])
})
test('a folder that closes the app is skipped', () => {
  U.crash = '/ramfs'; const real = page.safe; press('Start')
  page.safe = (f) => f(); let died = false
  U.dir = ((d) => (p) => d(p))(U.dir)
  // on the watch the app is simply gone at this point
  const l = U.real; U.real = (p) => { if (p === '/ramfs') { died = true; throw 'gone' } return l(p) }
  while (q.length && !died) q.shift()()
  U.real = l; U.crash = ''; page.safe = real
  open(); run(); assert.deepEqual(page.n.bad, ['/ramfs']); assert.equal(page.n.step, 'left'); press('Page'); assert.match(texts(), /closed the app: \/ramfs/); press('Page'); press('Page'); press('Clean up')
})
test('an app that cannot leave its folder says so', () => {
  U.out = false; open(); press('Start'); run(); assert.match(texts(), /No other folder/); pages(); restart(); pages()
  assert.equal(page.n.found.filter((f) => !f.no).length, 1)
  if (process.env.SHOTS) writeFileSync(process.env.SHOTS, JSON.stringify(shots))
})
