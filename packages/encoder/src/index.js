// From a video file to a .dcv clip. The clip holds the whole picture; fitting it to a screen is the player's work.
import { spawnSync } from 'node:child_process'
import { encode } from './scenes.js'
import { pickFps, pictures, probe, readAudio, shape, tempFolder } from './source.js'

const MAX_FPS = 25, SOUND = 32 // what a Bip Max holds, kbit a second
export const ABOUT = 'about 2 to 4 MB per minute, 24-25 fps'

function thumbnail(path, at) {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-ss', String(at), '-i', path, '-frames:v', '1', '-vf', 'scale=96:96:force_original_aspect_ratio=increase:flags=lanczos,crop=96:96,split[a][b];[a]palettegen=max_colors=128:stats_mode=single[p];[b][p]paletteuse=dither=none', '-c:v', 'png', '-f', 'image2pipe', '-'], { maxBuffer: 1 << 22 })
  return r.status ? new Uint8Array(0) : new Uint8Array(r.stdout)
}

/** log(part): how much of the film is done, 0 to 1. */
export async function encodeFile(path, { title = '', start = 0, sec = 0, fps = 0, log = () => {}, shown } = {}) {
  const info = probe(path)
  if (!info.fps) throw new Error('this file has no video')
  const rate = fps || pickFps(info.fps, MAX_FPS), length = Math.max(0.1, Math.min(sec || Infinity, info.duration - start || Infinity)), temp = tempFolder()
  try {
    const audio = readAudio(path, Number.isFinite(length) ? length : 0, start, SOUND), thumb = thumbnail(path, start + Math.min((Number.isFinite(length) ? length : 40) * 0.25, 10))
    return await encode(pictures(path, { fps: rate, sec, start }), temp.dir, { fps: rate, ...shape(info.width, info.height), audio, title, thumb, shown, log: (n) => log(Number.isFinite(length) ? Math.min(1, n / (length * rate)) : 0) })
  } finally { temp.close() }
}
