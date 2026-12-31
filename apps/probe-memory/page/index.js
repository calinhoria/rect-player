// Is there a folder that is kept in memory? A file in it is gone after the watch restarts, and writing it costs no storage.
// "Start" looks for folders and leaves one small file in each. After a restart the app says which files are gone.
// Only new files with names of our own are written, and only those are deleted. System and update folders are listed, never written.
// A page must not export anything: the watch stops at it with a black screen.
import * as ui from '@zos/ui'
import { getDeviceInfo } from '@zos/device'
import { resetPageBrightTime, setPageBrightTime } from '@zos/display'
import { O_CREAT, O_RDONLY, O_RDWR, O_TRUNC, closeSync, openSync, readSync, readdirSync, rmSync, statSync, writeSync } from '@zos/fs'

const { width: W, height: H } = getDeviceInfo()
const NOTES = 'notes_memory1.txt'
const PW = 256, PH = 180, LEN = 1088 + PW * PH // a picture as large as the player's

// ---- files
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
const drop = (path) => { try { return rmSync({ path }) === 0 } catch (e) { return false } }
const list = (path) => { try { const r = readdirSync({ path }); return r ? Array.from(r, (f) => String(f).replace(/\/$/, '').replace(/^.*\//, '')) : null } catch (e) { return null } }
const there = (path) => { try { const s = statSync({ path }); return !!s && s.size !== undefined } catch (e) { return false } }
const join = (dir, f) => (dir === '' || /[/]$/.test(dir) ? dir + f : dir + '/' + f)

// ---- where to look
const UPS = [1, 2, 3, 4, 5, 6, 7]
const up = (n) => '../'.repeat(n)
const FIXED = ['/tmp', '/temp', '/ram', '/ramdisk', '/ramfs', '/tmpfs', '/run', '/var/tmp', '/var/run', '/var/log', '/log', '/logs', '/cache', '/shm', '/dev/shm',
  '/mnt/tmp', '/mnt/temp', '/mnt/ram', '/mnt/ramdisk', '/mnt/cache', '/mnt/log', '/mnt/data/tmp', '/mnt/data/temp', '/mnt/data/cache', '/mnt/data/log', '/mnt/data/capture', '/mnt/data/Downloads', '/storage/tmp', '/storage/log', '/storage/cache',
  'tmp://', 'temp://', 'cache://', 'mem://', 'ram://', 'log://', 'data://tmp', 'data://cache', 'data://download', 'R:/', 'M:/', 'T:/']
const LIKELY = /tmp|temp|ram|cache|log|shm|run|capture|volatile|scratch/i
const NEVER = /dump|ota|firm|fw|boot|proc|sys(?!log)|sport|health|program/i // looked at, never written

/** A picture in the watch's own format, all yellow. */
function picture() {
  const b = new Uint8Array(LEN)
  b[0] = 46; b[1] = 1; b[2] = 1; b[6] = 1; b[7] = 32; b[12] = PW & 255; b[13] = PW >> 8; b[14] = PH; b[16] = 8; b[17] = 32
  for (let i = 0; i < 4; i++) b[18 + i] = 'SOMH'.charCodeAt(i)
  b[22] = PW & 255; b[23] = PW >> 8; b[26] = 1; b[65] = 220; b[66] = 255; b[67] = 255
  return b
}

Page({
  build() {
    this.widgets = []; this.timers = new Set(); this.at = 0
    this.safe(() => {
      try { ui.setStatusBarVisible(false) } catch (e) {}
      try { setPageBrightTime({ brightTime: 10 * 60 * 1000 }) } catch (e) {}
      let n = null
      try { n = JSON.parse(read(NOTES)) } catch (e) {}
      this.n = n || { step: 'new' }
      if (this.n.step === 'search') return this.search() // it was closed by a folder: that one is marked, go on
      if (this.n.step === 'left') this.check()
      this.show()
    })
  },
  safe(f) {
    try { f() } catch (e) {
      ui.createWidget(ui.widget.TEXT, { x: 50, y: 100, w: W - 100, h: H - 200, color: 0xffffff, text_size: 24, text_style: ui.text_style.WRAP, text: 'Error: ' + ((e && e.message) || e) + '\n' + ((e && e.stack) || '') })
    }
  },
  later(ms, f) { const id = setTimeout(() => { this.timers.delete(id); this.safe(f) }, ms); this.timers.add(id) },
  save() { write(NOTES, bytes(JSON.stringify(this.n))) },
  add(type, o) { const w = ui.createWidget(type, o); this.widgets.push(w); return w },
  text(x, y, w, h, text, size, color, left) { return this.add(ui.widget.TEXT, { x, y, w, h, text, text_size: size, color: color === undefined ? 0xffffff : color, align_h: left ? ui.align.LEFT : ui.align.CENTER_H, align_v: ui.align.CENTER_V, text_style: ui.text_style.WRAP }) },
  button(x, y, w, text, color, f) { return this.add(ui.widget.BUTTON, { x, y, w, h: 46, radius: 23, normal_color: color, press_color: 0x555560, color: 0xffffff, text_size: 21, text, click_func: () => this.safe(f) }) },
  clear() { while (this.widgets.length) ui.deleteWidget(this.widgets.pop()); this.add(ui.widget.FILL_RECT, { x: 0, y: 0, w: W, h: H, color: 0 }) },

  start() {
    this.clean()
    const id = Date.now().toString(36)
    this.n = { step: 'search', id, file: 'zt' + id + '.tmp', ups: [], todo: null, found: [], bad: [], tried: 0 }
    this.search()
  },
  clean() {
    const n = this.n
    for (const d of (n.found || []).filter((f) => !f.no).map((f) => f.dir).concat(n.bad || [])) { drop(join(d, n.file)); drop(join(d, 'zp' + n.id + '.tmp')) }
  },

  /** One folder a turn. What is being tried is in the notes first, so a folder that closes the app is skipped the next time. */
  search() {
    const n = this.n
    this.clear()
    this.text(60, 150, W - 120, 60, 'Looking for folders', 26)
    const info = this.text(40, 220, W - 80, 60, ' ', 20, 0xa0a0aa)
    if (n.on) { n.bad.push(n.on); n.on = '' }
    write(n.file, bytes(n.id)) // our own folder: the one that must still be there after the restart
    const step = () => {
      const k = n.ups.length
      if (k < UPS.length) {
        const dir = up(UPS[k])
        info.setProperty(ui.prop.MORE, { text: dir })
        if (n.bad.indexOf(dir) >= 0) n.ups.push({ d: 1 })
        else {
          n.on = dir; this.save()
          const l = list(dir)
          n.ups.push(l ? { c: l.length, own: l.indexOf(n.file) >= 0, l: l.filter((f) => LIKELY.test(f)).concat(l.filter((f) => !LIKELY.test(f))).slice(0, 60) } : { s: there(dir) })
        }
        n.on = ''
        return this.later(1, step)
      }
      if (!n.todo) {
        n.todo = FIXED.slice()
        n.ups.forEach((u, i) => { if (u.l && !u.own) for (const f of u.l) if (LIKELY.test(f)) n.todo.push(up(UPS[i]) + f) })
        // the same names without having seen them: a folder may be there and not listed
        n.ups.forEach((u, i) => { if (!u.own) for (const f of ['tmp', 'ram', 'log', 'cache']) { const d = up(UPS[i]) + f; if (n.todo.indexOf(d) < 0) n.todo.push(d) } })
        n.todo = n.todo.filter((d) => !NEVER.test(d))
      }
      if (n.tried >= n.todo.length) {
        n.step = 'left'; n.found.unshift({ dir: '', own: true }); n.todo = null
        n.when = Date.now()
        this.save()
        return this.show()
      }
      const dir = n.todo[n.tried++]
      if (n.bad.indexOf(dir) >= 0) return this.later(1, step)
      n.on = dir; this.save()
      info.setProperty(ui.prop.MORE, { text: dir + '\n' + n.tried + ' of ' + n.todo.length })
      const l = list(dir), f = join(dir, n.file)
      let ok = false
      // never over a file that is there: ours is new unless this is our own folder under another name
      const same = (l && l.indexOf(n.file) >= 0) || there(f)
      if (!same) { try { write(f, bytes(n.id + dir)); ok = read(f) === n.id + dir } catch (e) {} }
      if (ok) {
        // how fast is it? five pictures over each other, timed from turn to turn
        const big = join(dir, 'zp' + n.id + '.tmp'), b = picture()
        return this.later(30, () => {
          const a = Date.now()
          let err = ''
          try { for (let i = 0; i < 5; i++) write(big, b) } catch (e) { err = 'small only' }
          this.later(0, () => { const ms = (Date.now() - a) / 5; drop(big); n.found.push({ dir, l: l ? l.length : -1, ms: err || ms.toFixed(1) + ' ms' }); n.on = ''; this.save(); step() })
        })
      }
      if (l && !same) n.found.push({ dir, l: l.length, no: 1 })
      n.on = ''
      this.later(1, step)
    }
    this.later(50, step)
  },

  check() {
    for (const f of this.n.found) if (!f.no) f.now = read(join(f.dir, this.n.file)) === this.n.id + f.dir ? 'there' : 'gone'
  },

  show() {
    const n = this.n, files = (n.found || []).filter((f) => !f.no)
    this.clear()
    if (n.step === 'new') {
      this.text(40, 120, W - 80, 170, 'Looks for a folder that is kept in memory.\n\n1. Start  2. Restart the watch\n3. Open this app again', 23)
      return this.button(W / 2 - 80, 330, 160, 'Start', 0x15803d, () => this.start())
    }
    const pages = 3
    this.text(100, 12, W - 200, 28, 'memory test, ' + (this.at + 1) + ' of ' + pages, 18, 0xa0a0aa)
    const line = (i, h, a, b, c) => { this.text(26, 100 + i * h, 268, h, a, 17, 0xffffff, true); this.text(296, 100 + i * h, 112, h, b, 16, c || 0xa0a0aa) }
    if (this.at === 0) {
      const gone = files.filter((f) => f.now === 'gone').length
      this.text(40, 42, W - 80, 54, files[0].now === undefined ? 'Files are written. Restart the watch now, then open this app again.' : gone ? gone + ' GONE: kept in memory, if the watch was restarted' : 'All files are still there. (Did the watch restart?)', 18, gone ? 0x6ee7a0 : 0xffd060)
      files.slice(0, 11).forEach((f, i) => line(i, 31, f.dir || 'own folder', (f.ms ? f.ms + ' ' : '') + (f.now || ''), f.now === 'gone' ? 0x6ee7a0 : 0))
      if (files.length === 1) this.text(40, 180, W - 80, 100, 'No other folder could be written.', 22)
    } else if (this.at === 1) {
      this.text(40, 42, W - 80, 54, 'Listed, but not writable', 18, 0xffd060)
      const rest = n.found.filter((f) => f.no)
      rest.slice(0, 10).forEach((f, i) => line(i, 31, f.dir, f.l + ' files'))
      this.text(30, 412, W - 60, 40, n.tried + ' tried' + (n.bad.length ? ', closed the app: ' + n.bad.join(' ') : ', none closed the app'), 15, 0xa0a0aa)
    } else {
      n.ups.forEach((u, i) => this.text(26, 46 + i * 58, W - 52, 56, 'up ' + UPS[i] + ': ' + (u.d ? 'closed the app' : u.l ? u.c + (u.own ? ' own folder ' : ' ') + u.l.join(' ').slice(0, 130) : u.s ? 'exists, no list' : 'no'), 14, 0xffffff, true))
    }
    const picks = files.filter((f) => f.now === 'gone')
    const x = picks.length ? 40 : 100
    this.button(x, 456, 100, 'Page', 0x33333c, () => { this.at = (this.at + 1) % pages; this.show() })
    this.button(x + 108, 456, 124, 'Clean up', 0x7f1d1d, () => { this.clean(); this.n = { step: 'new' }; this.save(); this.at = 0; this.show() })
    if (picks.length) this.button(x + 240, 456, 112, 'Picture', 0x15803d, () => this.look(picks, 0))
  },

  /** Can an image be shown from a folder that turned out to be kept in memory? */
  look(picks, i) {
    if (i >= picks.length * 2) { this.save(); return this.show() }
    const f = picks[i >> 1], p = join(f.dir, 'zq' + this.n.id + i + Date.now().toString(36) + '.png'), src = i & 1 ? p : 'data://' + p
    this.clear()
    this.text(30, 40, W - 60, 60, f.dir + (i & 1 ? '\nplain name' : '\ndata://'), 20)
    try { write(p, picture()) } catch (e) { return this.look(picks, i + 1) }
    this.add(ui.widget.IMG, { x: (W - PW) / 2, y: 110, w: PW, h: PH, src })
    this.text(40, 310, W - 80, 40, 'Is there a yellow box?', 24)
    const answer = (a) => { drop(p); f.pic = (f.pic || '') + a; f.ms = (f.ms || '').replace(/ pic.*/, '') + ' pic ' + f.pic; this.later(1, () => this.look(picks, i + 1)) }
    this.button(W / 2 - 134, 370, 130, 'Yes', 0x15803d, () => answer('Y'))
    this.button(W / 2 + 4, 370, 130, 'No', 0x7f1d1d, () => answer('N'))
  },
  onDestroy() { for (const id of this.timers) clearTimeout(id); try { resetPageBrightTime() } catch (e) {} },
})
