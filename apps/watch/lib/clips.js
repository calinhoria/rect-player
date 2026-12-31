// The clips on the watch: files received from the phone and the ones built into the app.
import { HEAD, MAGIC, OLD, rate } from './dcv'
import { BUNDLED } from './bundled'
import * as fsx from './fsx'
import { LABELS } from './label'
import { recall } from './notes'
import { forgetPlace } from './places'
import { forget } from './player'

const THUMBS = 'th'

function utf8(b) {
  let s = ''
  for (let i = 0; i < b.length;) {
    const c = b[i++]
    if (c < 128) s += String.fromCharCode(c)
    else if (c < 224) s += String.fromCharCode(((c & 31) << 6) | (b[i++] & 63))
    else if (c < 240) s += String.fromCharCode(((c & 15) << 12) | ((b[i++] & 63) << 6) | (b[i++] & 63))
    else { i += 3; s += ' ' } // emoji: the watch font has none
  }
  return s
}

function describe(path, asset, bytes) {
  const f = fsx.open(path, asset)
  if (!f) return null
  try {
    const h = new Uint32Array(f.read(new ArrayBuffer(HEAD), 0, HEAD)), h16 = new Uint16Array(h.buffer)
    if (h[0] !== MAGIC && h[0] !== OLD) return null
    const file = path.replace(/^.*\//, ''), end = h[14] + h[15]
    if (bytes && bytes < end) return null // still arriving
    const id = file.replace(/\.[a-z]{2,4}$/, '').replace(/[^A-Za-z0-9]/g, '').slice(-16) + end.toString(36)
    const fps = rate(h16), c = { path, asset, file, id, bytes: end, duration: h[3] / fps, fps, w: h16[18], h: h16[19], title: file, uid: h[11], thumb: '', old: h[0] === OLD } // old: made for an earlier player, can only be deleted
    if (h[15]) c.title = utf8(new Uint8Array(f.read(new ArrayBuffer(h[15]), h[14], h[15])))
    if (h[13]) {
      const t = THUMBS + '/' + id + '.png'
      try { // without room for it the clip still has to be in the list, or nobody could delete it
        if (fsx.size(t) !== h[13]) fsx.copyPart(f, h[12], h[13], t)
        c.thumb = 'data://' + t
      } catch (e) { console.log('rect: no thumbnail: ' + e) }
    }
    return c
  } catch (e) { console.log('rect: ' + path + ' ' + e); return null } finally { f.close() }
}

/** How much of a file under way is there, for firmwares that do not say it: the largest that is no whole clip yet. */
export const partly = () => fsx.list('download').reduce((n, f) => { const p = 'download/' + f.replace(/^.*\//, ''), z = fsx.size(p); return z > n && !describe(p, false, z) ? z : n }, 0)

export function listClips() {
  fsx.mkdir(THUMBS)
  const out = [], names = recall('names', {}) // given on the phone after the clip was sent
  for (const name of fsx.list('download')) { // any name: a phone may give a file one of its own; describe() knows a clip by its first bytes
    const path = 'download/' + name.replace(/^.*\//, ''), c = describe(path, false, fsx.size(path))
    if (!c) continue
    if (names[c.uid]) c.title = names[c.uid]
    // sent twice: one of them is enough
    if (out.some((o) => (o.uid && o.uid === c.uid) || o.title === c.title && o.bytes === c.bytes && o.duration === c.duration)) deleteClip(c); else out.push(c)
  }
  for (const name of BUNDLED) { const c = describe(name, true, 0); if (c) out.push(c) }
  return out
}
export function deleteClip(c) {
  fsx.remove(c.path)
  for (const f of fsx.list(LABELS)) if (f.replace(/^.*\//, '').indexOf('t' + c.id + '_') === 0) fsx.remove(LABELS + '/' + f.replace(/^.*\//, ''))
  forget(c.id)
  forgetPlace(c.id)
  if (c.thumb) fsx.remove(c.thumb.replace('data://', ''))
}
export const clock = (s) => Math.floor(s / 60) + ':' + ('0' + Math.floor(s % 60)).slice(-2)
export const megabytes = (b) => (b / 1048576).toFixed(1) + ' MB'
