/**
 * Clip player. One picture file per video frame, always shown at its own time.
 *
 * Stability rules:
 * - the clock is the sound (or the start time without sound): frame k belongs to k / fps, never "as soon as possible";
 * - pictures are made ahead, into a sliding window, and a picture is only made when the next one is not due before it is done;
 * - a small set of files (the reserve and SPARE more) goes round: the oldest is renamed and written over. On the Bip Max that
 *   takes 11 to 12 ms, a delete and a new file 17 to 21. The new name is needed: the watch goes on showing the old picture of
 *   a name it knows. Renaming gets slower the more files a folder holds, so they lie in a few small folders, and a file
 *   stays in its folder;
 * - before starting, the player measures what a frame costs on this watch and picks a rate it can hold: every frame, or
 *   steadily every second / third one. Every frame is still decoded (the next ones build on it), but the skipped ones
 *   are not written or shown;
 * - during playback the reserve of ready pictures tells the truth: when it melts, or pictures keep coming late, the player
 *   goes one rate down before anything is missed. If it still falls behind it catches up without writing. The sound never waits.
 */
import { createDecoder, headerSize, parseHeader, HEAD } from './dcv'
import * as fsx from './fsx'

export const DIR = 'fr'
export const FOLDERS = 100 // earlier versions used fr0 to fr99: what they left is removed
const GROUPS = 3 // folders in use
const AHEAD_S = 2 // seconds of pictures ahead
const SPARE = 10 // files more than the reserve needs
const CHUNK = 32768 // file bytes read at once
const MAX_STEP = 4
const SWAP_MS = 10 // guess for showing a picture, only until it is measured

/**
 * show(src): put a picture on the screen. audio: { play(file, started), stop() }.
 * events: phase(name, progress), time(seconds), end().
 */
export function createPlayer(show, audio, events, now = () => Date.now(), native = () => false, full = 30e6) { // full: bytes of pictures at most, for a watch that cannot rename
  let file = null, v = null, dec = null, timer = null, gen = 0
  let clip = 0
  let phase = 'idle' // idle | buffer | sound | play | pause | done | error
  let names = null // Int32Array: number of the picture to show for frame i, -1 = not made
  let seq = 0, gone = 0, floor = 0, delMs = 0, tag = now().toString(36) // pictures written so far, removed so far (always the oldest)
  let next = 0 // next frame to decode
  let target = 0 // frame the playback (re)starts from
  let t0 = 0, held = 0, shown = -1, last = -1 // last = number of the newest written picture
  let step = 1, decMs = 0, outMs = 0, measured = 0, written = 0, ahead = 0, silent = false
  let turned = false, pauseAs = '', asked = 0, swapMs = 0, swaps = 0, sample = 0, swapKind = 0, swapLen = 1 // asked = when the last picture was handed to the screen
  let buf = null, words = null, bufAt = 0, bufEnd = 0
  const stat = { shown: 0, late: 0, missed: 0, maxLate: 0 }

  fsx.mkdir(DIR)
  for (let i = 0; i < GROUPS; i++) fsx.mkdir(DIR + i)
  const folder = (q) => DIR + (q % GROUPS)
  /** Files that go round; a multiple of GROUPS, so that the oldest one lies in the folder of the new one. */
  const pool = () => Math.ceil((ahead + SPARE) / GROUPS) * GROUPS
  const path = (q) => folder(q) + '/' + tag + '_' + q + '.png'
  const made = (i) => (names[i] >= gone ? names[i] : -1) // -1 also when removed since
  const say = (p) => events.phase && events.phase(phase, p || 0)
  const wake = (ms) => { if (timer) clearTimeout(timer); timer = setTimeout(tick, ms > 0 ? ms : 0) }
  const frameMs = () => 1000 / v.fps

  function frameAt(i) { // index of the frame's first word in `words`
    const a = v.offs[i], e = v.offs[i + 1]
    if (a < bufAt || e > bufEnd) {
      bufAt = a
      bufEnd = Math.min(a + buf.byteLength, v.offs[v.n])
      file.read(buf, a, bufEnd - a)
    }
    return (a - bufAt) >> 1
  }

  /** Decode the next frame and write its picture. half: only one of the two, whichever is next: short gaps are of use too. */
  function make(write, half) {
    const i = next
    if (!decoded) {
      const a = now()
      // an unchanged picture needs no file, unless the change before it was skipped
      if (dec.decode(words, frameAt(i))) dirty = true
      // key frames cost several times more and are rare: they say nothing about the rate
      if (v.segStart.indexOf(i) < 0) decMs += (now() - a - decMs) * Math.max(0.1, 1 / ++measured)
      decoded = true
      if (half && write && dirty && i % step === 0) return
    }
    if (write && dirty && i % step === 0) {
      const a = now(), over = canRename && seq - gone >= pool() && free()
      if (!over && (seq - gone) * dec.fileLen > full) clean()
      if (!over || !writeOver(path(seq))) withRoom(() => fsx.write(path(seq), dec.buffer, dec.fileAt, dec.fileLen))
      dirty = false
      last = seq++
      outMs += (now() - a - outMs) * Math.max(0.1, 1 / ++written)
    }
    names[i] = last
    decoded = false
    next++
  }
  let decoded = false // is frame `next` in the decoder already, but not yet written?
  let dirty = true, slowed = -1e9, lateness = 0, reserve = 1e9, raised = -1e9, filled = -1e9, patience = 2000

  let canRename = true, sizeFrom = 0, sizeNow = 0, renMs = 0 // pictures from number sizeFrom on have the length sizeNow
  const free = () => gone < Math.max(shown - 1, floor) // the picture on the screen and the one before stay
  /** Rename the oldest picture and write over it. */
  function writeOver(name) {
    const a = now(), same = gone >= sizeFrom
    if (!fsx.rename(path(gone), name)) { canRename = false; clean(); return false }
    gone++
    renMs = renMs ? renMs * 0.9 + (now() - a) * 0.1 : now() - a
    try { fsx.write(name, dec.buffer, dec.fileAt, dec.fileLen, same); return true } catch (e) { return false }
  }
  function newSize() { if (dec.fileLen !== sizeNow) { sizeNow = dec.fileLen; sizeFrom = seq } }

  // files of earlier runs, removed when there is time or no room left
  let old = [], oldDir = DIR, oldAt = -1
  /** Remove one of them. looks: how many folders to look into at most. False when nothing was removed. */
  function sweep(looks) {
    for (;;) {
      while (old.length) {
        const f = old.pop()
        if (f.indexOf(tag) !== 0) return fsx.remove(oldDir + '/' + f)
      }
      if (oldAt >= FOLDERS || looks-- <= 0) return false
      oldDir = oldAt < 0 ? DIR : DIR + oldAt
      if (oldAt++ < FOLDERS) old = fsx.list(oldDir).map((f) => f.replace(/^.*\//, ''))
    }
  }
  /** Do something that needs storage; when there is none, make some and try again until nothing is left to remove. */
  function withRoom(f) {
    for (;;) {
      try { return f() } catch (e) {
        let n = 0
        for (let k = 0; k < 20; k++) n += (clean() ? 1 : 0) + (sweep(FOLDERS + 2) ? 1 : 0)
        if (!n) throw e
      }
    }
  }

  /** Remove one picture that is no longer wanted. */
  function clean() {
    if (!free()) return false
    const a = now()
    fsx.remove(path(gone++))
    delMs = delMs ? delMs * 0.9 + (now() - a) * 0.1 : now() - a
    return true
  }

  function restart(frame) { // decoding has to begin at a key frame
    floor = seq // what was made for the old place can go
    let s = 0
    for (let i = 0; i < v.segs; i++) if (v.segStart[i] <= frame) s = v.segStart[i]
    names.fill(-1)
    next = s
    decoded = false
    last = -1
    dirty = true
  }

  /** Part of the time that is needed when every s-th picture is shown. */
  const cost = (s) => (decMs * s + outMs + (swaps > 20 ? swapMs : SWAP_MS)) / (frameMs() * s)
  /** Smallest step this watch holds. */
  function pickStep() {
    // some over is allowed: scenes differ, two seconds of reserve carry it, and when they melt it was really too much
    for (let s = 1; s < MAX_STEP; s++) if (cost(s) < (swaps > 20 ? 1.15 : 0.88)) return s
    return MAX_STEP
  }
  const need = () => Math.min(v.n, target + ahead)

  function begin() {
    const g = gen
    const at = target / v.fps
    const go = () => {
      if (g !== gen || phase !== 'sound') return
      phase = 'play'
      t0 = now() - at * 1000
      say()
      wake(0)
    }
    phase = 'sound'
    asked = 0 // copying the sound is not the screen's time
    if (!v.audioLen || silent) return go()
    // the sound file starts at the wanted moment: the media player cannot seek, but every mp3 frame stands alone
    const k = Math.min(Math.floor((at * 1e6) / v.audioFrameUs), Math.floor(v.audioLen / v.audioFrame) - 1), from = Math.max(0, k) * v.audioFrame
    const name = DIR + '/' + tag + clip + '_' + Math.max(0, k) + '.mp3'
    if (v.audioLen - from < v.audioFrame * 8) return go()
    if (fsx.size(name) !== v.audioLen - from) {
      for (const f of fsx.list(DIR)) if (f.slice(-4) === '.mp3') fsx.remove(DIR + '/' + f)
      withRoom(() => fsx.copyPart(file, v.audioAt + from, v.audioLen - from, name))
    }
    audio.play('data://' + name, (ok) => { if (g === gen) { if (!ok) silent = true; go() } })
  }

  function fail(e) {
    phase = 'error'
    audio.stop()
    say()
    if (events.error) events.error(String((e && e.message) || e))
  }

  function tick() {
    timer = null
    if (asked) { // the screen draws between our turns: this is how long it kept us waiting
      const c = now() - asked
      swapMs = swaps++ ? swapMs * 0.85 + c * 0.15 : c
      asked = 0
    }
    try { run() } catch (e) { fail(e) }
  }
  function run() {
    if (phase === 'buffer') {
      const until = now() + 40, end = need()
      while (next < end && now() < until) make(next >= target)
      if (measured > 20 && next > target + 4) {
        const s = pickStep()
        if (s > step) step = s
      }
      if (shown < 0 && next > target && made(target) >= 0) {
        present(target)
        if (pauseAs) { // it was not playing: only the picture was wanted
          phase = pauseAs
          pauseAs = ''
          asked = 0 // nor is a pause
          held = phase === 'done' ? 0 : target / v.fps
          return say()
        }
      }
      if (next >= end) return begin()
      say(Math.max(0, (next - target) / (end - target)))
      return wake(2)
    }
    if (phase !== 'play') return
    let t = now() - t0
    let cur = Math.floor((t + 1) / frameMs())
    if (cur >= v.n) {
      phase = 'done'
      held = 0
      audio.stop()
      if (events.time) events.time(v.n / v.fps)
      say()
      if (events.end) events.end()
      return
    }
    present(cur)
    if (events.time) events.time(cur / v.fps)
    if (asked) return wake(0) // this one is measured
    if (swaps === 21) { // now the screen's part is known too: take the right rate while the reserve is still full
      swaps++
      const s = pickStep()
      if (s > step) { step = s; slowed = now() }
    }
    if (step < MAX_STEP && now() - slowed > 1000 && ((next < v.n && next - cur < Math.min(ahead * 0.4, reserve)) || lateness > 5)) {
      step++
      // it was tried and did not hold: wait longer before the next try
      if (now() - raised < 10000) patience = Math.min(60000, patience * 2)
      slowed = now()
      reserve = next - cur - 2 // a further step only if it goes on melting
      lateness = 0
    }
    // back to the higher rate once the reserve has been full for a while and the numbers allow it
    if (next < v.n && next - cur < ahead * 0.85) filled = now()
    if (step > 1 && now() - Math.max(slowed, raised, filled) > patience && cost(step - 1) < 1.03) {
      step--
      raised = now()
      reserve = 1e9
      lateness = 0
    }
    // spend the time to the next picture on the coming ones
    const slot = Math.floor(cur / step) * step + step
    const due = t0 + slot * frameMs()
    const limit = Math.min(v.n, cur + ahead)
    while (next < limit) {
      const behind = next <= cur
      const left = due - now(), need = (decoded ? outMs : decMs) + (next - cur < ahead * 0.9 ? -5 : 2) // 5 ms late is not seen, an empty reserve is
      if (!behind && left < need && next - cur > step) break
      make(!behind, true)
      if (now() >= due) break
    }
    // time to spare: tidy up
    while (next >= limit && due - now() > 10) if (!(seq - gone > pool() && clean()) && !sweep(1)) break
    wake(due - now())
  }

  function present(i) {
    const slot = i - (i % step)
    if (i >= next) { stat.missed++; return }
    const k = made(slot) >= 0 ? made(slot) : made(i)
    if (k < 0) { stat.missed++; return }
    if (k === shown) return
    shown = k
    const late = now() - t0 - slot * frameMs()
    // what the screen takes: the first pictures, then every eighth, because waiting for it costs time
    asked = swaps <= 20 || ++sample % 8 === 0 ? now() : 0
    show('data://' + path(k))
    if (phase === 'play') {
      stat.shown++
      const bad = late > frameMs() * 0.5
      if (bad) stat.late++
      lateness = lateness * 0.9 + (bad ? 1 : 0)
      if (late > stat.maxLate) stat.maxLate = late
    }
  }

  function buffer(frame) {
    gen++
    asked = 0
    pauseAs = ''
    audio.stop()
    target = Math.max(0, Math.min(v.n - 1, frame))
    shown = -1
    lateness = 0
    reserve = 1e9
    step = measured > 20 ? pickStep() : 1
    target -= target % step
    phase = 'buffer'
    // is everything from here to the decoder already there?
    const have = made(target) >= 0 && target < next
    if (!have) restart(target)
    say()
    wake(0)
  }

  const position = () => (phase === 'play' ? Math.min(v.n / v.fps, Math.max(0, (now() - t0) / 1000)) : phase === 'pause' ? held : phase === 'done' ? v.n / v.fps : target / (v ? v.fps : 1))

  return {
    stat,
    /** Open a .dcv file and start. */
    load(name, asset) {
      this.unload()
      file = fsx.open(name, asset)
      if (!file) throw new Error('File not found')
      const h = new Uint8Array(file.read(new ArrayBuffer(HEAD), 0, HEAD))
      const n = headerSize(h)
      v = parseHeader(file.read(new ArrayBuffer((n + 3) & ~3), 0, n))
      dec = createDecoder(v, native(), turned)
      newSize()
      names = new Int32Array(v.n).fill(-1)
      buf = new ArrayBuffer(Math.max(CHUNK, (v.maxFrame + 3) & ~3))
      words = new Uint16Array(buf)
      bufAt = bufEnd = 0
      ahead = Math.ceil(v.fps * AHEAD_S)
      next = 0; last = -1; decoded = false; floor = seq; clip++; step = 1; measured = written = 0; asked = 0; decMs = outMs = 0; silent = false; dirty = true
      stat.shown = stat.late = stat.missed = stat.maxLate = 0
      // what the screen took per byte with the last clip holds for this one
      const kind = native() ? 1 : 0
      if (swaps > 20 && kind === swapKind) { swapMs *= dec.fileLen / swapLen; swaps = 22 } else swaps = swapMs = 0
      swapKind = kind; swapLen = dec.fileLen
      buffer(0)
      return { duration: v.n / v.fps, w: v.w, h: v.h } // w : h is the shape of the picture
    },
    pause() {
      if (phase !== 'play' && phase !== 'buffer' && phase !== 'sound') return
      held = position()
      target = Math.min(v.n - 1, Math.floor(held * v.fps))
      gen++
      asked = 0
      phase = 'pause'
      if (timer) clearTimeout(timer)
      audio.stop()
      say()
    },
    resume() {
      silent = false // the sound gets another try
      if (phase === 'pause') buffer(Math.floor(held * v.fps))
      else if (phase === 'done') buffer(0)
    },
    seek(sec) {
      if (!v || phase === 'error') return
      silent = false
      if (timer) clearTimeout(timer)
      buffer(Math.floor(sec * v.fps))
    },
    /** The picture is drawn in another way from now on: what the screen took before does not count. */
    viewChanged() { swaps = 0; patience = 2000 },
    /** Pictures turned a quarter from now on, or upright again. An open clip goes on at the same moment; a paused one stays paused. */
    turn(on) {
      if (on === turned) return
      turned = on
      if (!v || phase === 'error') return
      const still = phase === 'pause' || phase === 'done' ? phase : pauseAs, frame = Math.floor(position() * v.fps + 0.01)
      if (timer) clearTimeout(timer)
      dec = createDecoder(v, native(), turned)
      newSize()
      names.fill(-1)
      asked = 0
      this.viewChanged()
      buffer(frame)
      pauseAs = still
    },
    unload() {
      gen++
      if (timer) clearTimeout(timer)
      timer = null
      audio.stop()
      if (file) file.close()
      file = dec = v = null
      phase = 'idle'
    },
    get phase() { return phase },
    get position() { return position() },
    get info() { return v ? { fps: v.fps, step, decMs, outMs, swapMs, delMs, renMs: canRename ? renMs : -1, kept: seq - gone, ahead: next - Math.floor(position() * v.fps), silent, next, native: !!swapKind } : null },
  }
}
