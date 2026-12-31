// Makes the film the tests play, from pictures ffmpeg draws itself: node tools/film.mjs -> test/film.dcv, test/film.json
// film.json: checksums of what the encoder means the watch to show, for every seventh picture.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { crc32 } from 'node:zlib'
import { encodeFile } from '../../../packages/encoder/src/index.js'
const test = new URL('../test/', import.meta.url).pathname, dir = mkdtempSync(join(tmpdir(), 'rectfilm-')), size = 's=864x480:r=24000/1001'
try {
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', `gradients=${size}:c0=0x203060:c1=0xe07040:c2=0x30a070:n=3:speed=0.03:d=7:seed=3`, '-f', 'lavfi', '-i', `testsrc2=${size}:d=6`,
    '-f', 'lavfi', '-i', `mandelbrot=${size}:start_scale=2:end_scale=0.2:end_pts=170`, '-f', 'lavfi', '-i', 'aevalsrc=0.3*sin(2*PI*(300+120*sin(t))*t)|0.3*sin(2*PI*440*t):s=44100:d=20',
    '-filter_complex', '[0]setsar=1,format=yuv420p[a];[1]setsar=1,format=yuv420p[b];[2]trim=duration=7,setpts=PTS-STARTPTS,setsar=1,format=yuv420p[c];[a][b][c]concat=n=3[v]',
    '-map', '[v]', '-map', '3', '-t', '20', '-c:v', 'libx264', '-crf', '16', '-c:a', 'aac', dir + '/film.mp4'])
  const r = await encodeFile(dir + '/film.mp4', { title: 'Test film', shown: true }), n = 432 * 240 * 3, sums = {}
  for (let k = 1; k * n < r.shown.length; k += 7) sums[k] = crc32(r.shown.subarray(k * n, k * n + n))
  writeFileSync(test + 'film.dcv', r.file); writeFileSync(test + 'film.json', JSON.stringify(sums))
  console.log(r.stats)
} finally { rmSync(dir, { recursive: true }) }
