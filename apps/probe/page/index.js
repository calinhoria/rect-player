// Can the watch play film strips (several pictures side by side in one file, moved along) instead of writing every picture?
// One tap runs all rows; a few ask what you saw. A row that closes the app is noted, and "Go on" continues after it.
// A page must not export anything: the watch stops at it with a black screen.
import * as ui from '@zos/ui'
import * as app from '@zos/app'
import { getDeviceInfo } from '@zos/device'
import { resetPageBrightTime, setPageBrightTime } from '@zos/display'
import { O_CREAT, O_RDONLY, O_RDWR, O_TRUNC, closeSync, mkdirSync, openAssetsSync, openSync, readSync, readdirSync, rmSync, statSync, writeSync } from '@zos/fs'
import { BUILD, PACK } from './sizes'

const { width: W, height: H } = getDeviceInfo()
const NOTES = 'notes_strips1.txt', MS = 1000 / 23.976, SETS = 50, RUN = 200 // strips in the long run
const PH = Math.round((W * 160) / 287), PY = 60, FONT = 'fonts/tiles.ttf'
const RIGHT = ui.align.RIGHT, LEFT = ui.align.LEFT

// ---- files
let asset = -1
function piece([at, len]) {
  if (!(asset >= 0)) asset = openAssetsSync({ path: 'pack.bin', flag: O_RDONLY })
  if (!(asset >= 0)) throw new Error('pack.bin missing')
  const b = new Uint8Array(len)
  if (readSync({ fd: asset, buffer: b.buffer, options: { offset: 0, length: len, position: at } }) < len) throw new Error('pack.bin short')
  return b
}
function write(path, b) {
  const fd = openSync({ path, flag: O_RDWR | O_CREAT | O_TRUNC })
  if (!(fd >= 0)) throw new Error('no file')
  try { if (writeSync({ fd, buffer: b.buffer, options: { offset: 0, length: b.length } }) < b.length) throw new Error('storage full') } finally { closeSync({ fd }) }
}
const drop = (path) => { try { return rmSync({ path }) === 0 } catch (e) { return false } }
const list = (path) => { try { return Array.from(readdirSync({ path }) || [], (f) => String(f).replace(/^.*\//, '')) } catch (e) { return [] } }
function save(notes) { const t = JSON.stringify(notes), b = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) b[i] = t.charCodeAt(i) & 127; try { write(NOTES, b) } catch (e) {} }
function load() {
  let fd = -1
  try {
    const n = statSync({ path: NOTES }).size, b = new Uint8Array(n)
    fd = openSync({ path: NOTES, flag: O_RDONLY })
    readSync({ fd, buffer: b.buffer, options: { offset: 0, length: n, position: 0 } })
    let t = ''
    for (let i = 0; i < n; i++) t += String.fromCharCode(b[i])
    return JSON.parse(t)
  } catch (e) { return {} } finally { if (fd >= 0) closeSync({ fd }) }
}
// A picture is remembered by its name, so every start of the app uses new ones.
const run = Date.now().toString(36).slice(-5)
let seq = 0
/** Files for a row: folders of 32, as the player has them. */
const name = (ext) => { const q = seq++; return 'f' + (q >> 5) + '/' + run + q + '.' + (ext || 'png') }
const src = (p) => 'data://' + p

// ---- numbers
const say = (e) => String((e && e.message) || e)
const mean = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0)
const r0 = (x) => String(Math.round(x))
const most = (a) => a.reduce((m, v) => Math.max(m, v), 0)
function memory() { try { return app.getPerformance('memory').memory.system.used } catch (e) { return -1 } }
const grown = (a, b) => (a >= 0 && b >= 0 ? ' ' + (b >= a ? '+' : '') + ((b - a) / 1048576).toFixed(1) + 'MB' : '')

// ---- rows: page of the table, name, go(t). t: the tools of begin()
const ROWS = []
const row = (page, title, go) => ROWS.push({ page, title, go })
const strip = (n, y) => ({ x: 0, y: y === undefined ? PY : y, w: W * n, h: PH, auto_scale: true })

// 1: load = a strip of a new name until it is drawn; step = to the next picture. Compare both with "nothing".
row(0, 'nothing', (t) => t.series(12, () => {}, (v) => t.done(r0(mean(v)) + ' ms')))
for (const [title, key, n] of [['strip of 2', 'n2', 2], ['strip of 4', 'n4', 4], ['strip of 7', 'n7', 7], ['strip of 8', 'n8', 8], ['7, no packing', 'raw7', 7]]) {
  row(0, title, (t) => {
    const files = Array.from({ length: 6 }, () => [name(), PACK[key][0]]), box = strip(n), m = memory()
    t.copy(files, () => {
      const im = t.img(box)
      t.series(6, (i) => im.setProperty(ui.prop.MORE, { ...box, src: src(files[i][0]) }), (load) =>
        t.series(n * 2, (i) => im.setProperty(ui.prop.MORE, { ...box, x: -W * ((i + 1) % n) }), (step) => {
          const r = 'load ' + r0(mean(load)) + ' (' + r0(most(load)) + ') step ' + r0(mean(step)) + grown(m, memory())
          im.setProperty(ui.prop.MORE, { ...box, x: -W * (n - 1) })
          t.ask('Is it picture ' + n + ', with red, green, blue in the corner?', ['Yes', 'No'], (a) => t.done(r + ' ' + a))
        }))
    })
  })
}

// 2: the film. Two images take turns: one plays, the other loads the next strip with 1 pixel on the screen.
for (const n of [7, 4]) row(0, 'film, ' + n + ' each', (t) => {
  const files = Array.from({ length: RUN }, (_, i) => [name(), PACK['film' + n][i % SETS]]), box = strip(n), park = { ...box, x: W - 1 }
  t.copy(files, () => {
    const m = memory(), loads = []
    let front = t.img({ ...box, src: src(files[0][0]) }), back = t.img({ ...park, src: src(files[1][0]) })
    let ready = 1, at = 0, shown = 0, lost = 0, start = 0, before = 0, gap = 0
    const end = () => {
      const q = RUN / 4
      const r = 'lost ' + lost + ' load ' + r0(mean(loads.slice(0, q))) + '>' + r0(mean(loads.slice(-q))) + ' max ' + r0(most(loads)) + ' gap ' + r0(gap) + grown(m, memory())
      t.ask('Was it smooth to the end, with no flashes or double pictures?', ['Yes', 'No'], (a) => t.done(r + ' ' + a))
    }
    const tick = () => {
      const now = Date.now(), k = Math.floor((now - start) / MS)
      if (k <= shown) return t.wait(Math.max(1, Math.ceil(start + (shown + 1) * MS - now)), tick)
      lost += k - shown - 1
      if (before) gap = Math.max(gap, now - before)
      before = now
      shown = k
      const s = Math.floor(k / n), x = -W * (k % n)
      if (s >= RUN) return end()
      if (s === at) { front.setProperty(ui.prop.MORE, { ...box, x }); return t.wait(1, tick) }
      at = s
      if (s === ready) {
        back.setProperty(ui.prop.MORE, { ...box, x })
        front.setProperty(ui.prop.MORE, park)
        const f = front; front = back; back = f
      } else front.setProperty(ui.prop.MORE, { ...box, x, src: src(files[s][0]) })
      t.wait(1, () => {
        if (s + 1 < RUN) {
          const a = Date.now()
          ready = s + 1
          back.setProperty(ui.prop.MORE, { ...park, src: src(files[ready][0]) })
          return t.wait(1, () => {
            loads.push(Date.now() - a)
            if (s % 50 === 49) { const b = Date.now(); t.progress('closed at strip ' + (s + 1)); start += Date.now() - b; before = 0 } // the film waits for this note
            tick()
          })
        }
        tick()
      })
    }
    t.wait(600, () => { start = Date.now(); tick() })
  })
})

// 3: where may the next strip wait? "ahead" = giving it, "then" = showing it. A small "then" = it really was loaded ahead.
for (const way of ['1 pixel', 'off screen', 'hidden', 'see-through', 'covered']) row(1, 'wait: ' + way, (t) => {
  const files = Array.from({ length: 7 }, (_, i) => [name(), PACK.film7[i * 7]]), box = strip(7)
  const off = way === 'off screen' ? { ...box, x: W + 20 } : way === '1 pixel' ? { ...box, x: W - 1 } : way === 'see-through' ? { ...box, alpha: 0 } : box
  t.copy(files, () => {
    const loads = [], shows = []
    let old = t.img({ ...box, src: src(files[0][0]) }), i = 1
    const next = () => {
      if (i > 6) return t.done('ahead ' + r0(mean(loads)) + ' then ' + r0(mean(shows)) + ' (' + r0(most(shows)) + ')')
      const p = src(files[i][0]), b = t.img(off)
      let cover = null
      if (way === 'hidden') b.setProperty(ui.prop.VISIBLE, false)
      if (way === 'covered') cover = t.img({ ...box, src: src(files[i - 1][0]) }) // a cover has to be younger
      t.time(() => b.setProperty(ui.prop.MORE, { ...off, src: p }), (a) => {
        loads.push(a)
        t.wait(150, () => t.time(() => {
          if (way === 'hidden') b.setProperty(ui.prop.VISIBLE, true)
          else if (cover) cover.setProperty(ui.prop.VISIBLE, false)
          else b.setProperty(ui.prop.MORE, way === 'see-through' ? { ...box, alpha: 255 } : box)
        }, (c) => { shows.push(c); if (cover) t.away(cover); t.away(old); old = b; i++; next() }))
      })
    }
    next()
  })
})

// 4: small windows with moving strips over a still picture.
const SPOTS = [[16, 8], [156, 130], [296, 20]] // on the still
for (const [title, count, way] of [['1 window', 1, 'A'], ['3 windows', 3, 'A'], ['3 windows, B', 3, 'B']]) row(1, title, (t) => {
  const still = [name(), PACK.still[0]], files = SPOTS.slice(0, count).map((_, i) => [name(), PACK[way === 'A' ? 'win' : 'big'][i]]), cw = 120, ch = 96
  t.copy([still, ...files], () => {
    t.img({ ...strip(1), src: src(still[0]) })
    const ims = files.map((f, i) => {
      const x = SPOTS[i][0], y = PY + SPOTS[i][1]
      if (way === 'B') { const o = { x, y, w: cw, h: ch, pos_x: 0, pos_y: 0 }; return { w: t.make(ui.widget.IMG, { ...o, src: src(f[0]) }), o, set: (k) => ({ ...o, pos_x: -k * cw }) } }
      const v = t.make(ui.widget.VIEW_CONTAINER, { x, y, w: cw, h: ch, z_index: 1, scroll_enable: 0 }), o = { x: 0, y: 0, w: cw * 8, h: ch, auto_scale: true }
      return { w: v.createWidget(ui.widget.IMG, { ...o, src: src(f[0]) }), o, set: (k) => ({ ...o, x: -k * cw }) }
    })
    let k = 0, start = 0, r = ''
    const COUNT = 100
    const step = () => {
      const a = Date.now()
      if (k === 5) start = a
      if (k === COUNT + 5) {
        r = r0((a - start) / COUNT) + ' ms'
        t.ask('Do the numbers 1 to 8 run inside ' + (count === 1 ? 'one box' : 'three boxes') + ', nothing outside?', ['Yes', 'No'], (x) => t.done(r + ' ' + x))
      }
      for (const m of ims) m.w.setProperty(ui.prop.MORE, m.set((k >> (r ? 2 : 0)) % 8)) // slower while the question is there
      k++
      t.wait(r ? 40 : 1, step)
    }
    step()
  })
})

// 5: drawing without pictures. ms from picture to picture; "dot" is what an empty one costs.
const COLORS = [0xe05050, 0x50c060, 0x5070e0, 0xe0c040, 0x40c0d0, 0xf0f0f0, 0x7050c0]
const TILES = [0, 1, 2, 3].map((k) => Array.from({ length: 27 }, (_, i) => String.fromCharCode(0xe000 + ((i * 7 + k * 31) & 255))).join(''))
const R = { x: 0, y: 0, w: 4, h: 4, color: 0 }, F = { x: 0, y: 0, text: '', text_size: 16, color: 0, font: FONT }
const tiles = (c, f, rows) => { for (let i = 0; i < rows; i++) { F.y = (i % 15) * 16; F.text = TILES[(i + f) & 3]; F.color = COLORS[(i + f) % 7]; c.drawText(F) } }
const DRAW = [
  ['draw: dot', (c, f) => { R.x = 0; R.y = 0; R.w = R.h = 4; R.color = COLORS[f % 7]; c.drawRect(R) }],
  ['draw: 80 boxes', (c, f) => { for (let i = 0; i < 80; i++) { R.x = (i * 53 + f * 8) % 380; R.y = (i * 31) % 200; R.w = 8 + (i % 5) * 10; R.h = 8 + (i % 4) * 8; R.color = COLORS[(i + f) % 7]; c.drawRect(R) } }],
  ['draw: still', (c, f) => c.drawImage({ x: 0, y: 0, w: W, h: PH, image: 'still.png' })],
  ['draw: 15 rows', (c, f) => tiles(c, f, 15), 1],
  ['draw: 60 rows', (c, f) => tiles(c, f, 60), 1],
]
for (const [title, draw, look] of DRAW) row(2, title, (t) => {
  const c = t.make(ui.widget.CANVAS, { x: 0, y: PY, w: W, h: PH })
  let f = 0, start = 0
  const step = () => {
    const a = Date.now()
    if (f === 5) start = a
    if (f === 45) {
      const r = r0((a - start) / 40) + ' ms'
      return look ? t.ask('What do you see above?', ['Patterns', 'Boxes', 'Nothing'], (x) => t.done(r + ' ' + x)) : t.done(r)
    }
    draw(c, f++)
    t.wait(1, step)
  }
  step()
})
const NONE = { pading: 0, space: 0, start: 0, end: 0, color: 0, width: 0, count: 0 }, NOTEXT = { x: 0, y: 0, w: 1, h: 1, space: 0, color: 0, data_array: [], count: 0 }
for (const L of [4, 16]) row(2, 'bars: ' + L + ' layers', (t) => {
  if (ui.prop.UPDATE_DATA === undefined) throw new Error('no UPDATE_DATA')
  const N = 216, hs = [], top = Math.floor(240 / L)
  const data = (l, f) => Array.from({ length: N }, (_, i) => 240 - l * top + ((i + f) % 8)), cols = (l, f) => Array.from({ length: N }, (_, i) => (((i * 7 + f * 5) & 255) << 16) | ((l * 15) << 8) | ((255 - i) & 255))
  for (let l = 0; l < L; l++) hs.push(t.make(ui.widget.HISTOGRAM, { x: 0, y: PY, w: W, h: PH, item_width: 2, item_space: 0, item_radius: 0, item_start_y: 0, item_max_height: PH, item_color: cols(l, 0), item_bg_color: 0, data_array: data(l, 0), data_count: N, data_min_value: 0, data_max_value: 248, xline: NONE, yline: NONE, xText: NOTEXT, yText: NOTEXT }))
  let f = 0, start = 0
  const step = () => {
    const a = Date.now()
    if (f === 3) start = a
    if (f === 33) { const r = r0((a - start) / 30) + ' ms'; return t.ask('What do you see above?', ['Colours', 'One colour', 'Nothing'], (x) => t.done(r + ' ' + x)) }
    hs.forEach((h, l) => h.setProperty(ui.prop.UPDATE_DATA, { data_array: data(l, f), data_count: N, item_color: cols(l, f) }))
    f++
    t.wait(1, step)
  }
  step()
})

// 6: other kinds of files, last because one of them may close the app.
for (const [title, key, ext, box] of [['2 rows of 4', 'grid', 'png', { x: 0, y: PY, w: W, h: Math.round(PH / 2), auto_scale: true }], ['plain', 'raw', 'png'], ['packed', 'rle', 'png'], ['JPEG', 'jpg', 'jpg']]) row(2, 'file: ' + title, (t) => {
  const p = name(ext), o = box || strip(1)
  t.copy([[p, PACK[key][0]]], () => {
    let size = ''
    try { const i = ui.getImageInfo(src(p)); size = i ? i.width + 'x' + i.height + ' ' : '' } catch (e) {}
    const im = t.img(o)
    t.time(() => im.setProperty(ui.prop.MORE, { ...o, src: src(p) }), (ms) => t.ask(box ? 'Do you see 8 numbered pictures?' : 'Do you see picture 1, with red, green, blue in the corner?', ['Yes', 'Bad colour', 'No'], (a) => t.done(size + r0(ms) + ' ms ' + a)))
  })
})

Page({
  build() {
    this.timers = new Set(); this.widgets = []; this.tests = []; this.asked = []; this.files = []; this.at = 0
    this.safe(() => {
      try { ui.setStatusBarVisible(false) } catch (e) {}
      try { setPageBrightTime({ brightTime: 20 * 60 * 1000 }) } catch (e) {}
      this.notes = load()
      for (const k in this.notes) if (this.notes[k].on) this.notes[k] = { e: this.notes[k].on }
      this.table()
    })
  },
  safe(f) {
    try { f() } catch (e) {
      ui.createWidget(ui.widget.TEXT, { x: 50, y: 100, w: W - 100, h: H - 200, color: 0xffffff, text_size: 24, text_style: ui.text_style.WRAP, text: 'Error: ' + say(e) + '\n' + ((e && e.stack) || '') })
    }
  },
  later(ms, f) { const id = setTimeout(() => { this.timers.delete(id); this.safe(f) }, ms); this.timers.add(id) },
  add(type, o) { const w = ui.createWidget(type, o); this.widgets.push(w); return w },
  text(x, y, w, h, text, size, color, align, wrap) { return this.add(ui.widget.TEXT, { x, y, w, h, text, text_size: size, color: color === undefined ? 0xffffff : color, align_h: align || ui.align.CENTER_H, align_v: ui.align.CENTER_V, text_style: wrap ? ui.text_style.WRAP : ui.text_style.ELLIPSIS }) },
  button(x, w, text, color, f, y) { return this.add(ui.widget.BUTTON, { x, y: y || 456, w, h: 44, radius: 22, normal_color: color, press_color: 0x555560, color: 0xffffff, text_size: 21, text, click_func: () => this.safe(f) }) },
  empty(a) { while (a.length) ui.deleteWidget(a.pop()) },
  clear() { this.empty(this.tests); this.empty(this.widgets); this.add(ui.widget.FILL_RECT, { x: 0, y: 0, w: W, h: H, color: 0 }) },

  table() {
    this.clear()
    const left = ROWS.filter((r, i) => !this.notes[i]).length, rows = ROWS.map((r, i) => ({ ...r, n: this.notes[i] })).filter((r) => r.page === this.at)
    this.text(90, 14, W - 180, 28, 'strips ' + BUILD + ', page ' + (this.at + 1) + ' of 3', 18, 0xa0a0aa)
    // two lines a row where there is room for it: name above, numbers below
    const h = Math.floor(400 / rows.length), two = h >= 44
    rows.forEach((r, i) => {
      const y = 48 + i * h, t = r.n ? r.n.e || r.n.t : ''
      if (i % 2 === 0) this.add(ui.widget.FILL_RECT, { x: 14, y, w: W - 28, h, radius: 8, color: 0x1c1c22 })
      this.text(24, y, two ? W - 48 : 146, two ? 22 : h, r.title, 17, 0xa0a0aa, LEFT)
      this.text(two ? 24 : 170, two ? y + 21 : y, two ? W - 48 : W - 194, two ? 24 : h, t, two ? (t.length > 36 ? 15 : 18) : 16, r.n && r.n.e ? 0xff8080 : 0xffffff, two ? LEFT : RIGHT)
    })
    this.button(W / 2 - 130, 90, 'Page', 0x33333c, () => { this.at = (this.at + 1) % 3; this.table() })
    this.button(W / 2 - 30, 160, left === ROWS.length ? 'Start' : left ? 'Go on' : 'Again', 0x15803d, () => { if (!left) this.notes = {}; this.begin() })
  },

  begin() {
    this.clear()
    this.head = this.text(90, 18, W - 180, 34, 'Tidying up', 22)
    this.info = this.text(40, PY + PH + 12, W - 80, 30, 'About 4 minutes', 20, 0xa0a0aa)
    this.later(100, () => { this.files = []; for (let d = 0; d < 64; d++) for (const f of list('f' + d)) this.files.push('f' + d + '/' + f); this.tidy(() => this.next()) })
  },
  /** Deletes the files of the last row, a few a turn. */
  tidy(then) { for (let i = 0; i < 5 && this.files.length; i++) drop(this.files.pop()); if (this.files.length) this.later(1, () => this.tidy(then)); else then() },

  next() {
    const i = ROWS.findIndex((r, k) => !this.notes[k])
    if (i < 0) { this.at = 0; return this.table() }
    const r = ROWS[i]
    let over = false
    const progress = (t) => { this.notes[i] = { on: t }; save(this.notes) }
    progress('closed the app')
    this.head.setProperty(ui.prop.MORE, { text: r.title })
    this.info.setProperty(ui.prop.MORE, { text: i + 1 + ' of ' + ROWS.length })
    const end = (note) => {
      if (over) return
      over = true
      this.notes[i] = note
      save(this.notes)
      console.log('probe: ' + r.title + ': ' + JSON.stringify(note))
      this.empty(this.asked)
      this.empty(this.tests)
      this.later(300, () => this.tidy(() => this.next()))
    }
    const guard = (f) => { if (over) return; try { f() } catch (e) { end({ e: say(e) }) } }
    const t = {
      done: (text) => end({ t: text }),
      progress,
      wait: (ms, f) => this.later(ms, () => guard(f)),
      make: (type, o) => { const w = ui.createWidget(type, o); if (!w) throw new Error('not made'); this.tests.push(w); return w },
      img: (o) => t.make(ui.widget.IMG, { src: 'px.png', ...o }),
      away: (w) => { const k = this.tests.indexOf(w); if (k >= 0) this.tests.splice(k, 1); ui.deleteWidget(w) },
      /** ms from f() to the second free turn after it: the screen is drawn between our turns. */
      time: (f, cb) => t.wait(50, () => { const a = Date.now(); f(); t.wait(1, () => t.wait(1, () => cb(Date.now() - a))) }),
      series: (n, f, cb) => { const v = []; const go = () => (v.length >= n ? cb(v) : t.time(() => f(v.length), (ms) => { v.push(ms); go() })); go() },
      copy: (files, cb) => {
        let k = 0
        const step = () => {
          if (k >= files.length) { this.info.setProperty(ui.prop.MORE, { text: i + 1 + ' of ' + ROWS.length }); return t.wait(200, cb) }
          const [p, where] = files[k++]
          try { mkdirSync({ path: p.split('/')[0] }) } catch (e) {}
          this.files.push(p)
          write(p, piece(where))
          if (k % 20 === 0) this.info.setProperty(ui.prop.MORE, { text: 'copying ' + k + ' of ' + files.length })
          t.wait(1, step)
        }
        step()
      },
      ask: (q, answers, cb) => {
        const keep = this.widgets
        this.widgets = this.asked
        this.add(ui.widget.FILL_RECT, { x: 0, y: PY + PH + 1, w: W, h: H - PY - PH - 1, color: 0 })
        this.text(36, 316, W - 72, 84, q, 23, undefined, undefined, true)
        const w = answers.length > 2 ? 128 : 140, gap = 8, x0 = (W - answers.length * w - (answers.length - 1) * gap) / 2
        answers.forEach((a, k) => this.button(x0 + k * (w + gap), w, a, 0x15803d, () => guard(() => cb(a.toUpperCase())), 412))
        this.widgets = keep
      },
    }
    t.wait(100, () => r.go(t))
  },
  onDestroy() {
    for (const id of this.timers) clearTimeout(id)
    if (asset >= 0) try { closeSync({ fd: asset }) } catch (e) {}
    try { resetPageBrightTime() } catch (e) {}
  },
})
