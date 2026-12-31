/**
 * Phone side. Talks to Rect Studio on the computer, downloads finished clips and hands them to the watch.
 * The settings page cannot use the network, so it leaves commands in the settings storage and reads the answers there.
 */
import { BaseSideService, settingsLib } from '@zeppos/zml/base-side'

const get = (k) => { try { return settingsLib.getItem(k) || '' } catch (e) { return '' } }
const put = (k, v) => { try { settingsLib.setItem(k, typeof v === 'string' ? v : JSON.stringify(v)) } catch (e) {} }

AppSideService(BaseSideService({
  onInit() { this.busy = false },
  onRun() {},
  onDestroy() {},

  onSettingsChange({ key, newValue }) {
    if (key !== 'cmd' || !newValue) return
    let c
    try { c = JSON.parse(newValue) } catch (e) { return }
    if (c.do === 'list') this.refresh()
    else if (c.do === 'send') this.send(c)
  },

  base() {
    let b = String(get('studio')).trim().replace(/^"|"$/g, '').replace(/\/+$/, '')
    if (!b) throw new Error('Enter the address Rect Studio shows on your computer')
    if (!/^https?:\/\//.test(b)) b = 'http://' + b
    return b
  },

  async refresh() {
    put('status', 'Loading...')
    try {
      const r = await this.fetch({ url: this.base() + '/api/clips', method: 'GET', timeout: 10000 })
      const d = typeof r.body === 'string' ? JSON.parse(r.body) : r.body
      if (!d || !d.clips) throw new Error('That address is not Rect Studio')
      put('clips', d.clips.map((c) => ({ id: c.id, title: c.title, len: c.length, bytes: c.bytes, state: c.state })))
      put('status', '')
    } catch (e) { put('status', e.message && /address/.test(e.message) ? e.message : 'Rect Studio does not answer. Is it running, and is the phone on the same Wi-Fi?') }
  },

  async send({ id, title }) {
    if (this.busy) { put('status', 'One video at a time: still sending'); return }
    this.busy = true
    try {
      put('status', 'Phone: getting "' + title + '"')
      const name = 'r' + id + '.dcv', path = await this.fetchFile(this.base() + '/api/clips/' + id + '/file', name)
      let shown = -1
      await this.toWatch(path, { id, title }, (p) => { const n = Math.floor(p * 20) * 5; if (n !== shown) { shown = n; put('status', 'Sending "' + title + '" to the watch: ' + n + '%') } })
      put('status', '"' + title + '" is on the watch')
    } catch (e) { put('status', String((e && e.message) || e)) }
    this.busy = false
  },

  fetchFile(url, name) {
    return new Promise((ok, no) => {
      const task = this.download(url, { filePath: name, timeout: 120000 })
      if (!task) return no(new Error('The phone could not download the video'))
      const t = setTimeout(() => no(new Error('The download took too long')), 130000)
      task.onSuccess = (d) => { clearTimeout(t); ok((d && d.filePath) || 'data://download/' + name) }
      task.onFail = () => { clearTimeout(t); no(new Error('The phone could not download the video')) }
    })
  },
  toWatch(path, params, progress) {
    return new Promise((ok, no) => {
      // firmwares differ in how they hand out the outbox (seen by zeppos-zv)
      const tf = typeof transferFile !== 'undefined' ? transferFile : null
      const box = tf && (typeof tf.getOutbox === 'function' ? tf.getOutbox() : tf.outbox)
      const f = box ? box.enqueueFile(path, params) : this.sendFile(path, params)
      if (!f || !f.on) return no(new Error('Open Rect Player on the watch and try again'))
      let last = Date.now()
      const dog = setInterval(() => { if (Date.now() - last > 90000) { clearInterval(dog); no(new Error('The watch stopped answering. Open Rect Player on it and try again')) } }, 5000)
      f.on('progress', (e) => { last = Date.now(); const d = (e && e.data) || {}; if (d.fileSize) progress((d.loadedSize || 0) / d.fileSize) })
      f.on('change', (e) => {
        const s = e && e.data && e.data.readyState
        if (s === 'transferred') { clearInterval(dog); ok() } else if (s === 'error') { clearInterval(dog); no(new Error('The transfer failed. Open Rect Player on the watch and try again')) }
      })
    })
  },
}))
