// How much can every CANVAS function draw in the time of one picture (41.7 ms, 24 fps)? The number of calls a picture is doubled
// until the pictures take longer than that; the result is where the limit is crossed. Drawn pictures are counted, not just calls.
// A page must not export anything: the watch stops at it with a black screen.
import * as ui from '@zos/ui'
import { getDeviceInfo } from '@zos/device'
import { resetPageBrightTime, setPageBrightTime } from '@zos/display'
import { O_CREAT, O_RDONLY, O_RDWR, O_TRUNC, closeSync, openSync, readSync, statSync, writeSync } from '@zos/fs'

const { width: W, height: H } = getDeviceInfo()
const NOTES = 'notes_canvas1.txt', LIMIT = 41.7, TOP = 4096
const PW = W, PH = 240, PY = 137, FONT = 'fonts/tiles.ttf'
const COLORS = [0xe05050, 0x50c060, 0x5070e0, 0xe0c040, 0x40c0d0, 0xf0f0f0, 0x7050c0]

function save(notes) {
  const t = JSON.stringify(notes), b = new Uint8Array(t.length)
  for (let i = 0; i < t.length; i++) b[i] = t.charCodeAt(i) & 127
  const fd = openSync({ path: NOTES, flag: O_RDWR | O_CREAT | O_TRUNC })
  try { writeSync({ fd, buffer: b.buffer, options: { offset: 0, length: b.length } }) } finally { closeSync({ fd }) }
}
function load() {
  let fd = -1
  try {
    const n = statSync({ path: NOTES }).size, b = new Uint8Array(n)
    fd = openSync({ path: NOTES, flag: O_RDONLY })
    readSync({ fd, buffer: b.buffer, options: { offset: 0, length: n, position: 0 } })
    let t = ''
    for (let i = 0; i < n; i++) t += String.fromCharCode(b[i])
    return JSON.parse(t)
  } catch (e) { return {} } finally { if (fd >= 0) try { closeSync({ fd }) } catch (e) {} }
}
const say = (e) => String((e && e.message) || e).slice(0, 60)

// ---- 64 sets of parameters a row, made beforehand: only the drawing is timed
let seed = 7
const rnd = (n) => { seed = (seed * 1103515 + 12345) & 0x7fffff; return n > 0 ? (seed >> 4) % n : 0 }
const box = (w, h) => (i) => ({ x: rnd(PW - w), y: rnd(PH - h), w, h, color: COLORS[i % 7] })
const corners = (w, h) => (i) => { const x1 = rnd(PW - w), y1 = rnd(PH - h); return { x1, y1, x2: x1 + w, y2: y1 + h, color: COLORS[i % 7] } }
const round = (rx, ry, more) => (i) => ({ center_x: rx + rnd(PW - 2 * rx), center_y: ry + rnd(PH - 2 * ry), radius: rx, radius_x: rx, radius_y: ry, color: COLORS[i % 7], ...more })
const poly = (n, r) => (i) => { const x = r + rnd(PW - 2 * r), y = r + rnd(PH - 2 * r), a = []; for (let k = 0; k <= n; k++) { const t = ((k % n) / n) * 2 * Math.PI + (n === 4 ? Math.PI / 4 : 0); a.push({ x: Math.round(x + r * Math.cos(t)), y: Math.round(y + r * Math.sin(t)) }) } return { data_array: a, color: COLORS[i % 7] } }
const line = (dx, dy) => (i) => { const x1 = rnd(PW - dx), y1 = rnd(PH - dy); return { x1, y1, x2: x1 + dx, y2: y1 + dy, color: COLORS[i % 7] } }
const words = (len, size, own) => (i) => { let t = ''; for (let k = 0; k < len; k++) t += own ? String.fromCharCode(0xe000 + ((i * 31 + k * 7) & 255)) : String.fromCharCode(65 + ((i + k) % 26)); const p = { x: rnd(PW - len * size), y: rnd(PH - size), text: t, text_size: size, color: COLORS[i % 7] }; if (own) p.font = FONT; return p }
const image = (src, w, h, more) => () => ({ x: rnd(PW - w), y: rnd(PH - h), w, h, image: src, ...more })

// ---- page, name, function, parameters, pixels a call covers (0: not a fill), line width
const ROWS = []
const row = (page, name, m, make, area, wide) => ROWS.push({ page, name, m, make, area: area || 0, wide: wide || 1 })
row(0, 'Pixel', 'drawPixel', box(1, 1), 1)
row(0, 'Line 20', 'drawLine', line(20, 0), 20)
row(0, 'Line 20, thick 8', 'drawLine', line(20, 0), 160, 8)
row(0, 'Line 200', 'drawLine', line(200, 0), 200)
row(0, 'Line 200, thick 8', 'drawLine', line(200, 0), 1600, 8)
row(0, 'Line 200, slanted', 'drawLine', line(170, 100), 200)
row(0, 'setPaint only', 'setPaint', (i) => ({ color: COLORS[i % 7], line_width: 1 + (i % 8) }))
row(0, 'Rect 4x4', 'drawRect', corners(4, 4), 16)
row(0, 'Rect 8x8', 'drawRect', corners(8, 8), 64)
row(0, 'Rect 16x16', 'drawRect', corners(16, 16), 256)
row(0, 'Rect 40x40', 'drawRect', corners(40, 40), 1600)
row(0, 'Rect full', 'drawRect', corners(PW, PH), PW * PH)
row(1, 'Rect outline 40', 'strokeRect', corners(40, 40), 0, 2)
row(1, 'Fill 40x40', 'drawFill', corners(40, 40), 1600)
row(1, 'Clear 8x8', 'clear', box(8, 8), 64)
row(1, 'Clear full', 'clear', box(PW, PH), PW * PH)
row(1, 'Circle r4', 'drawCircle', round(4, 4), 50)
row(1, 'Circle r20', 'drawCircle', round(20, 20), 1257)
row(1, 'Circle r100', 'drawCircle', round(100, 100), 31416)
row(1, 'Circle outline', 'strokeCircle', round(20, 20), 0, 2)
row(1, 'Ellipse 20x12', 'drawEllipse', round(20, 12), 754)
row(1, 'Ellipse outline', 'strokeEllipse', round(20, 12), 0, 2)
row(1, 'Arc filled', 'drawArc', round(20, 20, { start_angle: -90, end_angle: 60 }), 524)
row(1, 'Arc outline', 'strokeArc', round(20, 20, { start_angle: -90, end_angle: 60 }), 0, 2)
row(2, 'Triangle small', 'drawPoly', poly(3, 12), 187)
row(2, 'Triangle large', 'drawPoly', poly(3, 80), 8314)
row(2, 'Square 16', 'drawPoly', poly(4, 11), 256)
row(2, 'Shape, 12 corners', 'drawPoly', poly(12, 20), 1200)
row(2, 'Shape outline', 'strokePoly', poly(6, 20), 0, 2)
row(2, 'Text, 1 letter', 'drawText', words(1, 16), 0)
row(2, 'Text, 24 letters', 'drawText', words(24, 16), 0)
row(2, 'Text, 5 large', 'drawText', words(5, 60), 0)
row(2, 'Pattern, 1', 'drawText', words(1, 16, 1), 256)
row(2, 'Pattern, 27', 'drawText', words(27, 16, 1), 6912)
row(3, 'Image 8x8', 'drawImage', image('tile.png', 8, 8), 64)
row(3, 'Image 32x32', 'drawImage', image('tile.png', 32, 32), 1024)
row(3, 'Image 32 to 64', 'drawImage', image('tile.png', 64, 64), 4096)
row(3, 'Image 32, alpha', 'drawImage', image('tile.png', 32, 32, { alpha: 128 }), 1024)
row(3, 'Image 288x160', 'drawImage', image('still0.png', 288, 160), 46080)
row(3, 'Image, enlarged', 'drawImage', image('still0.png', PW, PH), PW * PH)
row(3, 'Wide, part seen', 'drawImage', (i) => ({ x: -288 * (i & 3), y: 0, w: 1152, h: 160, image: 'sheet.png' }), 46080)
// the last ones may close the app. own: they need a look
const yellow = () => { // a yellow picture in the watch's own format
  const w = 96, h = 64, b = new Uint8Array(1088 + w * h)
  b[0] = 46; b[1] = 1; b[2] = 1; b[6] = 1; b[7] = 32; b[12] = w; b[14] = h; b[16] = 8; b[17] = 32
  for (let i = 0; i < 4; i++) b[18 + i] = 'SOMH'.charCodeAt(i)
  b[22] = w; b[26] = 1; b[65] = 220; b[66] = 255; b[67] = 255
  return b
}
const at = { x: 40, y: 40, w: 192, h: 128 }, BOX = { x1: 40, y1: 40, x2: 232, y2: 168, color: 0xffdc00 } // rectangles take corners, images a size
const own = (name, draw) => ROWS.push({ page: 3, name, own: draw })
own('snapshot', (c) => { c.drawRect(BOX); return 'gives ' + String(c.snapshot('zt_snap.png')) })
own('transform', (c) => { c.transform({ x: 100, y: 0 }); c.drawRect(BOX) })
own('memory: buffer', (c) => c.drawImage({ ...at, image: yellow().buffer }))
own('memory: bytes', (c) => c.drawImage({ ...at, image: yellow() }))

// as a video would use it: place and colour are read from a stream and put into one object, call by call
const STREAM = new Uint16Array(3 * 1024)
for (let i = 0; i < 3072; i += 3) { STREAM[i] = rnd(PW - 16); STREAM[i + 1] = rnd(PH - 16); STREAM[i + 2] = rnd(65536) }
const live = (size) => (c, n, k) => {
  const S = STREAM, p = { x1: 0, y1: 0, x2: 0, y2: 0, color: 0 }
  let q = ((k * 97) & 1023) * 3
  for (let i = 0; i < n; i++) {
    const v = S[q + 2]
    p.x2 = (p.x1 = S[q]) + size; p.y2 = (p.y1 = S[q + 1]) + size
    p.color = ((v & 0xf800) << 8) | ((v & 0x7e0) << 5) | ((v & 31) << 3)
    c.drawRect(p)
    if ((q += 3) === 3072) q = 0
  }
}
for (const z of [8, 16]) ROWS.push({ page: 2, name: 'Rect ' + z + ', as video', m: 'drawRect', make: () => 0, area: z * z, wide: 1, live: live(z) })
// version 1 of this test gave rectangles a size: nothing was drawn, so these rows run again
const REDO = (r) => r.m === 'drawRect' || r.m === 'strokeRect' || r.name === 'snapshot' || r.name === 'transform'

// ---- one of each, for the eye
const SHOW = [
  ['pixels', (c, x, y) => { for (let i = 0; i < 60; i++) c.drawPixel({ x: x + (i * 7) % 60, y: y + (i * 5) % 28, color: 0xffffff }) }],
  ['line', (c, x, y) => { c.setPaint({ color: 0xffffff, line_width: 6 }); c.drawLine({ x1: x, y1: y, x2: x + 60, y2: y + 26, color: 0x50c060 }) }],
  ['rect', (c, x, y) => c.drawRect({ x1: x, y1: y, x2: x + 60, y2: y + 28, color: 0xe05050 })],
  ['rect outline', (c, x, y) => { c.setPaint({ color: 0xffffff, line_width: 3 }); c.strokeRect({ x1: x, y1: y, x2: x + 60, y2: y + 28, color: 0xe05050 }) }],
  ['fill', (c, x, y) => c.drawFill({ x1: x, y1: y, x2: x + 60, y2: y + 28, color: 0x5070e0 })],
  ['clear: a hole', (c, x, y) => { c.drawRect({ x1: x, y1: y, x2: x + 60, y2: y + 28, color: 0xe0c040 }); c.clear({ x: x + 20, y: y + 8, w: 20, h: 12 }) }],
  ['circle', (c, x, y) => c.drawCircle({ center_x: x + 30, center_y: y + 14, radius: 14, color: 0x40c0d0 })],
  ['circle outline', (c, x, y) => { c.setPaint({ color: 0xffffff, line_width: 3 }); c.strokeCircle({ center_x: x + 30, center_y: y + 14, radius: 12, color: 0x40c0d0 }) }],
  ['ellipse', (c, x, y) => c.drawEllipse({ center_x: x + 30, center_y: y + 14, radius_x: 30, radius_y: 13, color: 0x7050c0 })],
  ['ellipse outline', (c, x, y) => { c.setPaint({ color: 0xffffff, line_width: 3 }); c.strokeEllipse({ center_x: x + 30, center_y: y + 14, radius_x: 28, radius_y: 12, color: 0x7050c0 }) }],
  ['arc', (c, x, y) => c.drawArc({ center_x: x + 30, center_y: y + 14, radius_x: 14, radius_y: 14, start_angle: -90, end_angle: 60, color: 0xe05050 })],
  ['arc outline', (c, x, y) => { c.setPaint({ color: 0xffffff, line_width: 3 }); c.strokeArc({ center_x: x + 30, center_y: y + 14, radius_x: 12, radius_y: 12, start_angle: -90, end_angle: 60, color: 0xe05050 }) }],
  ['triangle', (c, x, y) => c.drawPoly({ data_array: [{ x, y: y + 28 }, { x: x + 30, y }, { x: x + 60, y: y + 28 }, { x, y: y + 28 }], color: 0x50c060 })],
  ['shape outline', (c, x, y) => { c.setPaint({ color: 0xffffff, line_width: 3 }); c.strokePoly({ data_array: [{ x, y: y + 26 }, { x: x + 30, y }, { x: x + 60, y: y + 26 }, { x, y: y + 26 }], color: 0x50c060 }) }],
  ['text', (c, x, y) => c.drawText({ x, y, text: 'Abc 12', text_size: 20, color: 0xffffff })],
  ['pattern', (c, x, y) => c.drawText({ x, y, text: '\ue014\ue015\ue016\ue017', text_size: 16, color: 0xe0c040, font: FONT })],
  ['image', (c, x, y) => c.drawImage({ x, y, w: 54, h: 30, image: 'still0.png' })],
  ['image, alpha', (c, x, y) => c.drawImage({ x, y, w: 54, h: 30, image: 'still0.png', alpha: 90 })],
]
const KNOWN = 'setPaint drawPixel drawLine strokeRect drawRect strokeCircle drawCircle strokeEllipse drawEllipse strokeArc drawArc strokePoly drawPoly drawText drawImage clear drawFill snapshot transform'.split(' ')

Page({
  build() {
    this.widgets = []; this.tests = []; this.timers = new Set(); this.at = 0
    this.safe(() => {
      try { ui.setStatusBarVisible(false) } catch (e) {}
      try { setPageBrightTime({ brightTime: 20 * 60 * 1000 }) } catch (e) {}
      this.notes = load()
      for (const k in this.notes) if (this.notes[k].on) this.notes[k] = { e: 'closed the app' }
      if (this.notes.v !== 2) { ROWS.forEach((r, i) => { if (REDO(r)) delete this.notes[i] }); this.notes.v = 2 }
      this.show()
    })
  },
  safe(f) {
    try { f() } catch (e) {
      ui.createWidget(ui.widget.TEXT, { x: 50, y: 100, w: W - 100, h: H - 200, color: 0xffffff, text_size: 24, text_style: ui.text_style.WRAP, text: 'Error: ' + say(e) + '\n' + ((e && e.stack) || '') })
    }
  },
  later(ms, f) { const id = setTimeout(() => { this.timers.delete(id); this.safe(f) }, ms); this.timers.add(id) },
  add(type, o) { const w = ui.createWidget(type, o); this.widgets.push(w); return w },
  text(x, y, w, h, text, size, color, align) { return this.add(ui.widget.TEXT, { x, y, w, h, text, text_size: size, color: color === undefined ? 0xffffff : color, align_h: align || ui.align.CENTER_H, align_v: ui.align.CENTER_V, text_style: h > 40 ? ui.text_style.WRAP : ui.text_style.ELLIPSIS }) },
  button(x, y, w, text, color, f) { return this.add(ui.widget.BUTTON, { x, y, w, h: 44, radius: 22, normal_color: color, press_color: 0x555560, color: 0xffffff, text_size: 21, text, click_func: () => this.safe(f) }) },
  empty(a) { while (a.length) ui.deleteWidget(a.pop()) },
  clear() { this.empty(this.tests); this.empty(this.widgets); this.add(ui.widget.FILL_RECT, { x: 0, y: 0, w: W, h: H, color: 0 }) },

  show() {
    this.clear()
    const left = ROWS.filter((r, i) => !this.notes[i]).length, L = ui.align.LEFT, R = ui.align.RIGHT
    this.text(100, 10, W - 200, 24, 'canvas 2, page ' + (this.at + 1) + ' of 6', 17, 0xa0a0aa)
    if (this.at < 4) {
      this.text(180, 34, 74, 22, 'ms each', 14, 0xa0a0aa, R); this.text(256, 34, 74, 22, 'in 42 ms', 14, 0xa0a0aa, R); this.text(332, 34, 74, 22, 'covers', 14, 0xa0a0aa, R)
      const rows = ROWS.map((r, i) => ({ r, n: this.notes[i] })).filter((x) => x.r.page === this.at), h = 32
      rows.forEach(({ r, n }, i) => {
        const y = 58 + i * h
        if (i % 2 === 0) this.add(ui.widget.FILL_RECT, { x: 14, y, w: W - 28, h, radius: 8, color: 0x1c1c22 })
        this.text(22, y, 164, h, r.name, 16, 0xd0d0d8, L)
        if (!n) return
        if (n.e || n.t) return this.text(190, y, 216, h, n.e || n.t, 15, n.e ? 0xff8080 : 0xffffff, R)
        this.text(180, y, 74, h, n.c < 0.095 ? n.c.toFixed(3) : n.c.toFixed(2), 16, 0xffffff, R)
        this.text(256, y, 74, h, n.f >= TOP ? TOP + '+' : String(n.f), 16, 0x6ee7a0, R)
        const p = (n.f * r.area) / (PW * PH)
        if (r.area) this.text(332, y, 74, h, p >= 0.995 ? p.toFixed(1) + 'x' : Math.round(p * 100) + '%', 16, p >= 0.995 ? 0x6ee7a0 : 0xffd060, R)
      })
    } else if (this.at === 4) {
      const c = this.add(ui.widget.CANVAS, { x: 0, y: 40, w: W, h: 408 })
      SHOW.forEach(([name, draw], i) => {
        const x = i % 2 ? 222 : 30, y = 6 + (i >> 1) * 45
        let t = name
        try { draw(c, x, y) } catch (e) { t = name + ': ' + say(e) }
        this.text(x + 68, y + 40, 116, 30, t, 15, 0xd0d0d8, L)
      })
    } else {
      const c = this.add(ui.widget.CANVAS, { x: 0, y: 0, w: 4, h: 4 }), all = []
      try { for (const k in c) if (all.indexOf(k) < 0) all.push(k) } catch (e) {}
      try { for (let o = c, d = 0; o && o !== Object.prototype && d < 6; o = Object.getPrototypeOf(o), d++) for (const k of Object.getOwnPropertyNames(o)) if (all.indexOf(k) < 0) all.push(k) } catch (e) {}
      const missing = KNOWN.filter((k) => typeof c[k] !== 'function'), more = all.filter((k) => KNOWN.indexOf(k) < 0)
      this.text(30, 40, W - 60, 60, 'Known functions missing: ' + (missing.join(' ') || 'none'), 16, 0x6ee7a0)
      this.text(30, 104, W - 60, 340, 'Everything else on the canvas (' + more.length + '): ' + more.join('  '), 15)
    }
    this.button(W / 2 - 130, 458, 90, 'Page', 0x33333c, () => { this.at = (this.at + 1) % 6; this.show() })
    this.button(W / 2 - 30, 458, 160, left === ROWS.length ? 'Start' : left ? 'Go on' : 'Again', 0x15803d, () => { if (!left) this.notes = { v: 2 }; this.begin() })
  },

  begin() {
    this.clear()
    this.head = this.text(80, 40, W - 160, 36, ' ', 24)
    this.info = this.text(60, 86, W - 120, 30, ' ', 19, 0xa0a0aa)
    this.next()
  },
  next() {
    const i = ROWS.findIndex((r, k) => !this.notes[k])
    if (i < 0) { this.at = 0; return this.show() }
    const r = ROWS[i]
    this.notes[i] = { on: 1 }; save(this.notes)
    this.head.setProperty(ui.prop.MORE, { text: r.name })
    this.info.setProperty(ui.prop.MORE, { text: i + 1 + ' of ' + ROWS.length })
    const done = (note) => {
      this.notes[i] = note; save(this.notes)
      console.log('canvas: ' + r.name + ': ' + JSON.stringify(note))
      this.empty(this.tests)
      this.later(150, () => this.next())
    }
    // the note is on the watch and the last canvas is gone before the row starts
    this.later(60, () => {
      try {
        const c = ui.createWidget(ui.widget.CANVAS, { x: 0, y: PY, w: PW, h: PH })
        if (!c) throw new Error('no canvas')
        this.tests.push(c)
        if (r.own) this.look(r, c, done); else this.speed(r, c, done)
      } catch (e) { done({ e: say(e) }) }
    })
  },

  /** Doubles the calls a picture until 8 pictures take longer than 8 x 41.7 ms. */
  speed(r, c, done) {
    if (typeof c[r.m] !== 'function') return done({ e: 'not there' })
    seed = 7
    const list = []
    for (let i = 0; i < 64; i++) list.push(r.make(i))
    const m = r.m, dot = { x1: 0, y1: 0, x2: 2, y2: 2, color: 0 }, paint = { color: 0xffffff, line_width: r.wide }
    let n = 1, f = 0, k = 0, start = 0, lastN = 0, last = 0
    const step = () => {
      try {
        const now = Date.now()
        if (f === 2) start = now
        if (f === 10) {
          const t = (now - start) / 8
          if (t > LIMIT || n >= TOP) {
            // calls that fit: on the line between the last two measurements
            const fit = t <= LIMIT ? n : lastN ? lastN + ((LIMIT - last) * (n - lastN)) / (t - last) : LIMIT / t
            return done({ c: Math.round(((t - (lastN ? last : 0)) / (n - lastN)) * 1000) / 1000, f: Math.floor(fit) })
          }
          lastN = n; last = t; n *= 2; f = 0
          return this.later(1, step)
        }
        dot.color = f & 1 ? 0x111111 : 0x222222
        c.drawRect(dot) // something new in every picture, also when the function draws nothing
        c.setPaint(paint)
        if (r.live) r.live(c, n, k++); else for (let i = 0; i < n; i++) c[m](list[k++ & 63])
        f++
        this.later(1, step)
      } catch (e) { done({ e: say(e) }) }
    }
    step()
  },

  look(r, c, done) {
    const back = r.own(c) || ''
    this.later(400, () => {
      const mine = this.widgets
      this.widgets = this.tests
      this.text(30, 386, W - 60, 42, 'What do you see?', 22)
      const answer = (a) => () => done({ t: (back ? back + ', ' : '') + a })
      this.button(28, 436, 184, 'Yellow box', 0x15803d, answer('YELLOW'))
      this.button(220, 436, 184, 'Something else', 0x33333c, answer('else'))
      this.widgets = mine
    })
  },
  onDestroy() { for (const id of this.timers) clearTimeout(id); try { resetPageBrightTime() } catch (e) {} },
})
