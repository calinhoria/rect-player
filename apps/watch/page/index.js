// View 1: the clips on the watch. Tap plays, a long press offers to delete.
import { BasePage } from '@zeppos/zml/base-page'
import { getDeviceInfo } from '@zos/device'
import { push } from '@zos/router'
import * as ui from '@zos/ui'
import { BUILD } from '../lib/bundled'
import * as fsx from '../lib/fsx'
import { DIR, FOLDERS } from '../lib/player'
import { clock, deleteClip, listClips, megabytes } from '../lib/clips'

const { width: W, height: H } = getDeviceInfo()
const ROUND = W === H // the round watches are the ones with a square screen
const M = ROUND ? Math.round(W * 0.09) : 14, ROW = 124, GAP = 10, HEAD = ROUND ? 44 : 26, TOP = HEAD + 70, END = ROUND ? 130 : 70
const TEXT = 0xffffff, SOFT = 0xa3a3ad, CARD = 0x1b1b20, ACCENT = 0xff5a5f
const about = (c) => (c.old ? 'Old format, convert again' : clock(c.duration) + '  ' + megabytes(c.bytes))

Page(BasePage({
  onInit() { this.widgets = []; this.asking = -1 },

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
    if (!clips.length) {
      this.text({ x: 40, y: H / 2 - 90, w: W - 80, h: 180, text: 'No videos yet.\nSend one from the Zepp app on your phone: Rect Player, Settings.', text_size: 28, color: SOFT, align_h: ui.align.CENTER_H, text_style: ui.text_style.WRAP })
    }
    this.text({ x: 60, y, w: W - 120, h: 40, text: `build ${BUILD}, ${W} x ${H}`, text_size: 22, color: SOFT, align_h: ui.align.CENTER_H })
    y += 40
    this.add(ui.widget.FILL_RECT, { x: 0, y, w: 1, h: END, color: 0 }) // room to scroll past the rounded corners
  },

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
    if (this.asking === i) { const c = this.rows[i].c; this.calm(); deleteClip(c); this.draw(); return }
    this.calm()
    const c = this.rows[i].c
    if (c.old) return this.ask(i)
    if (this.tidyTimer) clearTimeout(this.tidyTimer) // the player removes the rest when it has time, or needs the room
    push({ url: 'page/player', params: JSON.stringify({ path: c.path, asset: c.asset, id: c.id, title: c.title }) })
  },

  say(t) { this.headText = t; if (this.head) this.head.setProperty(ui.prop.MORE, { text: t || 'Videos' }) },

  onReceivedFile(file) {
    if (!file) return
    const done = () => { this.say(''); this.draw() }
    if (file.readyState === 'transferred') return done()
    this.say('Receiving...')
    try {
      file.on('progress', (e) => { const d = (e && e.data) || {}; if (d.fileSize) this.say('Receiving ' + Math.floor(((d.loadedSize || 0) / d.fileSize) * 100) + '%') })
      file.on('change', (e) => { const s = e && e.data && e.data.readyState; if (s === 'transferred') done(); else if (s === 'error') { this.say('Transfer failed'); setTimeout(() => this.say(''), 4000) } })
    } catch (e) {}
  },
  onDestroy() { if (this.tidyTimer) clearTimeout(this.tidyTimer); if (this.askTimer) clearTimeout(this.askTimer) },
}))
