/**
 * Sound of a clip. The lifecycle rules (one player per process, stop always with release, no calls from inside its own
 * events) are the ones ARTEMIY-FCC/zeppos-zv found on a real Balance 2.
 */
import { create, id } from '@zos/media'

let player = null, busy = false, job = null, timer = null

function ensure() {
  if (player) return player
  try { player = create(id.PLAYER) } catch (e) { player = null }
  if (!player) return null
  player.addEventListener(player.event.PREPARE, (ok) => { if (job && !job.ready) job.ready = ok === false ? -1 : 1 })
  return player
}
function letGo() {
  if (timer) clearTimeout(timer)
  timer = null
  job = null
  if (!busy || !player) return
  busy = false
  try { player.stop() } catch (e) {}
  try { player.release() } catch (e) {}
}

/** Play a file (data://...). started(ok) comes when sound runs, or with false if it cannot. */
export function playAudio(file, started) {
  letGo()
  const p = ensure()
  if (!p) return started(false)
  const me = job = { ready: 0, at: Date.now() }
  try {
    p.setSource(p.source.FILE, { file })
    busy = true
    p.prepare()
  } catch (e) { letGo(); return started(false) }
  const poll = () => {
    timer = null
    if (job !== me) return
    if (me.ready === 1) {
      try { p.start() } catch (e) { letGo(); return started(false) }
      return started(true)
    }
    if (me.ready === -1 || Date.now() - me.at > 2500) { letGo(); return started(false) }
    timer = setTimeout(poll, 10)
  }
  timer = setTimeout(poll, 10)
}
/** The watch's own volume, 0 to 100; -1 when it does not say. */
export function getVolume() {
  try { const v = ensure().getVolume(); return v >= 0 && v <= 100 ? Math.round(v) : -1 } catch (e) { return -1 }
}
export function setVolume(v) { try { return ensure().setVolume(v) !== false } catch (e) { return false } }

export function stopAudio() { letGo() }
export function releaseAudio() { letGo() }
