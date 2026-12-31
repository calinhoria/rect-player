/**
 * Clip player. The film is painted on a canvas: it keeps its picture, and every new one only paints rectangles over it.
 *
 * - The clock is the sound (or the start time without sound): picture k belongs to k / fps. When the watch is late, the
 *   rectangles of the missed pictures are drawn in one turn, because the next ones build on them; such pictures count as skipped.
 *   Too far behind, the player waits for the next scene and goes on there. The sound never waits.
 * - Two canvases: the ready picture the next scene starts from is drawn on the one beside the screen while this one still
 *   plays; at the cut they change places.
 * - The watch draws pictures from files only. Each start picture is copied out of the clip once, a scene ahead and a few
 *   kilobytes a turn; it stays for the next time. Otherwise playing writes nothing.
 * - A jump goes to the start of the nearest scene (8 seconds long at most). Pause and go on need no jump: the picture stays.
 */
import { HEAD, LOAD, headerSize, mapping, paint, parseHeader, sceneOf } from './dcv'
import * as fsx from './fsx'

export const DIR = 'fr' // the sound; versions before this one kept pictures in fr0 to fr99
export const FOLDERS = 100
const PICTURES = 'sp', FOLDS = 16 // start pictures: sp0 to sp15, <clip>_<scene>.png
const CHUNK = 32768 // file bytes read at once
const PIECE = 4096 // bytes of a start picture copied in one turn
const LOST = 1.5 // seconds behind after which the next scene is waited for

/** Remove the start pictures of a clip, or of all clips but one. */
export function forget(id, others) {
  let n = 0
  for (let i = 0; i < FOLDS; i++) for (const f of fsx.list(PICTURES + i)) {
    const g = f.replace(/^.*\//, '')
    if ((g.indexOf(id + '_') === 0) !== !!others && fsx.remove(PICTURES + i + '/' + g)) n++
  }
  if (!others) for (const f of fsx.list(DIR)) { const g = f.replace(/^.*\//, ''); if (g.indexOf(id + '_') === 0) fsx.remove(DIR + '/' + g) }
  return n
}

/** audio: { play(file, started), stop() }. events: phase(name), time(seconds), error(text). */
export function createPlayer(audio, events, now = () => Date.now()) {
  let file = null, v = null, id = '', timer = null, gen = 0
  let phase = 'idle' // idle | buffer | sound | play | pause | done | error
  let stage = null, front = null, back = null, map = null, silent = false
  let k = -1, scene = 0, ready = -1 // picture on the screen, its scene, scene whose start picture lies on the other canvas
  let colors = new Int32Array(256), nextColors = new Int32Array(256)
  let opened = 0 // seconds: where a clip just opened starts
  let t0 = 0, held = 0, lost = -1 // lost: the scene that is waited for
  let buf = null, words = null, from = 0, to = 0
  let job = null, asked = -1 // start picture being copied: { s, copy }, and the last scene prepare() was called for
  let sound = null // sound being copied: { copy, name, len }
  let turn = 0, drawMs = 0, turnMs = 0, drawn = 0, turns = 0
  const stat = { shown: 0, skipped: 0, longest: 0, jumps: 0, copied: 0 }

  const say = (p) => events.phase && events.phase(phase, p || 0)
  const wake = (ms) => { if (timer) clearTimeout(timer); timer = setTimeout(tick, ms > 0 ? ms : 0) }
  const stop = () => { if (timer) clearTimeout(timer); timer = null }
  const first = (s) => (s < v.scenes ? v.table[s * 6] : v.n)

  /** Index in `words` of picture i. */
  function at(i) {
    const a = v.offs[i], e = v.offs[i + 1]
    if (a < from || e > to) {
      from = a; to = Math.min(a + buf.byteLength, v.offs[v.n])
      file.read(buf, a, to - a)
    }
    return (a - from) >> 1
  }

  // ── start pictures ──
  const place = (s) => { const t = s * 6 + (stage.side ? 4 : 2); return { path: PICTURES + (s % FOLDS) + '/' + id + '_' + s + (stage.side ? 't' : '') + '.png', at: v.table[t], len: v.table[t + 1] } }
  /** Something that needs storage: without room the pictures of other clips go, then it is tried once more. */
  function withRoom(f) { try { return f() } catch (e) { if (!forget(id, true)) throw e; return f() } }
  /** Start copying the picture of scene s, unless it is there. */
  function prepare(s) {
    if (job && job.s !== s) { job.copy.cancel(); job = null }
    asked = s
    if (job || s >= v.scenes) return
    const p = place(s)
    if (fsx.size(p.path) === p.len) return
    job = { s, copy: withRoom(() => fsx.copier(file, p.at, p.len, p.path)) }
    stat.copied++
  }
  /** Copy one piece; all: the rest. */
  function copyOn(all) {
    if (!job) return
    try { while (job.copy.step(PIECE) && all); if (job.copy.done) job = null } catch (e) { // no room in the middle of it: from the start
      const s = job.s
      job = null
      if (!forget(id, true)) throw e
      prepare(s)
      if (all) copyOn(true)
    }
  }
  /** Draw the start picture of scene s on the other canvas. */
  function load(s) {
    prepare(s); copyOn(true)
    file.read(nextColors.buffer, v.table[s * 6 + 1], 1024)
    const b = stage.box
    back.drawImage({ x: b.x, y: b.y, w: b.w, h: b.h, image: 'data://' + place(s).path })
    ready = s
  }
  function cut(s) {
    if (ready !== s) load(s)
    const c = front, q = colors
    front = back; back = c; colors = nextColors; nextColors = q
    scene = s; ready = -1
    stage.show(front); stage.hide(back)
  }
  /** Everything of picture i that has to be drawn. */
  function draw(i) {
    if (i === first(scene + 1)) cut(scene + 1)
    const q = at(i), a = words[q]
    paint(front, words, q + 1, a & ~LOAD, colors, map)
    k = i
    if (a & LOAD) load(scene + 1)
    return a & ~LOAD
  }

  /** Show scene s from its start. */
  function enter(s) {
    ready = -2 // the canvases hold nothing of use
    load(s)
    cut(s)
    draw(first(s))
    prepare(s + 1); copyOn(true) // before the sound starts there is time
  }
  function fail(e) {
    phase = 'error'
    stop()
    audio.stop()
    say()
    if (events.error) events.error(String((e && e.message) || e))
  }
  function tick() { timer = null; try { run() } catch (e) { fail(e) } }

  /** Sound from picture k on, then the pictures. */
  function begin() {
    const g = gen, start = k / v.fps
    const go = () => {
      if (g !== gen || phase !== 'sound') return
      phase = 'play'
      t0 = now() - start * 1000
      turn = 0
      stat.last = 0
      say()
      wake(0)
    }
    phase = 'sound'
    if (!v.audioLen || silent) return go()
    // the media player cannot seek, but every mp3 frame stands alone: the file starts at the wanted moment
    const f = Math.max(0, Math.min(Math.floor((start * 1e6) / v.audioFrameUs), Math.floor(v.audioLen / v.audioFrame) - 1)), skip = f * v.audioFrame
    if (v.audioLen - skip < v.audioFrame * 8) return go()
    const whole = DIR + '/' + id + '_0.mp3', name = DIR + '/' + id + '_' + f + '.mp3'
    if (fsx.size(name) !== v.audioLen - skip) { // the whole sound of this clip stays, the rest makes room
      for (const o of fsx.list(DIR)) { const p = DIR + '/' + o.replace(/^.*\//, ''); if (p.slice(-4) === '.mp3' && p !== whole) fsx.remove(p) }
      phase = 'buffer'
      sound = { len: v.audioLen - skip, left: v.audioLen - skip, again: true, open: () => fsx.copier(file, v.audioAt + skip, v.audioLen - skip, name) }
      sound.copy = withRoom(sound.open)
      return wake(1)
    }
    audio.play('data://' + name, (ok) => { if (g === gen) { if (!ok) silent = true; go() } })
  }

  function run() {
    if (phase === 'buffer') {
      if (!sound) return begin()
      try { sound.copy.step(65536) } catch (e) { // no room: once more without the pictures of other clips
        if (!sound.again || !forget(id, true)) throw e
        sound.again = false; sound.left = sound.len; sound.copy = sound.open()
        return wake(1)
      }
      if (sound.copy.done) { sound = null; return begin() }
      sound.left -= 65536
      say(1 - sound.left / sound.len)
      return wake(1)
    }
    if (phase !== 'play') return
    const t = now(), ms = 1000 / v.fps
    if (turn) { // drawing and the screen, until we got the next turn
      turnMs += (t - turn - turnMs) * Math.max(0.05, 1 / ++turns)
      turn = 0
    }
    const due = Math.floor((t - t0) / ms + 0.001)
    if (due >= v.n) {
      phase = 'done'
      audio.stop()
      if (events.time) events.time(v.n / v.fps)
      return say()
    }
    if (due <= k) {
      if (t0 + (k + 1) * ms - t > 4) copyOn()
      return wake(Math.ceil(t0 + (k + 1) * ms - now()))
    }
    if (due - k > LOST * v.fps && (lost < 0 || due > first(lost) + LOST * v.fps)) {
      const s = sceneOf(v, Math.min(v.n - 1, due + Math.ceil(v.fps * 0.3))) + 1 // time to get its picture
      if (s < v.scenes) { lost = s; stat.jumps++ }
    }
    if (lost >= 0) {
      if (ready !== lost) load(lost)
      const wait = t0 + first(lost) * ms - now()
      if (wait > 2) { if (events.time) events.time(due / v.fps); return wake(wait) }
      stat.skipped += first(lost) - k - 1
      k = first(lost) - 1
      cut(lost)
      lost = -1
      return wake(0)
    }
    const a = now()
    if (stat.last) stat.longest = Math.max(stat.longest, a - stat.last)
    stat.last = turn = a
    stat.skipped += due - k - 1
    let n = 0
    while (k < due) n += draw(k + 1)
    drawn += (n - drawn) * 0.05
    if (ready === scene + 1 && asked !== scene + 2) prepare(scene + 2)
    else if (n && due - Math.floor((now() - t0) / ms) === 0) copyOn()
    drawMs += (now() - a - drawMs) * Math.max(0.05, 1 / (stat.shown + 1))
    stat.shown++
    if (events.time) events.time(k / v.fps)
    wake(1)
  }

  const position = () => (!v ? 0 : phase === 'play' ? Math.min(v.n / v.fps, Math.max(0, (now() - t0) / 1000)) : phase === 'pause' ? held : phase === 'done' ? v.n / v.fps : Math.max(0, k) / v.fps)
  /** Leave a copy that is under way. */
  function quit() { if (job) job.copy.cancel(); if (sound) sound.copy.cancel(); job = sound = null; asked = -1 }
  /** From the start of scene s; still: keep this phase, only the picture is wanted. */
  function goTo(s, still) {
    gen++
    stop()
    audio.stop()
    lost = -1
    quit()
    try {
      enter(s)
      held = k / v.fps
      phase = still || 'buffer'
      say()
      if (!still) wake(20)
    } catch (e) { fail(e) }
  }

  return {
    stat,
    /** Open a .dcv file; it starts when view() has told where to draw, with the scene that holds second sec. */
    load(name, asset, key, sec) {
      this.unload()
      file = fsx.open(name, asset)
      if (!file) throw new Error('File not found')
      const n = headerSize(new Uint8Array(file.read(new ArrayBuffer(HEAD), 0, HEAD)))
      v = parseHeader(file.read(new ArrayBuffer((n + 3) & ~3), 0, n))
      id = key
      opened = sec || 0
      fsx.mkdir(DIR)
      for (let i = 0; i < FOLDS; i++) fsx.mkdir(PICTURES + i)
      buf = new ArrayBuffer(Math.max(CHUNK, (v.maxFrame + 3) & ~3)); words = new Uint16Array(buf)
      from = to = 0; k = -1; scene = 0; ready = lost = -1; silent = false; stage = null
      drawMs = turnMs = drawn = turns = 0
      stat.shown = stat.skipped = stat.longest = stat.jumps = stat.copied = stat.last = 0
      return { duration: v.n / v.fps, w: v.w, h: v.h } // w : h is the shape of the picture
    },
    /**
     * Where to draw: { canvases: [a, b], show(c), hide(c), w, h (of a canvas), box: { x, y, w, h } (of the picture on it), side }.
     * An open clip goes on from the start of the scene it is in, a paused one stays paused.
     */
    view(next) {
      quit()
      const fresh = !stage, still = !fresh && (phase === 'pause' || phase === 'done') ? 'pause' : ''
      const s = sceneOf(v, Math.min(v.n - 1, Math.floor((fresh ? opened : position()) * v.fps + 0.01)))
      stage = next
      front = next.canvases[0]; back = next.canvases[1]
      map = mapping({ ...next.box, side: next.side }, next.w, next.h)
      if (phase !== 'error') goTo(s, still)
    },
    pause() {
      if (phase !== 'play' && phase !== 'buffer' && phase !== 'sound') return
      gen++
      stop()
      audio.stop()
      quit()
      const at = position()
      held = Math.max(0, k) / v.fps
      phase = 'pause'
      if (lost >= 0) goTo(sceneOf(v, Math.min(v.n - 1, Math.floor(at * v.fps))), 'pause'); else say()
    },
    resume() {
      silent = false // the sound gets another try
      if (phase === 'pause') { phase = 'buffer'; say(); wake(0) } else if (phase === 'done') goTo(0)
    },
    seek(sec) {
      if (!v || !stage || phase === 'error') return
      silent = false
      const i = Math.max(0, Math.min(v.n - 1, Math.round(sec * v.fps))), s = sceneOf(v, i)
      goTo(s + 1 < v.scenes && first(s + 1) - i < i - first(s) ? s + 1 : s)
    },
    unload() {
      gen++
      stop()
      audio.stop()
      quit()
      if (file) file.close()
      file = v = null
      phase = 'idle'
    },
    get phase() { return phase },
    get position() { return position() },
    get info() { return v ? { fps: v.fps, drawMs, turnMs, drawn, silent, k, scene, scenes: v.scenes } : null },
  }
}
