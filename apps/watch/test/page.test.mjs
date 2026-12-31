// The real player page on a pretend screen. DUMP=folder also writes what is on the screen, for tools that draw it.
import { registerHooks } from 'node:module'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
const U = globalThis.U = { at: {}, all: [], page: null, calls: [], files: new Map(), vol: 40, later: [], back: 0 }
U.asset = readFileSync(new URL('../glyphs.bin', import.meta.url))
const lib = new URL('../', import.meta.url).href
const mock = {
  '@zos/ui': `const U = globalThis.U
export const widget = { IMG: 'IMG', TEXT: 'TEXT', FILL_RECT: 'FILL_RECT', CANVAS: 'CANVAS' }, prop = { X: 'x', MORE: 'more', VISIBLE: 'vis' }, event = { CLICK_UP: 'up', CLICK_DOWN: 'down', MOVE: 'move' }, align = { LEFT: 'l', RIGHT: 'r', CENTER_H: 'c', CENTER_V: 'v' }, text_style = {}
export const setStatusBarVisible = () => {}
export const createWidget = (type, o) => { const w = { type, o: { ...o }, vis: true, on: {}, setProperty(k, v) { if (w.gone) throw new Error('a deleted widget is used'); if (k === 'vis') w.vis = v; else if (k === 'x') w.o.x = v; else Object.assign(w.o, v) }, addEventListener(e, f) { w.on[e] = f } }; U.all.push(w); return w }
export const deleteWidget = (w) => { if (U.touching) throw new Error('widgets are made anew in the middle of a touch'); w.gone = true; U.all = U.all.filter((q) => q !== w) }`,
  '@zos/device': 'export const getDeviceInfo = () => globalThis.SCREEN',
  '@zos/display': 'export const pauseDropWristScreenOff = () => {}, resetDropWristScreenOff = () => {}, resetPageBrightTime = () => {}, setPageBrightTime = () => {}',
  '@zos/storage': 'export class LocalStorage { getItem() {} setItem() {} }',
  '@zos/page': 'export const setScrollLock = () => {}',
  '@zos/router': 'export const back = () => { globalThis.U.back++ }',
  '@zos/interaction': `export const GESTURE_UP = 1, GESTURE_DOWN = 2, GESTURE_LEFT = 3, GESTURE_RIGHT = 4, onGesture = (o) => { globalThis.U.gesture = o.callback }, offGesture = () => {}`,
  '@zos/fs': `const U = globalThis.U, open = new Map(); let id = 0
export const O_CREAT = 1, O_RDONLY = 0, O_RDWR = 2, O_TRUNC = 4, mkdirSync = () => 0, readdirSync = () => [], rmSync = () => 0
export const openAssetsSync = () => { open.set(++id, U.asset); return id }, closeSync = () => 0
export const openSync = ({ path }) => { open.set(++id, path); return id }
export const statSync = ({ path }) => { const f = U.files.get(path); return f && { size: f.length } }
export const readSync = ({ fd, buffer, options: o }) => { const p = o.position || 0; new Uint8Array(buffer, o.offset, o.length).set(open.get(fd).subarray(p, p + o.length)); return o.length }
export const writeSync = ({ fd, buffer, options: o }) => { U.files.set(open.get(fd), new Uint8Array(buffer.slice(o.offset, o.offset + o.length))); return o.length }`,
  '../lib/audio': 'export const playAudio = () => {}, stopAudio = () => {}, getVolume = () => globalThis.U.vol, setVolume = (v) => { globalThis.U.vol = v; return true }',
  '../lib/clips': `export const clock = (s) => { s = Math.floor(s); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') }, listClips = () => ['a', 'b', 'c'].map((id) => ({ id, title: 'Sunrise over the mountain lake', path: id }))`,
  '../lib/places': `export const placeOf = (id) => globalThis.U.at[id] || 0, keepPlace = (id, s) => { globalThis.U.at[id] = s }`,
  '../lib/player': `export const createPlayer = (audio, ev) => { const U = globalThis.U, on = (n, s) => (...a) => { U.calls.push([n, ...a]); if (s) ev.phase(s) }; U.ev = ev
return { stat: {}, position: 131, phase: 'play', info: null, pause: on('pause', 'pause'), resume: on('resume', 'play'), seek: on('seek', 'play'), unload() {}, view(s) { U.stage = s; s.show(s.canvases[0]); s.hide(s.canvases[1]) }, load(p, a, i, at) { U.from = at; on('load', 'play')(p); return { duration: 438, w: 16, h: 9 } } } }`,
}
registerHooks({
  resolve: (s, c, next) => (mock[s] ? { url: 'mock:' + s, shortCircuit: true } : s === './dcv' ? { url: new URL('../../../packages/codec/dcv.js', import.meta.url).href, shortCircuit: true } : s === '../lib/label' ? { url: lib + 'lib/label.js', shortCircuit: true } : s === './fsx' ? { url: lib + 'lib/fsx.js', shortCircuit: true } : next(s, c)),
  load: (u, c, next) => (u.startsWith('mock:') ? { format: 'module', source: mock[u.slice(5)], shortCircuit: true } : next(u, c)),
})
globalThis.Page = (p) => { U.page = p }
let timers = 0
globalThis.setTimeout = (f, ms) => { U.later.push({ id: ++timers, f, ms }); return timers }
globalThis.clearTimeout = (id) => { U.later = U.later.filter((q) => q.id !== id) }
const after = (ms) => { const go = U.later.filter((q) => q.ms <= ms); U.later = U.later.filter((q) => q.ms > ms); for (const q of go) q.f() }

// every size of screen in tools/devices.json
const SCREENS = [...new Map(JSON.parse(readFileSync(new URL('../tools/devices.json', import.meta.url), 'utf8')).map((d) => [d.w + 'x' + d.h, [d.name.replace('Amazfit ', ''), d.w, d.h]])).values()]

for (const touch of ['images take touches', 'images take none', 'all layers get them']) for (const [name, width, height] of SCREENS) test(`controls follow the video, every touch does its job: ${name}, ${touch}`, async () => {
  globalThis.SCREEN = { width, height }
  await import(lib + 'page/player.js?' + width + encodeURIComponent(touch))
  Object.assign(U, { at: {}, all: [], calls: [], files: new Map(), vol: 40, later: [], back: 0 })
  const p = U.page, corner = width === height ? width / 2 : Math.round(width * 0.245)
  p.onInit(JSON.stringify({ id: 'a', title: 'Sunrise over the mountain lake', path: 'a' }))
  p.build()
  // a touch belongs to the widget where it began
  let held = []
  const send = (e) => (i) => {
    if (e === 'down') held = U.all.filter((w) => w.vis && i.x >= w.o.x && i.x < w.o.x + w.o.w && i.y >= w.o.y && i.y < w.o.y + w.o.h && !(w.type === 'IMG' && touch === 'images take none')).reverse()
    if (e === 'down' && touch !== 'all layers get them') held = held.slice(0, 1)
    assert.ok(held.length, 'something takes the touch')
    U.touching = true
    for (const w of held) w.on[e](i)
    U.touching = false
    after(30)
  }
  const sheet = { on: { down: send('down'), move: send('move'), up: send('up') } }
  // places are given the way the viewer sees them; the screen gets them turned back
  const raw = (x, y) => (p.side ? { x: width - y, y: x } : { x, y })
  const drag = (...points) => { sheet.on.down(raw(...points[0])); for (const q of points.slice(1)) sheet.on.move(raw(...q)); sheet.on.up(raw(...points.at(-1))) }
  const tap = (x, y) => drag([x, y])
  const open = () => { if (!p.open) tap(p.L.vw / 2, 130); assert.ok(p.open, 'a tap opens the controls') }
  const dump = (n) => { if (process.env.DUMP) writeFileSync(`${process.env.DUMP}/${name.replace(' ', '')}-${n}.json`, JSON.stringify({ width, height, side: p.side, widgets: U.all.filter((w) => w.vis).map((w) => ({ type: w.type, ...w.o, pic: /^data:/.test(w.o.src || '') ? Buffer.from(U.files.get(w.o.src.slice(7)) || []).toString('base64') : undefined })) })) }
  /** Nothing leaves the screen, is cut by its round corners, or lies on something else. */
  function layout(what) {
    const seen = U.all.filter((w) => w.vis && w.type !== 'CANVAS' && w !== U.all[0] && !(w.type === 'TEXT' && !w.o.text) && w !== p.numText)
    for (const w of seen) {
      const { x, y, w: ww, h, src } = w.o
      assert.ok(x >= 0 && y >= 0 && x + ww <= width && y + h <= height, `${what}: ${src || w.o.text || 'bar'} leaves the screen ${[x, y, ww, h]}`)
      if (src) {
        assert.ok(src === 'px.png' || /^data:/.test(src) || existsSync(new URL('../assets/bip-max/' + src, import.meta.url)), what + ': no file ' + src)
        if (!/^data:/.test(src) && src !== 'px.png' && src !== 'knob.png') assert.equal(/_t\.png$/.test(src), p.side, `${what}: ${src} lies the wrong way`)
      }
      for (const [cx, cy, a, b] of [[corner, corner, x, y], [width - corner, corner, x + ww, y], [corner, height - corner, x, y + h], [width - corner, height - corner, x + ww, y + h]]) {
        const out = (cx === corner ? a < cx : a > cx) && (cy === corner ? b < cy : b > cy), round = Object.values(p.w.buttons).includes(w) ? ww * 0.3 : w.o.radius || 0
        const [mx, my] = round ? [a === x ? x + round : a - round, b === y ? y + round : b - round] : [a, b]
        if (out) assert.ok(Math.hypot(mx - cx, my - cy) + round <= corner + 0.5, `${what}: ${src || w.o.text || 'bar'} is cut by the corner`)
      }
    }
    if (p.open) {
      const b = Object.entries(p.L.buttons)
      for (const [k, [x, y, s]] of b) {
        for (const [l, [x2, y2, s2]] of b) if (k < l) assert.ok(Math.hypot(x - x2, y - y2) >= (s + s2) / 2 + 4, `${what}: ${k} and ${l} touch`)
        assert.ok(y + s / 2 <= p.L.panel.y, `${what}: ${k} lies on the panel`)
      }
    }
  }
  function box(m, w, h) { // the picture keeps its shape, whole or filling, in the middle
    const b = p.box2, what = `${m} ${w}:${h}`, turned = m.startsWith('turn'), [vw, vh] = turned ? [h, w] : [w, h]
    const st = U.stage, [c, other] = st.canvases
    assert.equal(st.side, turned, what)
    assert.ok(U.all.indexOf(c) === 1 && U.all.indexOf(other) === 2, what + ': the canvases lie behind everything else')
    assert.equal(U.all.filter((q) => q.type === 'CANVAS').length, 2)
    assert.deepEqual([c.o.x + st.box.x, c.o.y + st.box.y, st.box.w, st.box.h], [b.x, b.y, b.w, b.h], what)
    assert.ok(c.o.x >= 0 && c.o.y >= 0 && c.o.x + c.o.w <= width && c.o.y + c.o.h <= height && other.o.x >= width, what)
    assert.ok(Math.abs(b.w / b.h / (vw / vh) - 1) < 0.01, what + ' is stretched')
    assert.ok(Math.abs(b.x + b.w / 2 - width / 2) <= 1 && Math.abs(b.y + b.h / 2 - height / 2) <= 1, what + ' is off the middle')
    const [f, g] = [b.w / width, b.h / height], one = m.endsWith('fill') ? Math.min(f, g) : Math.max(f, g)
    assert.ok(Math.abs(one - 1) < 0.005, what + ' has the wrong size')
  }

  for (const side of [false, true]) {
    const what = side ? 'sideways' : 'upright', at = (k) => p.L.buttons[k].slice(0, 2)
    open()
    if (p.side !== side) { tap(...at('turn')); assert.equal(p.side, side) }
    open(); layout(what); dump(what)
    tap(...at('play')); assert.equal(U.calls.at(-1)[0], 'pause')
    layout(what + ' paused')
    tap(...at('play')); assert.equal(U.calls.at(-1)[0], 'resume')
    tap(...at('fwd')); assert.deepEqual(U.calls.at(-1), ['load', 'b']); assert.equal(U.at.a, 131, 'the place is kept')
    open(); tap(...at('back')); assert.deepEqual(U.calls.at(-1), ['load', 'a']); assert.equal(U.from, 131, 'and it goes on there')
    for (const m of ['fill', 'whole']) { open(); tap(...at('fit')); assert.equal(p.mode, side ? (m === 'fill' ? 'turnfill' : 'turn') : m); box(p.mode, 16, 9) }
    // position: follows the finger, jumps once when it leaves
    const { seek, volume } = p.L, n = U.calls.length
    open(); drag([seek.x, seek.y], [seek.x + seek.w * 0.3, seek.y], [seek.x + seek.w / 2, seek.y + 30])
    assert.equal(U.calls.length, n + 1)
    assert.ok(Math.abs(U.calls.at(-1)[1] - 219) < 2)
    // volume: the slide, and up or down anywhere on the picture
    open(); drag([volume.x + 5, volume.y], [volume.x + volume.w * 0.75, volume.y]); assert.equal(U.vol, 75)
    drag([volume.x + 5, volume.y], [volume.x - 40, volume.y]); assert.equal(U.vol, 0)
    layout(what + ' silent')
    after(3500); assert.equal(p.open, false, 'the controls go by themselves')
    U.vol = 40
    const x = p.L.vw / 2, y = p.L.vh / 2
    sheet.on.down(raw(x, y)); sheet.on.move(raw(x, y - 40)); sheet.on.move(raw(x, y - p.L.vh * 0.3))
    assert.equal(U.vol, Math.round(40 + 50 - 4000 / (p.L.vh * 0.6))); assert.equal(p.hudOn, true); assert.equal(U.gesture(1), true, 'the system does not take the swipe')
    layout(what + ' volume'); dump(what + '-volume')
    sheet.on.up(raw(x, y - p.L.vh * 0.3))
    after(800); assert.equal(p.hudOn, false); assert.equal(p.open, false, 'a drag is not a tap')
    // the way back stays the viewer's swipe to the right
    const b = U.back
    if (side) { assert.equal(U.gesture(2), true); assert.equal(U.back, b + 1); assert.equal(U.gesture(4), true) } else assert.ok(!U.gesture(4))
    // long press: numbers, and the controls stay as they were
    sheet.on.down(raw(x, y)); after(700); assert.equal(p.stats, true); sheet.on.up(raw(x, y)); assert.equal(p.open, false)
    p.numbers(false)
    // messages lie the same way
    U.ev.error('storage full'); layout(what + ' message'); dump(what + '-message'); assert.equal(p.w.notePic.vis, side); assert.equal(p.w.note.vis, !side)
    U.ev.phase('buffer', 0.4); layout(what + ' loading'); dump(what + '-loading'); U.ev.phase('play')
    assert.equal(p.w.waitTrack.vis, false)
    // with the controls there, a message takes the panel's place and loading keeps quiet
    open(); U.ev.error('storage full'); assert.equal(p.w.panel.vis, false); assert.equal(p.w.noteBack.vis, true); layout(what + ' message, controls'); dump(what + '-stop')
    U.ev.phase('buffer', 0.4); assert.equal(p.w.panel.vis, true); assert.equal(p.w.noteBack.vis, false)
    U.ev.phase('play'); after(3500)
  }
  // other shapes: cinema, old television, upright phone video
  for (const [w, h] of [[239, 100], [4, 3], [9, 16], [1, 1]]) { p.shape = { w, h }; for (const t of [0, 1, 0, 1]) { p.view(t === 1); box(p.mode, w, h) } }
  // a watch that does not tell its volume shows no slide for it
  U.vol = -1; p.controls(true); assert.equal(p.w.volTrack.vis, false)
  U.at = {}; p.onDestroy(); assert.equal(U.at.a, 131, 'leaving keeps the place')
})
