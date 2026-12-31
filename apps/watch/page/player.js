// View 2: the video, full screen, on a canvas. Tap: controls, which lie the way the video does. Drag up or down: volume. Long press: numbers.
import { getDeviceInfo } from '@zos/device'
import { pauseDropWristScreenOff, resetDropWristScreenOff, resetPageBrightTime, setPageBrightTime } from '@zos/display'
import { GESTURE_DOWN, GESTURE_LEFT, GESTURE_RIGHT, GESTURE_UP, offGesture, onGesture } from '@zos/interaction'
import { setScrollLock } from '@zos/page'
import { back } from '@zos/router'
import { LocalStorage } from '@zos/storage'
import * as ui from '@zos/ui'
import { getVolume, playAudio, setVolume, stopAudio } from '../lib/audio'
import { clock, listClips } from '../lib/clips'
import { CELL, LINE, digit, label } from '../lib/label'
import { keepPlace, placeOf } from '../lib/places'
import { createPlayer } from '../lib/player'

const { width: W, height: H } = getDeviceInfo()
// how a picture of shape w : h goes on the screen: never stretched. Upright or turned a quarter, and in both
// either the whole picture or filling the screen with the edges cut off
const MODES = ['whole', 'fill', 'turn', 'turnfill']
const sideways = (mode) => mode === 'turn' || mode === 'turnfill'
/** Box of the picture on the screen, in its true shape; it may be larger than the screen. */
function place(mode, w, h) {
  if (sideways(mode)) [w, h] = [h, w]
  const k = mode === 'fill' || mode === 'turnfill' ? Math.max(W / w, H / h) : Math.min(W / w, H / h)
  const bw = Math.round(w * k), bh = Math.round(h * k)
  return { x: Math.round((W - bw) / 2), y: Math.round((H - bh) / 2), w: bw, h: bh }
}
let store = null
try { store = new LocalStorage() } catch (e) {}

const RED = 0xff5a5f, DARK = 0x141418, GREY = 0x4a4a52
const ROUND = W === H // the round watches are the ones with a square screen
/**
 * Where everything is, for a view vw wide and vh high the way the viewer holds it. Buttons keep their size on every watch,
 * the places follow the screen. Everything stays clear of the round corners (radius about a quarter of the width).
 */
const layout = (vw, vh) => (ROUND ? circle(vw) : tile(vw, vh))
function common(vw, panel, hudY) {
  const { x, y, w } = panel, c = vw / 2
  return {
    panel,
    times: { x: x + 28, y: y + 8, w: w - 56, h: LINE },
    seek: { x: x + 28, y: y + 58, w: w - 56, from: y, to: y + 76 },
    icon: { x: x + 26, y: y + 90, w: 36, h: 36 },
    volume: { x: x + 76, y: y + 108, w: w - 104, from: y + 76, to: y + 150 },
    hud: { x: c - 124, y: hudY, w: 248, h: 60, radius: 30 },
    hudIcon: { x: c - 106, y: hudY + 12, w: 36, h: 36 },
    hudBar: { x: c - 56, y: hudY + 30, w: 156 },
    // messages: a wide one in the panel's place, and a small one with a bar for loading
    note: { x: c - 155, y: y + 8, w: 310, h: 56, radius: 28 },
    load: { x: c - 100, y: y + 4, w: 200, h: 64, radius: 28 },
    wait: { x: c - 76, y: y + 52, w: 152 },
  }
}
function tile(vw, vh) {
  const mid = Math.round((104 + vh - 176) / 2), side = Math.min(136, vw / 2 - 74)
  return {
    vw, vh, ...common(vw, { x: 28, y: vh - 170, w: vw - 56, h: 140, radius: 36 }, 34),
    name: { x: 104, y: 40, w: vw - 208, h: 44, radius: 22 },
    title: { x: 118, y: 62 - LINE / 2, w: vw - 236, h: LINE },
    buttons: { // middle and size
      turn: [66, 62, 64], fit: [vw - 66, 62, 64],
      back: [vw / 2 - side, mid, 76], play: [vw / 2, mid, 104], fwd: [vw / 2 + side, mid, 76],
    },
  }
}
/** A round screen of size n: the title on top, then the two buttons for the view, the three for playing, and the panel. */
function circle(n) {
  const c = n / 2, at = (part) => Math.round(n * part), half = (y) => Math.sqrt(c * c - (c - y) * (c - y)) // half the width of the screen at a height
  const top = at(0.085), nw = 2 * Math.floor(half(top + 6)), py = at(0.585), pw = 2 * Math.floor(half(py + 122)), mid = at(0.455)
  return {
    vw: n, vh: n, ...common(n, { x: c - pw / 2, y: py, w: pw, h: 132, radius: 44 }, at(0.12)),
    name: { x: c - nw / 2, y: top, w: nw, h: 44, radius: 22 },
    title: { x: c - nw / 2 + 14, y: top + 22 - LINE / 2, w: nw - 28, h: LINE },
    buttons: {
      turn: [c - at(0.3), at(0.275), 64], fit: [c + at(0.3), at(0.275), 64],
      back: [c - at(0.285), mid, 76], play: [c, mid, 104], fwd: [c + at(0.285), mid, 76],
    },
  }
}

Page({
  onInit(params) { try { this.clip = JSON.parse(params) } catch (e) { this.clip = null } },

  build() {
    try { ui.setStatusBarVisible(false) } catch (e) {}
    try { setPageBrightTime({ brightTime: 30 * 60 * 1000 }) } catch (e) {}
    try { pauseDropWristScreenOff({ duration: 0 }) } catch (e) {}
    try { setScrollLock({ lock: true }) } catch (e) {} // a drag is ours
    let saved = ''
    try { saved = store.getItem('mode') || '' } catch (e) {}
    this.mode = MODES.indexOf(saved) >= 0 ? saved : 'whole'
    this.vol = -1

    this.player = createPlayer({ play: playAudio, stop: stopAudio }, {
      phase: (p, q) => {
        if (p !== 'error') this.say(p === 'buffer' && q ? 'Loading' : '', q)
        this.playing = p === 'play' || p === 'buffer' || p === 'sound'
        if (this.open) this.which()
        if (p === 'pause' || p === 'done') this.keep()
        if (p === 'done') this.controls(true, true)
      },
      time: (s) => { const t = Math.floor(s); if (t !== this.sec) { this.sec = t; this.tickText(); if (t % 60 === 59) this.keep() } },
      error: (m) => this.say(m === 'storage full' ? 'Storage is full' : 'Cannot play this video'),
    })
    try { onGesture({ callback: (g) => this.gesture(g) }) } catch (e) {}
    this.clips = listClips().filter((c) => !c.old)
    this.start(this.clip)
  },

  /**
   * Everything on the screen, from the back to the front. A canvas cannot change its size and has to lie behind the controls,
   * so another view or another video makes all of it anew.
   */
  widgets() {
    for (const w of this.all || []) ui.deleteWidget(w)
    const T = ui.widget, all = this.all = [], add = (type, o) => { const w = ui.createWidget(type, o); all.push(w); return w }
    this.back = add(T.FILL_RECT, { x: 0, y: 0, w: W, h: H, color: 0 })
    this.stage = this.shape ? this.canvases(add) : null

    // place() of each group comes with the direction
    const img = (src) => add(T.IMG, { x: 0, y: 0, w: 4, h: 4, src: src || 'px.png' })
    const bar = (color) => add(T.FILL_RECT, { x: 0, y: 0, w: 8, h: 8, radius: 4, color })
    const text = (o) => add(T.TEXT, { x: 0, y: 0, w: 8, h: 8, text: '', color: 0xffffff, text_size: 26, align_h: ui.align.CENTER_H, align_v: ui.align.CENTER_V, text_style: ui.text_style.ELLIPSIS, ...o })
    const w = this.w = {}
    w.panel = bar(DARK)
    w.seekTrack = bar(GREY); w.seekFill = bar(RED); w.seekKnob = img()
    w.volIcon = img(); w.volTrack = bar(GREY); w.volFill = bar(0xffffff); w.volKnob = img()
    // upright the watch writes, sideways these are pictures: title, whole length, and one picture per digit of the time
    w.name = bar(DARK); w.title = text({ text_size: 26 }); w.now = text({ align_h: ui.align.LEFT }); w.all = text({ align_h: ui.align.RIGHT })
    w.titlePic = img(); w.allPic = img(); w.digits = []
    for (let i = 0; i < 6; i++) w.digits.push(img())
    w.buttons = {}
    for (const k of ['turn', 'fit', 'back', 'play', 'fwd']) w.buttons[k] = img()
    w.hud = bar(DARK); w.hudIcon = img(); w.hudTrack = bar(GREY); w.hudFill = bar(0xffffff)
    w.noteBack = bar(DARK); w.note = text({ text_size: 26 }); w.notePic = img(); w.waitTrack = bar(GREY); w.waitFill = bar(RED)
    this.numText = text({ x: 40, y: H / 2 - 60, w: W - 80, h: 200, text_size: 22, text_style: ui.text_style.WRAP })
    // Every touch is handled in one place, whatever it lands on; what was meant follows from the position. Not every
    // firmware sends touches to an IMG, so all widgets pass them on, down to the black one behind. One touch that
    // arrives through two widgets counts once.
    const on = (e, f) => {
      let last = ''
      const got = (i) => {
        const key = i.x + ',' + i.y
        if (key === last) return
        last = key
        setTimeout(() => { last = '' }, 30)
        const p = this.inView(i)
        f.call(this, p.x, p.y)
      }
      for (const w of all) try { w.addEventListener(ui.event[e], got) } catch (err) {}
    }
    on('CLICK_DOWN', this.down); on('MOVE', this.move); on('CLICK_UP', this.up)
    this.arrange()
  },
  /** Two canvases as large as the part of the picture the screen shows. Both are made on the screen: one made beside it stays black. */
  canvases(add) {
    const b = place(this.mode, this.shape.w, this.shape.h), x = Math.max(0, b.x), y = Math.max(0, b.y), w = Math.min(W, b.x + b.w) - x, h = Math.min(H, b.y + b.h) - y
    const two = [0, 1].map(() => add(ui.widget.CANVAS, { x, y, w, h })), hide = (c) => c.setProperty(ui.prop.X, W + 40)
    if (!two[0] || !two[1]) throw new Error('no canvas')
    this.box2 = b
    two.forEach(hide)
    return { canvases: two, hide, show: (c) => c.setProperty(ui.prop.X, x), w, h, box: { x: b.x - x, y: b.y - y, w: b.w, h: b.h }, side: sideways(this.mode) }
  },

  // ── the view: x to the right and y down as the viewer sees it ──
  /** A box of the view, on the screen. Sideways means turned a quarter clockwise. */
  box(b) { return this.side ? { x: W - b.y - b.h, y: b.x, w: b.h, h: b.w } : { x: b.x, y: b.y, w: b.w, h: b.h } },
  inView(i) { return this.side ? { x: i.y, y: W - i.x } : { x: i.x, y: i.y } },
  set(w, b, o) { w.setProperty(ui.prop.MORE, { ...this.box(b), ...o }) },
  see(w, on) { w.setProperty(ui.prop.VISIBLE, !!on) },
  icon(name, on) { return name + (on ? '_on' : '') + (this.side ? '_t' : '') + '.png' },

  /** Put everything where the direction of the video wants it. */
  arrange() {
    this.side = sideways(this.mode)
    const L = this.L = this.side ? layout(H, W) : layout(W, H), w = this.w
    this.set(w.name, L.name, { radius: L.name.radius, color: DARK })
    this.set(w.panel, L.panel, { radius: L.panel.radius, color: DARK })
    this.set(w.hud, L.hud, { radius: L.hud.radius, color: DARK })
    for (const [k, b] of [[w.seekTrack, L.seek], [w.volTrack, L.volume], [w.hudTrack, L.hudBar], [w.waitTrack, L.wait]]) this.set(k, { x: b.x, y: b.y - 4, w: b.w, h: 8 }, { radius: 4, color: GREY })
    if (!this.side) { this.set(w.title, L.title); this.set(w.now, L.times); this.set(w.all, L.times); }
    for (const k in w.buttons) this.button(k)
    this.names()
    this.controls(!!this.open)
    this.showHud(false)
    this.noted = ''
    this.say(this.said || '', this.part)
  },
  /** A slide: filled up to part (0 to 1), with a knob if there is one. */
  slide(fill, knob, b, part, color) {
    const n = Math.max(8, Math.round(b.w * Math.max(0, Math.min(1, part))))
    this.set(fill, { x: b.x, y: b.y - 4, w: n, h: 8 }, { radius: 4, color })
    if (knob) this.set(knob, { x: b.x + n - 12, y: b.y - 12, w: 24, h: 24 }, { src: 'knob.png' })
  },
  button(k, on) {
    const [x, y, s] = this.L.buttons[k], fill = this.mode === 'fill' || this.mode === 'turnfill'
    this.set(this.w.buttons[k], { x: x - s / 2, y: y - s / 2, w: s, h: s }, { src: this.icon(k === 'fit' ? (fill ? 'whole' : 'fill') : k === 'play' && this.playing ? 'pause' : k, on) })
  },
  /** A text as a picture into its widget. align: 0 left, 0.5 middle, 1 right. */
  picture(w, l, b, align) {
    if (l) this.set(w, { x: Math.round(b.x + (b.w - l.w) * align), y: b.y, w: l.rows, h: LINE }, { src: l.src })
    return !!l
  },
  /** Title and whole length: they change with the video only. */
  names() {
    const L = this.L, w = this.w, c = this.clip, all = clock(this.length || 0)
    if (!c) return
    if (!this.side) { w.title.setProperty(ui.prop.MORE, { text: c.title }); w.all.setProperty(ui.prop.MORE, { text: all }); return }
    this.picture(w.titlePic, label('t' + c.id, c.title, L.title.w), L.title, 0.5)
    this.picture(w.allPic, label('n' + all.replace(':', '_'), all), L.times, 1)
  },
  time(sec) {
    const t = clock(sec), w = this.w, L = this.L
    if (!this.side) { w.now.setProperty(ui.prop.MORE, { text: t }); return }
    let x = L.times.x
    w.digits.forEach((d, i) => {
      const l = i < t.length ? digit(t[i]) : null
      this.see(d, l && this.open && !this.failed)
      if (!l) return
      this.picture(d, l, { x, y: L.times.y, w: l.w }, 0)
      x += t[i] === ':' ? 9 : CELL
    })
  },
  /** A message; '' for none. Loading has a bar (part, 0 to 1) and shows only while the controls are away; the others take the panel's place. */
  say(t, part) {
    const w = this.w, bad = !!t && t !== 'Loading'
    if (!w) return
    this.said = t; this.part = part
    if (bad !== this.failed) { this.failed = bad; if (this.open) this.controls(true, bad) }
    const on = !!t && (bad || !this.open), b = bad ? this.L.note : this.L.load, bar = on && !bad
    if (bar) this.slide(w.waitFill, null, this.L.wait, part || 0, RED)
    const key = on ? t : '-'
    if (key === this.noted) return
    this.noted = key
    if (on) {
      const at = { x: b.x, y: b.y + (bad ? 12 : 8), w: b.w, h: LINE }
      this.set(w.noteBack, b, { radius: b.radius, color: DARK })
      if (this.side) this.picture(w.notePic, label('m' + t.replace(/[^A-Za-z]/g, ''), t, b.w), at, 0.5)
      else this.set(w.note, at, { text: t })
    }
    this.see(w.noteBack, on); this.see(w.note, on && !this.side); this.see(w.notePic, on && this.side)
    this.see(w.waitTrack, bar); this.see(w.waitFill, bar)
  },

  /** Remember where this video is: when it pauses, when it is left, and once a minute in case the watch stops. */
  keep() {
    const p = this.player
    if (this.shape && this.length && p && p.phase !== 'error' && p.phase !== 'idle') keepPlace(this.clip.id, p.position, this.length)
  },
  start(c) {
    this.keep()
    this.failed = false
    this.clip = c || this.clip
    this.shape = this.box2 = null
    this.length = 0
    this.sec = -1
    this.said = ''
    try {
      this.shape = this.player.load(c.path, c.asset, c.id, placeOf(c.id))
      this.length = this.shape.duration
    } catch (e) { console.log('rect: ' + e) }
    this.widgets()
    if (this.shape) this.player.view(this.stage); else this.say('Cannot open this video')
    this.tickText()
  },
  /** Previous / next video of the list, round and round. */
  go(d) {
    const n = this.clips.length
    if (!n || !this.clip) return
    const i = this.clips.findIndex((c) => c.id === this.clip.id)
    this.start(this.clips[(Math.max(0, i) + d + n) % n])
  },
  toggle() { if (this.playing) this.player.pause(); else this.player.resume() },
  /** turn: the other direction; otherwise whole / filling the screen. */
  view(turn) {
    if (!this.shape) return
    this.mode = MODES[MODES.indexOf(this.mode) ^ (turn ? 2 : 1)]
    try { store.setItem('mode', this.mode) } catch (e) {}
    this.widgets()
    this.player.view(this.stage)
  },

  // ── touch ──
  down(x, y) {
    const L = this.L
    this.from = { x, y }
    this.what = 'video'
    this.hit = ''
    if (this.press) clearTimeout(this.press)
    if (this.open) {
      this.touch()
      for (const k in L.buttons) { const [bx, by, s] = L.buttons[k]; if (Math.abs(x - bx) <= s / 2 + 8 && Math.abs(y - by) <= s / 2 + 8) this.hit = k }
      if (this.hit) { this.what = 'button'; this.button(this.hit, true); return }
      if (!this.failed && x > L.panel.x - 20 && x < L.panel.x + L.panel.w + 20) {
        if (y >= L.seek.from && y < L.seek.to) this.what = 'seek'
        else if (y >= L.volume.from && y < L.volume.to && this.vol >= 0) this.what = 'volume'
      }
      if (this.what !== 'video') return this.move(x, y)
    }
    this.press = setTimeout(() => { this.press = null; this.what = 'held'; this.numbers(!this.stats) }, 700)
  },
  move(x, y) {
    const L = this.L, at = (b) => Math.max(0, Math.min(1, (x - b.x) / b.w))
    if (!this.from) return
    if (this.what === 'video') { // a clear move up or down is the volume, anywhere on the picture
      const dy = this.from.y - y
      if (Math.abs(dy) < 16 || Math.abs(dy) < Math.abs(this.from.x - x)) return
      if (this.press) { clearTimeout(this.press); this.press = null }
      this.vol = getVolume()
      if (this.vol < 0) { this.what = 'held'; return }
      this.what = 'drag'
      this.base = { y, vol: this.vol }
      if (!this.open) this.showHud(true)
    }
    if (this.what === 'drag') this.loud(this.base.vol + ((this.base.y - y) / (L.vh * 0.6)) * 100)
    else if (this.what === 'volume') this.loud(at(L.volume) * 100)
    else if (this.what === 'seek') { // the picture follows when the finger leaves
      this.want = at(L.seek) * Math.max(0, this.length - 0.5)
      this.progress(this.want)
    }
    if (this.open) this.touch()
  },
  up(x, y) {
    if (!this.from) this.down(x, y) // a watch that only tells the end of a touch
    if (this.press) { clearTimeout(this.press); this.press = null }
    const what = this.what, k = this.hit
    if (what === 'seek') this.move(x, y)
    this.from = null
    this.what = this.hit = ''
    if (what === 'video') this.controls(!this.open)
    else if (what === 'seek') this.player.seek(this.want)
    else if (what === 'drag') { if (this.hudTimer) clearTimeout(this.hudTimer); this.hudTimer = setTimeout(() => this.showHud(false), 800) }
    else if (what === 'button') {
      this.button(k)
      const [bx, by, s] = this.L.buttons[k]
      if (Math.abs(x - bx) > s || Math.abs(y - by) > s) return // slid off
      if (k === 'play') this.toggle()
      // these make all widgets anew: not while one of them is still telling us about the touch
      else this.soon = setTimeout(() => { if (k === 'back' || k === 'fwd') this.go(k === 'fwd' ? 1 : -1); else this.view(k === 'turn') }, 20)
    }
  },
  /** The system's swipes: ours while a slide or the volume is meant. Sideways, "back" is a swipe to the viewer's right. */
  gesture(g) {
    if (this.what && this.what !== 'video') return true
    if (!this.side) return g === GESTURE_UP || g === GESTURE_DOWN
    if (g === GESTURE_DOWN) { back(); return true }
    return g === GESTURE_LEFT || g === GESTURE_RIGHT || g === GESTURE_UP
  },

  loud(v) {
    v = Math.round(Math.max(0, Math.min(100, v)))
    if (v === this.vol) return
    if (setVolume(v)) this.vol = v
    this.showVol()
  },
  showVol() {
    const w = this.w, L = this.L, name = this.icon(this.vol > 0 ? 'vol' : 'mute')
    if (this.open && this.vol >= 0) { this.slide(w.volFill, w.volKnob, L.volume, this.vol / 100, 0xffffff); this.set(w.volIcon, L.icon, { src: name }) }
    if (this.hudOn) { this.slide(w.hudFill, null, L.hudBar, this.vol / 100, 0xffffff); this.set(w.hudIcon, L.hudIcon, { src: name }) }
  },
  showHud(on) {
    const w = this.w
    if (this.hudTimer) { clearTimeout(this.hudTimer); this.hudTimer = null }
    this.hudOn = on
    if (on) this.showVol()
    for (const k of [w.hud, w.hudIcon, w.hudTrack, w.hudFill]) this.see(k, on)
  },

  which() { this.button('play') },
  controls(on, stay) {
    const w = this.w, bars = on && !this.failed, up = bars && !this.side, side = bars && this.side
    this.open = on
    if (on) { this.vol = getVolume(); this.showHud(false); this.which() }
    for (const k of [w.name, ...Object.keys(w.buttons).map((b) => w.buttons[b])]) this.see(k, on)
    for (const k of [w.panel, w.seekTrack, w.seekFill, w.seekKnob]) this.see(k, bars)
    for (const k of [w.volIcon, w.volTrack, w.volFill, w.volKnob]) this.see(k, bars && this.vol >= 0)
    this.see(w.title, on && !this.side); this.see(w.titlePic, on && this.side)
    for (const k of [w.now, w.all]) this.see(k, up)
    for (const k of [w.allPic, ...w.digits]) this.see(k, side)
    if (on) { this.showVol(); this.tickText(); this.touch(stay) } else if (this.hide) { clearTimeout(this.hide); this.hide = null }
    this.say(this.said || '', this.part)
  },
  touch(stay) {
    if (this.hide) clearTimeout(this.hide)
    this.hide = stay ? null : setTimeout(() => { this.hide = null; if (this.playing) this.controls(false) }, 3500)
  },
  progress(sec) {
    this.time(sec)
    this.slide(this.w.seekFill, this.w.seekKnob, this.L.seek, sec / (this.length || 1), RED)
  },
  tickText() {
    if (this.open && this.what !== 'seek') this.progress(this.player.position || 0)
    if (this.stats) {
      const i = this.player.info, s = this.player.stat
      if (i) {
        const t = `${this.mode}: ${s.shown} shown, ${s.skipped} skipped\ndrawing ${i.drawMs.toFixed(1)}, with screen ${i.turnMs.toFixed(1)}\nof ${(1000 / i.fps).toFixed(1)} ms, longest gap ${Math.round(s.longest)}\n${Math.round(i.drawn)} rectangles, scene ${i.scene + 1} of ${i.scenes}\n${s.copied} pictures copied, ${s.jumps} jumps${i.silent ? ', no sound' : ''}`
        this.numText.setProperty(ui.prop.MORE, { text: t })
        console.log('rect: ' + t.replace(/\n/g, '; '))
      }
    }
  },
  numbers(on) { this.stats = on; if (!on) this.numText.setProperty(ui.prop.MORE, { text: '' }); this.tickText() },

  onPause() { if (this.player) this.player.pause() },
  onDestroy() {
    for (const t of [this.hide, this.press, this.hudTimer, this.soon]) if (t) clearTimeout(t)
    try { offGesture() } catch (e) {}
    if (this.player) { this.keep(); this.player.unload() }
    try { resetPageBrightTime() } catch (e) {}
    try { resetDropWristScreenOff() } catch (e) {}
  },
})
