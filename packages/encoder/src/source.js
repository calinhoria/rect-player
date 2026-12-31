// Frames and sound out of any file ffmpeg can read.
import { spawn, spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { GRID_H, GRID_W } from '../../codec/dcv.js'

/** True shape of the picture as two numbers up to 1000. Close to the grid it is coded on, it is that one: then the watch does not have to scale. */
export function shape(width, height) {
  if (Math.abs(width / height / (GRID_W / GRID_H) - 1) < 0.02) return { w: GRID_W, h: GRID_H }
  const k = 1000 / Math.max(width, height)
  return { w: Math.max(1, Math.round(width * k)), h: Math.max(1, Math.round(height * k)) }
}

// ─── temporary folders: raw frames take gigabytes, so none may stay behind ───
const live = new Set()
const wipe = () => { for (const d of live) rmSync(d, { recursive: true, force: true }); live.clear() }
const stopped = (sig) => { wipe(); for (const s of SIGNALS) process.off(s, stopped); process.kill(process.pid, sig) } // and stop as asked
const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP']
const runs = (pid) => { try { process.kill(pid, 0); return true } catch (e) { return e.code === 'EPERM' } }

/** { dir, close() }: removed by close(), when the process is stopped, or by the next run if it was killed. */
export function tempFolder() {
  if (!live.size) {
    for (const s of SIGNALS) process.on(s, stopped)
    process.on('exit', wipe)
    for (const f of readdirSync(tmpdir())) {
      const m = /^rect-(\d+)-/.exec(f)
      if (m && !runs(+m[1])) rmSync(join(tmpdir(), f), { recursive: true, force: true })
    }
  }
  const dir = mkdtempSync(join(tmpdir(), `rect-${process.pid}-`))
  live.add(dir)
  return { dir, close() {
    rmSync(dir, { recursive: true, force: true })
    if (live.delete(dir) && !live.size) { for (const s of SIGNALS) process.off(s, stopped); process.off('exit', wipe) }
  } }
}

/** ffmpeg's place to start. Not for 0: it would drop the sound from before the first picture. */
const from = (start) => (start ? ['-ss', String(start)] : [])

function ffmpeg(args) {
  const r = spawnSync('ffmpeg', ['-v', 'error', ...args], { maxBuffer: 2 ** 31 })
  if (r.error) throw new Error('ffmpeg is needed: ' + r.error.message)
  return r
}

/** { fps, duration, width, height } of the source as it is meant to be seen; fps 0 if there is no video. */
export function probe(path) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=avg_frame_rate,r_frame_rate,width,height,sample_aspect_ratio:stream_side_data=rotation:format=duration', '-of', 'json', path], { encoding: 'utf8' })
  if (r.error) throw new Error('ffprobe (part of ffmpeg) is needed: ' + r.error.message)
  const j = JSON.parse(r.stdout || '{}'), st = (j.streams || [])[0]
  const rate = (t) => { const [a, b] = String(t || '0/1').split('/').map(Number); return b ? a / b : 0 }
  let width = 0, height = 0
  if (st) {
    const [p, q] = String(st.sample_aspect_ratio || '1:1').split(':').map(Number)
    width = st.width * (p && q ? p / q : 1); height = st.height
    if (Math.abs((st.side_data_list || []).find((d) => d.rotation !== undefined)?.rotation || 0) % 180 === 90) [width, height] = [height, width]
  }
  return { width, height, fps: st ? rate(st.avg_frame_rate) || rate(st.r_frame_rate) : 0, duration: Number((j.format || {}).duration) || 0 }
}

/** The source's own rate, halved until it is at most `max`: evenly spaced frames. Where that would throw away half of what
 * the watch can show (30 or 60 fps with max 25), 24: every fifth frame is left out, much smoother than 15. */
export function pickFps(source, max) {
  let f = source || 24
  while (f > max * 1.01) f /= 2
  if (max >= 24 && f < 20 && source > max) f = 24
  return Math.round(f * 1000) / 1000
}

/** Raw RGB pictures of the grid's size as they come out of ffmpeg, in pieces of any size. Nothing goes to the disk. */
export async function* pictures(path, { fps, sec, start = 0 }) {
  const p = spawn('nice', ['-n', '15', 'ffmpeg', '-v', 'error', ...from(start), ...(sec ? ['-t', String(sec)] : []), '-i', path, '-an', '-sn', '-vf', `fps=${fps}:start_time=0,scale=${GRID_W}:${GRID_H}:flags=lanczos,setsar=1,format=rgb24`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { stdio: ['ignore', 'pipe', 'pipe'] })
  let err = ''
  p.stderr.on('data', (d) => { err = (err + d).slice(-4000) })
  const end = new Promise((ok, no) => { p.on('error', no); p.on('close', ok) })
  end.catch(() => {})
  try {
    yield* p.stdout
    if (await end) throw new Error('ffmpeg: ' + err.trim().slice(-400))
  } finally { p.kill() }
}

/**
 * MP3, 32 kHz mono, constant bitrate, no bit reservoir and no headers: every 36 ms frame has the same size and stands
 * alone, so the player can start the sound anywhere by copying the file from a computed offset. Sound that starts later
 * than the picture gets silence in front, gaps are filled: the file itself knows no times.
 */
export function readAudio(path, sec, start, kbps) {
  const none = { data: new Uint8Array(0), frame: 0 }
  if (!kbps) return none
  const r = ffmpeg([...from(start), ...(sec ? ['-t', String(sec)] : []), '-i', path, '-vn', '-ac', '1', '-ar', '32000', '-af', 'aresample=32000:async=1:first_pts=0', '-c:a', 'libmp3lame', '-b:a', kbps + 'k',
    '-reservoir', '0', '-write_xing', '0', '-id3v2_version', '0', '-f', 'mp3', '-'])
  const frame = (144 * kbps * 1000) / 32000
  if (r.status || r.stdout.length < frame) return none
  for (let p = 0; p + 2 < r.stdout.length; p += frame) if (r.stdout[p] !== 0xff || (r.stdout[p + 1] & 0xe0) !== 0xe0) throw new Error('mp3 frames are not constant size')
  return { data: new Uint8Array(r.stdout), frame }
}
