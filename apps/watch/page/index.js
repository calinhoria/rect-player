// View 1: the clips on the watch. Tap plays, a long press offers to delete.
import { BasePage } from '@zeppos/zml/base-page'
import { getDeviceInfo } from '@zos/device'
import { push } from '@zos/router'
import * as ui from '@zos/ui'
import { pauseDropWristScreenOff, resetDropWristScreenOff, resetPageBrightTime, setPageBrightTime } from '@zos/display'
import { BUILD } from '../lib/bundled'
import * as fsx from '../lib/fsx'
import { recall, remember } from '../lib/notes'
import { DIR, FOLDERS } from '../lib/player'
import { clock, deleteClip, listClips, megabytes, partly } from '../lib/clips'

const { width: W, height: H } = getDeviceInfo()
const ROUND = W === H // the round watches are the ones with a square screen
const M = ROUND ? Math.round(W * 0.09) : 14, ROW = 124, GAP = 10, HEAD = ROUND ? 44 : 26, TOP = HEAD + 70, END = ROUND ? 130 : 70
const TEXT = 0xffffff, SOFT = 0xa3a3ad, CARD = 0x1b1b20, ACCENT = 0xff5a5f
const about = (c) => (c.old ? 'Old format, convert again' : clock(c.duration) + '  ' + megabytes(c.bytes))

Page(BasePage({
  onInit() { this.widgets = []; this.asking = -1; this.queue = []; this.coming = null; this.sure = false; this.asked = false; this.headText = '' },

  build() {
    this.draw()
    this.tidy()
  },

  add(type, o) { const w = ui.createWidget(type, o); this.widgets.push(w); return w },
  text(o) { return this.add(ui.widget.TEXT, { align_h: ui.align.LEFT, align_v: ui.align.CENTER_V, text_style: ui.text_style.ELLIPSIS, color: TEXT, ...o }) },

  /** What earlier versions left goes piece by piece while the list is open; the sound of a clip in the list stays. */
  tidy() {
    let k = -1, dir = DIR, files = fsx.list(dir).map((f) => f.replace(/^.*\//, '')).filter((f) => !this.clips.some((c) => f.indexOf(c.id + '_') === 0))
    const one = () => {
      if (files.length) fsx.remove(dir + '/' + files.pop().replace(/^.*\//, ''))
      else if (++k < FOLDERS) { dir = DIR + k; files = fsx.list(dir) } else { this.tidyTimer = null; return }
      this.tidyTimer = setTimeout(one, 20)
    }
    this.tidyTimer = setTimeout(one, 1000)
  },

  draw() {
    for (const w of this.widgets) ui.deleteWidget(w)
    this.widgets = []
    const clips = this.clips = listClips()
    this.head = this.text({ x: 60, y: HEAD, w: W - 120, h: 48, text: this.headText || 'Videos', text_size: 34, align_h: ui.align.CENTER_H })
    let y = TOP
    this.bar = null
    if (this.coming) y = this.drawComing(y)
    else if (clips.length) { this.button(y, 'Sync', () => this.sync()); y += 76 + GAP }
    this.rows = clips.map((c, i) => {
      const card = this.add(ui.widget.FILL_RECT, { x: M, y, w: W - 2 * M, h: ROW, radius: 26, color: CARD })
      if (c.thumb) this.add(ui.widget.IMG, { x: M + 14, y: y + 14, src: c.thumb })
      const x = M + 126, w = W - x - M - 14
      const title = this.text({ x, y: y + 18, w, h: 46, text: c.title, text_size: 30 })
      const sub = this.text({ x, y: y + 64, w, h: 38, text: about(c), text_size: 24, color: SOFT })
      this.add(ui.widget.BUTTON, { x: M, y, w: W - 2 * M, h: ROW, normal_src: 'px.png', press_src: 'px.png', click_func: () => this.tap(i), longpress_func: () => this.ask(i) })
      y += ROW + GAP
      return { c, card, title, sub }
    })
    if (!clips.length && !this.coming) this.text({ x: 40, y: HEAD + 52, w: W - 80, h: H / 2 - 40 - HEAD, text: 'No videos yet.\nAdd some in Rect Player on your phone, then tap Sync.', text_size: 28, color: SOFT, align_h: ui.align.CENTER_H, text_style: ui.text_style.WRAP })
    if (!clips.length && !this.coming) { y = Math.round(H / 2) + 20; this.button(y, 'Sync', () => this.sync()); y += 76 + GAP }
    this.text({ x: 60, y, w: W - 120, h: 40, text: `build ${BUILD}, ${W} x ${H}`, text_size: 22, color: SOFT, align_h: ui.align.CENTER_H })
    y += 40
    this.add(ui.widget.FILL_RECT, { x: 0, y, w: 1, h: END, color: 0 }) // room to scroll past the rounded corners
  },

  button(y, text, click_func) { return this.add(ui.widget.BUTTON, { x: M + 30, y, w: W - 2 * M - 60, h: 76, radius: 26, normal_color: CARD, press_color: ACCENT, color: TEXT, text_size: 28, text, click_func }) },

  /** The video under way: title, how much, a bar. */
  drawComing(y) {
    const c = this.coming, x = M + 24, w = W - 2 * x
    this.add(ui.widget.FILL_RECT, { x: M, y, w: W - 2 * M, h: ROW + 16, radius: 26, color: CARD })
    this.text({ x, y: y + 14, w, h: 42, text: c.title, text_size: 30 })
    const sub = this.text({ x, y: y + 58, w, h: 36, text: '', text_size: 24, color: SOFT })
    this.add(ui.widget.FILL_RECT, { x, y: y + 106, w, h: 12, radius: 6, color: 0x3a3a42 })
    this.bar = { sub, x, y: y + 106, w, fill: this.add(ui.widget.FILL_RECT, { x, y: y + 106, w: 12, h: 12, radius: 6, color: ACCENT }) }
    this.progress()
    return y + ROW + 16 + GAP
  },
  /** What the watch says of the transfer; when it says nothing, a guess from the speed of the last one. */
  progress() {
    const c = this.coming, b = this.bar
    if (!c || !b) return
    const guess = !c.done, part = !c.bytes ? 0 : guess ? Math.min(0.95, ((Date.now() - c.at) / 1000) * this.speed / c.bytes) : Math.min(1, c.done / c.bytes)
    b.fill.setProperty(ui.prop.MORE, { x: b.x, y: b.y, w: Math.max(12, Math.round(b.w * part)), h: 12, radius: 6, color: ACCENT })
    b.sub.setProperty(ui.prop.MORE, { text: (guess ? 'about ' : '') + Math.floor(part * 100) + '% of ' + megabytes(c.bytes) + (c.of > 1 ? ',  ' + c.nr + ' of ' + c.of : '') })
  },
  begin(title, bytes, uid, nr, of) {
    this.stopClock()
    this.coming = { title, bytes, uid, nr, of, done: 0, at: Date.now(), told: false }
    this.speed = recall('speed', 120000)
    this.headText = ''
    try { setPageBrightTime({ brightTime: 30 * 60 * 1000 }); pauseDropWristScreenOff({ duration: 0 }) } catch (e) {} // a dark screen ends the app, and the transfer
    this.draw()
    this.clock = setInterval(() => {
      const c = this.coming
      if (!c) return
      if (!c.told) c.done = Math.max(c.done, partly())
      this.progress()
    }, 1000)
  },
  stopClock() { if (this.clock) clearInterval(this.clock); this.clock = null },
  finish(bad) {
    const c = this.coming
    if (!c) return
    this.stopClock()
    this.coming = null
    const ms = Date.now() - c.at
    if (!bad && c.bytes > 500000 && ms > 1000) remember('speed', Math.round((c.bytes / ms) * 1000))
    this.request({ do: 'note', text: 'Watch: ' + (bad || 'received') + ', progress from ' + (c.told ? 'the system' : c.done ? 'the file size' : 'nowhere') }).then(() => {}, () => {})
    if (bad) this.queue = []
    if (this.queue.length) return this.next()
    try { resetPageBrightTime(); resetDropWristScreenOff() } catch (e) {}
    this.headText = ''
    this.draw()
    this.flash(bad || this.result || 'Received')
    this.result = ''
  },
  flash(t) { this.say(t); setTimeout(() => { if (this.headText === t) this.say('') }, 5000) },

  ask(i) {
    const r = this.rows[i]
    if (r.c.asset) return // part of the app
    this.held = true // the release of a long press can also arrive as a click
    setTimeout(() => { this.held = false }, 400)
    this.calm()
    this.asking = i
    r.title.setProperty(ui.prop.MORE, { text: 'Delete this video?' })
    r.sub.setProperty(ui.prop.MORE, { text: 'Tap again to delete', color: ACCENT })
    this.askTimer = setTimeout(() => this.calm(), 4000)
  },
  calm() {
    if (this.askTimer) clearTimeout(this.askTimer)
    this.askTimer = null
    const r = this.rows[this.asking]
    this.asking = -1
    if (!r) return
    r.title.setProperty(ui.prop.MORE, { text: r.c.title })
    r.sub.setProperty(ui.prop.MORE, { text: about(r.c), color: SOFT })
  },
  tap(i) {
    if (this.held) return
    if (this.coming) return this.flash('Still receiving')
    if (this.asking === i) { const c = this.rows[i].c; this.calm(); deleteClip(c); if (c.uid) remember('gone', recall('gone', []).concat(c.uid)); this.draw(); return } // gone: the phone hears it at the next Sync, or it would come back
    this.calm()
    const c = this.rows[i].c
    if (c.old) return this.ask(i)
    if (this.tidyTimer) clearTimeout(this.tidyTimer) // the player removes the rest when it has time, or needs the room
    push({ url: 'page/player', params: JSON.stringify({ path: c.path, asset: c.asset, id: c.id, title: c.title }) })
  },

  /** Make the watch have what the phone app says: delete, then fetch one after the other. */
  sync() {
    if (this.asked || this.coming) return
    this.calm()
    this.asked = true
    this.say('Asking the phone')
    const mine = this.clips.filter((c) => !c.asset), gone = recall('gone', [])
    this.request({ do: 'sync', have: mine.map((c) => c.uid).filter((u) => u), gone }).then((r) => {
      this.asked = false
      if (!r || !r.ok || !r.clips) return this.flash((r && r.why) || 'No answer')
      remember('gone', [])
      const ready = r.clips.filter((c) => c.state === 'ready'), busy = r.clips.length - ready.length
      // clips sent before they had numbers are known by title and size
      const same = (c, p) => (c.uid ? c.uid === p.uid : c.title === p.title && c.bytes === p.bytes)
      const drop = mine.filter((c) => c.uid && !ready.some((p) => same(c, p))), need = ready.filter((p) => !mine.some((c) => same(c, p)))
      if (drop.length && !ready.length && !this.sure) { // an empty list can also mean a phone app that was installed again
        this.sure = true
        setTimeout(() => { this.sure = false }, 8000)
        return this.flash('Delete all ' + drop.length + '? Sync again')
      }
      this.sure = false
      const names = {}
      for (const p of ready) names[p.uid] = p.title
      remember('names', names)
      for (const c of drop) deleteClip(c)
      this.result = (need.length || drop.length ? [need.length ? need.length + ' new' : '', drop.length ? drop.length + ' deleted' : ''].filter((t) => t).join(', ') : busy ? busy + ' still converting' : 'All up to date')
      this.queue = need
      this.total = need.length
      if (need.length) return this.next()
      this.headText = ''
      this.draw()
      this.flash(this.result)
      this.result = ''
    }, () => { this.asked = false; this.flash('Phone not there') })
  },
  /** The answer comes at once, the file later through onReceivedFile. */
  next() {
    const c = this.queue.shift()
    this.begin(c.title, c.bytes, c.uid, this.total - this.queue.length, this.total)
    const mine = this.coming
    this.request({ do: 'get', id: c.id }).then((r) => { if ((!r || !r.ok) && this.coming === mine) this.finish((r && r.why) || 'No answer') }, () => { if (this.coming === mine) this.finish('Phone not there') })
  },
  /** The phone says how it ended. Late words about a video before this one do not count. */
  onCall(d) { if (d && d.end && this.coming && (!d.uid || !this.coming.uid || d.uid === this.coming.uid)) this.finish(d.failed ? 'It broke off, Sync again' : '') },

  say(t) { this.headText = t; if (this.head) this.head.setProperty(ui.prop.MORE, { text: t || 'Videos' }) },

  onReceivedFile(file) {
    if (!file) return
    const p = file.params || {}
    if (!this.coming) this.begin(p.title || 'Video', p.bytes || file.fileSize || 0, p.uid, 1, 1)
    const mine = this.coming, done = () => { if (this.coming === mine) this.finish('') }
    if (file.readyState === 'transferred') return done()
    try {
      file.on('progress', (e) => {
        const d = (e && e.data) || {}, c = this.coming
        if (c !== mine || !d.fileSize || !d.loadedSize) return
        c.told = true; c.bytes = d.fileSize; c.done = d.loadedSize
        this.progress()
      })
      // an error is not the end: the phone tries again, and says when it gives up
      file.on('change', (e) => { const s = e && e.data && e.data.readyState; if (s === 'transferred') done() })
    } catch (e) {}
  },
  onDestroy() { this.stopClock(); if (this.tidyTimer) clearTimeout(this.tidyTimer); if (this.askTimer) clearTimeout(this.askTimer) },
}))
