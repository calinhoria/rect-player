// From a video file to a .dcv clip. The clip holds the whole picture; fitting it to a screen is the player's work.
import { spawnSync } from 'node:child_process'
import { encode } from './encode.js'
import { geometry, pickFps, probe, readAudio, readFrames } from './source.js'

/**
 * kbps: kilobytes of video per second. Rates and sizes are what a Bip Max holds (measured: about 35 ms a picture at 47000
 * pixels, 30 fps would need 33). slow: how much the encoder avoids what the watch decodes slowly.
 */
export const QUALITY = { kbps: 28, slow: 2, maxFps: 25, pixels: 47000, audio: 32 }
export const ABOUT = 'about 1.9 MB per minute, 24-25 fps'

function thumbnail(path, at) {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-ss', String(at), '-i', path, '-frames:v', '1', '-vf', 'scale=96:96:force_original_aspect_ratio=increase:flags=lanczos,crop=96:96,split[a][b];[a]palettegen=max_colors=128:stats_mode=single[p];[b][p]paletteuse=dither=none', '-c:v', 'png', '-f', 'image2pipe', '-'], { maxBuffer: 1 << 22 })
  return r.status ? new Uint8Array(0) : new Uint8Array(r.stdout)
}

export async function encodeFile(path, { title = '', start = 0, sec = 0, fps = 0, kbps = 0, slow, log } = {}) {
  const p = QUALITY
  const info = probe(path)
  if (!info.fps) throw new Error('this file has no video')
  const rate = fps || pickFps(info.fps, p.maxFps), g = geometry(info.width, info.height, p.pixels)
  const frames = await readFrames(path, g, { fps: rate, sec, start })
  try {
    const len = frames.n / rate
    return await encode(frames, g, { fps: rate, kbps: kbps || p.kbps, slow: slow || p.slow, audio: readAudio(path, len, start, p.audio), title, thumb: thumbnail(path, start + Math.min(len * 0.25, 10)), log })
  } finally { frames.close() }
}
