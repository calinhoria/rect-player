/**
 * Phone side, inside the Zepp app. The watch asks: what should I have (sync), and give me this one (get). They come from the
 * Rect Player app of the same phone. The settings page shows how it goes.
 */
import { BaseSideService, settingsLib } from '@zeppos/zml/base-side'

const HOSTS = ['http://localhost:8790', 'http://127.0.0.1:8790'] // the server of apps/phone
const put = (k, v) => { try { settingsLib.setItem(k, typeof v === 'string' ? v : JSON.stringify(v)) } catch (e) {} }
const mb = (b) => (b / 1048576).toFixed(1), sec = (ms) => (ms / 1000).toFixed(ms < 10000 ? 1 : 0)
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms))
const speed = (b, ms) => Math.round(b / 1024 / Math.max(0.001, ms / 1000)) + ' KB/s'
const why = (e) => { try { return String((e && (e.message || (e.code !== undefined && 'code ' + e.code))) || (typeof e === 'object' ? JSON.stringify(e) : e)) } catch (x) { return 'unknown' } }

AppSideService(BaseSideService({
  onInit() { this.busy = false; this.host = '' },
  onRun() {},
  onDestroy() {},

  onRequest(req, res) {
    const what = req && req.do
    if (what === 'note') { this.tell(String(req.text)); return res(null, {}) }
    if (what === 'sync') return this.ask('/api/sync', { method: 'POST', body: JSON.stringify({ have: req.have || [], gone: req.gone || [] }) }).then((clips) => res(null, clips ? { ok: true, clips } : { ok: false, why: 'Open Rect Player on the phone' }))
    if (what !== 'get') return res(null, { ok: false })
    this.ask('/api/clips', { method: 'GET' }).then((clips) => {
      const c = clips && clips.filter((q) => q.id === req.id && q.state === 'ready')[0]
      if (this.busy) return res(null, { ok: false, why: 'Already sending' })
      if (!c) return res(null, { ok: false, why: clips ? 'It is gone' : 'Open Rect Player on the phone' })
      res(null, { ok: true })
      this.send(c).then((bad) => { try { this.call({ end: true, failed: bad, uid: c.uid }) } catch (e) {} })
    })
  },

  /** The list of videos, or null when the phone app does not answer. */
  async ask(path, o) {
    put('status', 'Looking for the Rect Player app...')
    const tried = []
    for (const host of HOSTS) {
      try {
        const r = await this.fetch({ url: host + path, ...o, timeout: 8000 })
        const d = typeof r.body === 'string' ? JSON.parse(r.body) : r.body
        if (!d || !d.clips) throw new Error('a strange answer')
        this.host = host
        const clips = d.clips.map((c) => ({ id: c.id, uid: c.uid, title: String(c.title).slice(0, 60), len: c.length, bytes: c.bytes, state: c.state, done: c.done }))
        put('status', '')
        return clips
      } catch (e) { tried.push(host.slice(7) + ': ' + why(e)) }
    }
    put('status', 'The Rect Player app on this phone does not answer. Open it once, then tap Sync on the watch.\n' + tried.join('\n'))
    return null
  },
  /** A line for the phone app, so that the numbers can be read there too. */
  async tell(t) { try { await this.fetch({ url: (this.host || HOSTS[0]) + '/report', method: 'POST', body: t, headers: { 'Content-Type': 'text/plain' }, timeout: 8000 }) } catch (e) {} },

  async send({ id, uid, title, bytes }) {
    if (this.busy) return true
    this.busy = true
    let step = 'Fetching it from the phone app', bad = false
    try {
      if (!this.host) this.host = HOSTS[0]
      put('status', step + '...')
      let t = Date.now(), first = 0, last = 0, longest = 0, sent = false, error
      const file = (await this.fetchFile(this.host + '/clips/' + id + '.dcv')).filePath // only Zepp knows where it lies
      const got = `Phone app to Zepp: ${mb(bytes)} MB in ${sec(Date.now() - t)} s`
      step = 'Sending it to the watch'
      // the line can break and come back
      for (let k = 1; k <= 3 && !sent; k++) {
        if (k > 1) { put('status', `${got}\nTrying again (${k} of 3)...`); await wait(3000); }
        put('status', got + '\nSending to the watch...')
        t = last = Date.now()
        first = longest = 0
        let shown = 0, base = 0, seen = 0
        try {
          await this.toWatch(file, { id, uid, title, bytes }, (done, all) => {
            const now = Date.now()
            if (!first) { first = now; base = done } else if (done > seen) longest = Math.max(longest, now - last)
            if (done > seen) last = now
            seen = done
            if (now - shown < 1000) return
            shown = now
            put('status', `${got}\nTo the watch: ${mb(done)} of ${mb(all)} MB${now > first + 2000 ? ', ' + speed(done - base, now - first) : ''}`)
          })
          sent = true
        } catch (e) { error = e; this.tell(`Try ${k} failed after ${sec(Date.now() - t)} s: ${why(e)}`) }
      }
      if (!sent) throw error
      const ms = Date.now() - t, sum = `To the watch: ${mb(bytes)} MB in ${sec(ms)} s, ${speed(bytes, ms)}, longest pause ${sec(Math.max(longest, first ? Date.now() - last : 0))} s`
      put('status', got + '\n' + sum + '\nIt is on the watch.')
      this.tell(sum)
      if (uid) { try { await this.fetch({ url: this.host + '/api/has', method: 'POST', body: String(uid), headers: { 'Content-Type': 'text/plain' }, timeout: 8000 }) } catch (e) {} }
    } catch (e) { put('status', step + ' failed: ' + why(e)); this.tell(step + ' failed: ' + why(e)); bad = true }
    this.busy = false
    return bad
  },

  fetchFile(url) {
    return new Promise((ok, no) => {
      const task = this.download(url, { timeout: 120000 })
      if (!task) return no(new Error('Zepp could not start the download'))
      const t = setTimeout(() => no(new Error('it took longer than two minutes')), 130000)
      task.onSuccess = (d) => {
        clearTimeout(t)
        if (d && d.statusCode && d.statusCode >= 400) return no(new Error('answer ' + d.statusCode))
        if (!d || !d.filePath) return no(new Error('Zepp does not say where it saved it'))
        ok(d)
      }
      task.onFail = (e) => { clearTimeout(t); no(new Error('Zepp could not download it, ' + why(e))) }
    })
  },
  toWatch(path, params, progress) {
    return new Promise((ok, no) => {
      // firmwares differ in how they hand out the outbox (seen by zeppos-zv)
      const tf = typeof transferFile !== 'undefined' ? transferFile : null
      const box = tf && (typeof tf.getOutbox === 'function' ? tf.getOutbox() : tf.outbox)
      const f = box ? box.enqueueFile(path, params) : this.sendFile(path, params)
      if (!f || !f.on) return no(new Error('open Rect Player on the watch and try again'))
      let last = Date.now()
      const dog = setInterval(() => { if (Date.now() - last > 90000) { clearInterval(dog); no(new Error('the watch was silent for 90 seconds. Open Rect Player on it and try again')) } }, 5000)
      f.on('progress', (e) => { last = Date.now(); const d = (e && e.data) || {}; if (d.fileSize) progress(d.loadedSize || 0, d.fileSize) })
      f.on('change', (e) => {
        last = Date.now()
        const s = e && e.data && e.data.readyState
        if (s === 'transferred') { clearInterval(dog); ok() } else if (s === 'error') { clearInterval(dog); no(new Error('the transfer broke off ' + JSON.stringify(e.data).slice(0, 200))) }
      })
    })
  },
}))
