// A minute of video that writes nothing: the canvas keeps its picture and every new one only paints rectangles over it.
// The clock is the sound: picture k belongs to k / fps. When the watch is late, the rectangles of the missed pictures are still
// drawn, all in one turn, because the next ones build on them; such pictures are counted as skipped.
// Two canvases: the ready picture the next scene starts from is drawn on the one beside the screen while this one still plays; at
// the cut they change places.
// A page must not export anything: the watch stops at it with a black screen.
import * as ui from '@zos/ui'
import { getDeviceInfo } from '@zos/device'
import * as display from '@zos/display'
import { O_CREAT, O_RDONLY, O_RDWR, O_TRUNC, closeSync, openAssetsSync, openSync, readSync, statSync, writeSync } from '@zos/fs'
import { playAudio, stopAudio } from '../lib/audio'

const { width: W, height: H } = getDeviceInfo()
const FPS = 24000 / 1001, MS = 1000 / FPS, PH = 240, PY = Math.round((H - PH) / 2), CHUNK = 32768
// A canvas made beside the screen and moved in stays black on the Bip Max: both are made on the screen, then moved with prop.X.
const hide = (c) => c.setProperty(ui.prop.X, W + 40), show = (c) => c.setProperty(ui.prop.X, 0)
const P = { x1: 0, y1: 0, x2: 0, y2: 0, color: 0 }

// widths and heights of the size codes, less 1 (the same tables as in tools/rects.c)
const RIGHT = [0, 1, 2, 3, 4, 5, 7, 9, 12, 16, 22, 31, 47, 79, 159, 431], DOWN = [0, 1, 2, 3, 4, 5, 7, 9, 12, 16, 22, 31, 47, 79, 143, 239]

/** n rectangles from word q on, two words each: rows down from the last one * 432 + x, then width code, height code (4 bits each) and
 *  colour of the scene (8 bits). Size 255 only moves down. The watch counts the last pixel of a rectangle in. */
function paint(c, D, q, n, colors) {
  const p = P
  let y = 0
  for (const e = q + n * 2; q < e; q += 2) {
    const a = D[q], b = D[q + 1], d = (a / 432) | 0
    y += d
    if (y >= 240) y -= 240
    if (b >= 0xff00) continue
    p.x2 = (p.x1 = a - d * 432) + RIGHT[b >> 12]; p.y2 = (p.y1 = y) + DOWN[(b >> 8) & 15]
    p.color = colors[b & 255]
    c.drawRect(p)
  }
}

function openFilm() {
  const fd = openAssetsSync({ path: 'film.bin', flag: O_RDONLY })
  if (!(fd >= 0)) throw new Error('film.bin missing')
  const read = (buffer, position, length) => readSync({ fd, buffer, options: { offset: 0, length, position } })
  const head = new ArrayBuffer(12)
  read(head, 0, 12)
  const n = new Uint32Array(head)[1], scenes = new Uint32Array(head)[2], table = new ArrayBuffer((n + 1) * 4), pal = new ArrayBuffer(scenes * 1024)
  read(table, 12, table.byteLength)
  read(pal, 12 + table.byteLength, pal.byteLength)
  const offs = new Uint32Array(table), base = 12 + table.byteLength + pal.byteLength, buf = new ArrayBuffer(CHUNK), words = new Uint16Array(buf)
  let from = 0, to = 0
  return {
    n, scenes, words, colors: Array.from({ length: scenes }, (_, k) => Array.from(new Uint32Array(pal, k * 1024, 256))), reads: 0, slowest: 0,
    /** Index in `words` of picture i; reads the next piece when it is not all there. */
    at(i) {
      if (offs[i] < from || offs[i + 1] > to) {
        const a = Date.now()
        from = offs[i]; to = Math.min(from + CHUNK / 2, offs[n])
        read(buf, base + from * 2, (to - from) * 2)
        this.reads++; this.slowest = Math.max(this.slowest, Date.now() - a)
      }
      return offs[i] - from
    },
    close() { try { closeSync({ fd }) } catch (e) {} },
  }
}
/** A file of the app into its data folder: the media player takes files from there only, and zeus would change
 * picture files, so those carry 4 letters in front (skip). */
function copy(from, path, skip = 0) {
  const fd = openAssetsSync({ path: from, flag: O_RDONLY }), out = openSync({ path, flag: O_RDWR | O_CREAT | O_TRUNC }), buffer = new ArrayBuffer(16384)
  if (!(fd >= 0) || !(out >= 0)) throw new Error('no ' + from)
  try {
    for (let position = skip; ;) {
      const length = readSync({ fd, buffer, options: { offset: 0, length: 16384, position } })
      if (!(length > 0)) break
      if (writeSync({ fd: out, buffer, options: { offset: 0, length } }) < length) throw new Error('storage full')
      position += length
      if (length < 16384) break
    }
  } finally { closeSync({ fd }); closeSync({ fd: out }) }
  return 'data://' + path
}
/** The pictures as PNG in the data folder: as a video sent from the phone would have them. Written once. */
const own = (k) => 'canvas7_' + k + '.png'
function unpack(scenes) {
  let done = true
  for (let k = 0; k < scenes && done; k++) try { done = statSync({ path: own(k) }).size > 0 } catch (e) { done = false }
  if (!done) for (let k = scenes - 1; k >= 0; k--) copy('scene' + k + '.bin', own(k), 4) // the first one last: when it is there, all are
}

Page({
  build() {
    this.widgets = []; this.timer = null; this.film = null; this.gone = false
    this.safe(() => {
      try { ui.setStatusBarVisible(false) } catch (e) {}
      try { display.setPageBrightTime({ brightTime: 10 * 60 * 1000 }) } catch (e) {}
      try { display.pauseDropWristScreenOff({ duration: 0 }) } catch (e) {}
      this.menu('Canvas video\n\nThe Goldbergs, 1 minute\nversion 7: sharper faces')
    })
  },
  safe(f) {
    try { f() } catch (e) {
      stopAudio()
      ui.createWidget(ui.widget.TEXT, { x: 50, y: 100, w: W - 100, h: H - 200, color: 0xffffff, text_size: 24, text_style: ui.text_style.WRAP, text: 'Error: ' + ((e && e.message) || e) + '\n' + ((e && e.stack) || '') })
    }
  },
  later(ms, f) { this.timer = setTimeout(() => this.safe(f), ms) },
  add(type, o) { const w = ui.createWidget(type, o); this.widgets.push(w); return w },
  clear() { while (this.widgets.length) ui.deleteWidget(this.widgets.pop()); this.add(ui.widget.FILL_RECT, { x: 0, y: 0, w: W, h: H, color: 0 }) },
  text(y, h, text, size, color) { return this.add(ui.widget.TEXT, { x: 40, y, w: W - 80, h, text, text_size: size, color, align_h: ui.align.CENTER_H, align_v: ui.align.CENTER_V, text_style: ui.text_style.WRAP }) },
  button(x, y, w, text, color, f) { return this.add(ui.widget.BUTTON, { x, y, w, h: 50, radius: 25, normal_color: color, press_color: 0x555560, color: 0xffffff, text_size: 22, text, click_func: () => this.safe(f) }) },
  menu(text) {
    this.clear()
    this.text(56, 296, text, 21, 0xffffff)
    this.button(W / 2 - 110, 360, 220, 'Play: own PNGs', 0x15803d, () => this.start(true))
    this.button(W / 2 - 110, 420, 220, 'Play: app pictures', 0x1d4ed8, () => this.start(false))
  },

  start(png) {
    this.png = png
    this.clear()
    const wait = this.add(ui.widget.TEXT, { x: 40, y: PY - 60, w: W - 80, h: 40, text: 'Starting', text_size: 22, color: 0xa0a0aa, align_h: ui.align.CENTER_H })
    const cs = [0, 1].map(() => this.add(ui.widget.CANVAS, { x: 0, y: PY, w: W, h: PH }))
    if (!cs[0] || !cs[1]) throw new Error('no second canvas')
    cs.forEach(hide)
    this.later(100, () => {
      if (this.film) this.film.close()
      const film = this.film = openFilm(), file = copy('sound.mp3', 'canvas_sound.mp3')
      let heard = null
      const go = (ok) => { if (heard !== null || this.gone) return; heard = ok; wait.setProperty(ui.prop.MORE, { text: ' ' }); this.play(cs, film, ok) }
      if (png) unpack(film.scenes)
      this.image(cs[1], 0)
      this.later(100, () => playAudio(file, go))
    })
  },

  image(c, k) { c.drawImage({ x: 0, y: 0, w: W, h: PH, image: this.png ? 'data://' + own(k) : 'scene' + k + '.png' }) },

  play(cs, film, heard) {
    let front = cs[0], back = cs[1]
    const n = film.n, start = Date.now()
    let k = -1, shown = 0, skipped = 0, calls = 0, most = 0, longest = 0, before = 0, behind = 0, cuts = 0, worst = 0, loads = 0, load = 0, loadTurn = 0, drawn = 0, turns = 0, turn = 0, wasCut = false, loaded = false
    const step = () => {
      const now = Date.now()
      if (turn) { turns += now - turn; if (wasCut) worst = Math.max(worst, now - turn); if (loaded) loadTurn = Math.max(loadTurn, now - turn); turn = 0 } // drawing calls and the screen, until we get the next turn
      const due = Math.floor((now - start) / MS)
      if (due <= k) return this.later(Math.max(1, Math.ceil(start + (k + 1) * MS - now)), step)
      if (k >= n - 1) {
        stopAudio()
        film.close(); this.film = null
        const r = [
          'shown ' + shown + ' of ' + n + ', skipped ' + skipped,
          (shown / ((now - start) / 1000)).toFixed(1) + ' pictures a second',
          'drawing ' + (calls / shown).toFixed(1) + ' ms, most ' + most,
          'with screen ' + (turns / shown).toFixed(1) + ' ms (limit 41.7)',
          'longest gap ' + longest + ' ms, most behind ' + behind,
          'rectangles ' + Math.round(drawn / n) + ', reading most ' + film.slowest + ' ms',
          loads + ' pictures: ' + load + ' ms, in all ' + loadTurn,
          (cuts - 1) + ' scene changes, slowest ' + worst + ' ms',
          (heard ? 'with sound, ' : 'NO SOUND, ') + (this.png ? 'own PNGs' : 'app pictures'),
        ].join('\n')
        console.log('canvas video: ' + r.replace(/\n/g, '; '))
        return this.menu(r)
      }
      const last = Math.min(due, n - 1)
      if (last - k > 1) { skipped += last - k - 1; behind = Math.max(behind, last - k - 1) }
      if (before) longest = Math.max(longest, now - before)
      before = turn = now
      let cut = false
      loaded = false
      while (k < last) {
        k++
        const q = film.at(k), D = film.words, a = D[q] & 32767, b = D[q + 1]
        if (D[q] >> 15) { // the new scene is ready beside the screen
          const f = front
          front = back; back = f; cut = true; cuts++
          show(front); hide(back)
        }
        if (a) paint(front, D, q + 2, a, film.colors[cuts - 1])
        if (b) { // the picture the next scene starts from
          const t = Date.now()
          this.image(back, b - 1)
          load = Math.max(load, Date.now() - t); loads++; loaded = true
        }
        drawn += a
      }
      wasCut = cut
      const ms = Date.now() - now
      calls += ms; most = Math.max(most, ms)
      shown++
      this.later(1, step)
    }
    step()
  },
  onDestroy() {
    this.gone = true
    if (this.timer) clearTimeout(this.timer)
    stopAudio()
    if (this.film) this.film.close()
    try { display.resetPageBrightTime() } catch (e) {}
    try { display.resetDropWristScreenOff() } catch (e) {}
  },
})
