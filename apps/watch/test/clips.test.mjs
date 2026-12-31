// The real list of clips on a pretend storage.
import { registerHooks } from 'node:module'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
const U = globalThis.U = { files: new Map(), full: false }
const lib = new URL('../lib/', import.meta.url).href
const FS = `const U = globalThis.U, open = new Map(), at = new Map(), key = (p) => p.replace('data://', ''); let id = 0
export const O_CREAT = 1, O_RDONLY = 0, O_RDWR = 2, O_TRUNC = 4, mkdirSync = () => 0, closeSync = () => 0, renameSync = () => -1
export const openSync = ({ path, flag }) => { const k = key(path); if (flag & 1) U.files.set(k, new Uint8Array(0)); else if (!U.files.has(k)) return -1; open.set(++id, k); return id }
export const openAssetsSync = () => -1
export const statSync = ({ path }) => { const f = U.files.get(key(path)); return f && { size: f.length } }
export const readSync = ({ fd, buffer, options: o }) => { new Uint8Array(buffer, o.offset, o.length).set(U.files.get(open.get(fd)).subarray(o.position, o.position + o.length)); return o.length }
export const writeSync = ({ fd, buffer, options: o }) => { if (U.full) return 0; const k = open.get(fd), a = U.files.get(k), b = new Uint8Array(a.length + o.length); b.set(a); b.set(new Uint8Array(buffer, o.offset, o.length), a.length); U.files.set(k, b); return o.length }
export const readdirSync = ({ path }) => [...U.files.keys()].filter((k) => k.startsWith(key(path) + '/')).map((k) => k.slice(key(path).length + 1))
export const rmSync = ({ path }) => (U.files.delete(key(path)) ? 0 : -1)`
registerHooks({
  resolve: (s, c, next) => (s === '@zos/fs' ? { url: 'sim:fs', shortCircuit: true } : s === './bundled' ? { url: 'sim:bundled', shortCircuit: true } : s === '@zos/storage' ? { url: 'data:text/javascript,export class LocalStorage { getItem() {} setItem() {} }', shortCircuit: true } : /^\.\/(fsx|label|dcv|player|notes|places)$/.test(s) ? { url: lib + s.slice(2) + '.js', shortCircuit: true } : next(s, c)),
  load: (u, c, next) => (u.startsWith('sim:') ? { format: 'module', source: u === 'sim:fs' ? FS : 'export const BUNDLED = []', shortCircuit: true } : next(u, c)),
})
const { listClips, deleteClip } = await import('../lib/clips.js')
const { keepPlace, placeOf } = await import('../lib/places.js')
const clip = new Uint8Array(readFileSync(new URL('film.dcv', import.meta.url)))

test('a clip is listed with its picture, and also when there is no room for the picture', () => {
  U.files.set('download/film.dcv', clip)
  U.full = true
  let [c] = listClips()
  assert.equal(c.title, 'Test film'); assert.ok(!c.thumb)
  assert.ok(Math.abs(c.fps - 23.976) < 1e-9 && Math.abs(c.duration - 20.06) < 0.1, `${c.fps} ${c.duration}`)
  assert.equal([...U.files.keys()].length, 1, 'no half picture stays')
  U.full = false
  ;[c] = listClips()
  assert.ok(U.files.get(c.thumb.slice(7)).length > 100)
  // where it was left: kept in the middle, not at the start or the end, and gone with the clip
  assert.equal(placeOf(c.id), 0)
  keepPlace(c.id, 9.5, c.duration); assert.equal(placeOf(c.id), 9.5)
  keepPlace(c.id, c.duration - 1, c.duration); assert.equal(placeOf(c.id), 0)
  keepPlace(c.id, 7, c.duration); keepPlace(c.id, 0.2, c.duration); assert.equal(placeOf(c.id), 0)
  U.full = true; keepPlace(c.id, 7, c.duration); assert.equal(placeOf(c.id), 0); U.full = false
  keepPlace(c.id, 7, c.duration)
  deleteClip(c)
  assert.equal(listClips().length, 0)
  assert.equal(U.files.size, 0, 'nothing is left')
})

test('a clip for the player before this one is listed, so that it can be deleted', () => {
  const old = new Uint8Array(clip)
  old[3] = 50 // DCV2
  U.files.set('download/before.dcv', old)
  const [c] = listClips()
  assert.equal(c.old, true)
  deleteClip(c)
  assert.equal(U.files.size, 0)
})
