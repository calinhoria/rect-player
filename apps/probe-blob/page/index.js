// Does the watch have Blob, and can it show a picture with it? First the names are looked up, then every way is tried, one a tap.
// A way can close the app: its name is noted before, so the app knows at the next start and goes on with the one after it.
// A page must not export anything: the watch stops at it with a black screen.
import * as ui from '@zos/ui'
import { getDeviceInfo } from '@zos/device'
import { resetPageBrightTime, setPageBrightTime } from '@zos/display'
import { O_CREAT, O_RDONLY, O_RDWR, O_TRUNC, closeSync, openSync, readSync, rmSync, statSync, writeSync } from '@zos/fs'

const { width: W, height: H } = getDeviceInfo()
const NOTES = 'notes_blob1.txt'
const PNG = new Uint8Array([137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82,0,0,0,128,0,0,0,128,8,3,0,0,0,244,224,145,249,0,0,3,0,80,76,84,69,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,0,220,90,207,67,252,139,0,0,0,38,73,68,65,84,120,156,237,193,1,1,0,0,0,130,32,255,175,110,72,64,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,239,6,64,128,0,1,249,199,173,102,0,0,0,0,73,69,78,68,174,66,96,130]) // 128 x 128, green

function write(path, b) {
  const fd = openSync({ path, flag: O_RDWR | O_CREAT | O_TRUNC })
  if (!(fd >= 0)) throw new Error('no file')
  try { if (writeSync({ fd, buffer: b.buffer, options: { offset: 0, length: b.length } }) < b.length) throw new Error('short') } finally { closeSync({ fd }) }
}
function read(path) {
  let fd = -1
  try {
    const n = statSync({ path }).size, b = new Uint8Array(n)
    fd = openSync({ path, flag: O_RDONLY })
    if (!(fd >= 0) || readSync({ fd, buffer: b.buffer, options: { offset: 0, length: n, position: 0 } }) < n) return null
    let t = ''
    for (let i = 0; i < n; i++) t += String.fromCharCode(b[i])
    return t
  } catch (e) { return null } finally { if (fd >= 0) try { closeSync({ fd }) } catch (e) {} }
}
const bytes = (t) => { const b = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) b[i] = t.charCodeAt(i) & 127; return b }
const message = (e) => String((e && e.message) || e).slice(0, 60)

// typeof is safe for a name that does not exist
const NAMES = [
  ['Blob', () => typeof Blob], ['createObjectURL', () => (typeof URL === 'undefined' ? 'undefined' : typeof URL.createObjectURL)], ['URL', () => typeof URL],
  ['File', () => typeof File], ['FileReader', () => typeof FileReader], ['Response', () => typeof Response], ['Image', () => typeof Image], ['ImageData', () => typeof ImageData],
  ['createImageBitmap', () => typeof createImageBitmap], ['OffscreenCanvas', () => typeof OffscreenCanvas], ['MediaSource', () => typeof MediaSource], ['Buffer', () => typeof Buffer],
]
const has = (name) => { try { return NAMES.find((n) => n[0] === name)[1]() !== 'undefined' } catch (e) { return false } }
const blob = () => new Blob([PNG], { type: 'image/png' })

Page({
  build() {
    this.widgets = []
    this.safe(() => {
      try { ui.setStatusBarVisible(false) } catch (e) {}
      try { setPageBrightTime({ brightTime: 10 * 60 * 1000 }) } catch (e) {}
      let n = null
      try { n = JSON.parse(read(NOTES)) } catch (e) {}
      this.n = n || { got: {}, now: '' }
      if (this.n.now) { this.n.got[this.n.now] = 'closed the app'; this.n.now = ''; this.save() }
      this.show()
    })
  },
  safe(f) {
    try { f() } catch (e) {
      ui.createWidget(ui.widget.TEXT, { x: 50, y: 100, w: W - 100, h: H - 200, color: 0xffffff, text_size: 24, text_style: ui.text_style.WRAP, text: 'Error: ' + ((e && e.message) || e) + '\n' + ((e && e.stack) || '') })
    }
  },
  save() { write(NOTES, bytes(JSON.stringify(this.n))) },
  add(type, o) { const w = ui.createWidget(type, o); this.widgets.push(w); return w },
  text(y, h, text, size, color) { return this.add(ui.widget.TEXT, { x: 36, y, w: W - 72, h, text, text_size: size, color, align_h: ui.align.CENTER_H, align_v: ui.align.CENTER_V, text_style: ui.text_style.WRAP }) },
  button(x, w, text, color, f) { return this.add(ui.widget.BUTTON, { x, y: 420, w, h: 50, radius: 25, normal_color: color, press_color: 0x555560, color: 0xffffff, text_size: 22, text, click_func: () => this.safe(f) }) },
  clear() { while (this.widgets.length) ui.deleteWidget(this.widgets.pop()); this.add(ui.widget.FILL_RECT, { x: 0, y: 0, w: W, h: H, color: 0 }) },

  /** The ways this watch can try at all. The first one has to show the picture: it is a normal file. */
  ways() {
    const img = (src) => this.add(ui.widget.IMG, { x: W / 2 - 64, y: 190, w: 128, h: 128, src })
    const canvas = (image) => { const c = this.add(ui.widget.CANVAS, { x: W / 2 - 64, y: 190, w: 128, h: 128 }); c.drawImage({ x: 0, y: 0, w: 128, h: 128, image }) }
    const all = [['normal file', () => { write('blob_control.png', PNG); img('data://blob_control.png') }]]
    if (has('Blob')) {
      all.push(['Blob on image', () => img(blob())], ['Blob on canvas', () => canvas(blob())])
      if (has('createObjectURL')) all.push(['blob: address on image', () => img(URL.createObjectURL(blob()))], ['blob: address on canvas', () => canvas(URL.createObjectURL(blob()))])
    }
    return all
  },

  show() {
    this.clear()
    const got = this.n.got, ways = this.ways(), next = ways.find((w) => !got[w[0]])
    const yes = NAMES.filter((n) => has(n[0])).map((n) => n[0]), no = NAMES.filter((n) => !has(n[0])).map((n) => n[0])
    this.text(36, 34, 'Blob test', 24, 0xa0a0aa)
    this.text(72, 40, has('Blob') ? 'Blob: YES, it exists' : 'Blob: not on this watch', 26, has('Blob') ? 0x40d070 : 0xff7060)
    this.text(114, 60, 'Exists: ' + (yes.join(', ') || 'none'), 18, 0xffffff)
    this.text(174, 100, 'Missing: ' + (no.join(', ') || 'none'), 18, 0xa0a0aa)
    this.text(276, 136, ways.map((w) => w[0] + ': ' + (got[w[0]] || 'not tried')).join('\n'), 19, 0xffffff)
    if (next) this.button(W / 2 - 100, 200, 'Try: ' + (ways.indexOf(next) + 1) + ' of ' + ways.length, 0x15803d, () => this.run(next))
    else this.button(W / 2 - 100, 200, 'Start again', 0x333340, () => { this.n = { got: {}, now: '' }; this.save(); this.show() })
  },

  run([name, f]) {
    this.clear()
    this.n.now = name; this.save()
    this.text(60, 50, name, 24, 0xffffff)
    this.text(110, 60, 'Do you see a green square?', 24, 0xa0a0aa)
    const answer = (t) => { this.n.got[name] = t; this.n.now = ''; this.save(); this.show() }
    try { f() } catch (e) { return answer('error: ' + message(e)) }
    this.button(W / 2 - 136, 130, 'Yes', 0x15803d, () => answer('WORKS'))
    this.button(W / 2 + 6, 130, 'No', 0x7f1d1d, () => answer('nothing shown'))
  },
  onDestroy() {
    try { rmSync({ path: 'blob_control.png' }) } catch (e) {}
    try { resetPageBrightTime() } catch (e) {}
  },
})
