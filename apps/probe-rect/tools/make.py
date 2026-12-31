"""film.bin, sound.mp3 and a picture a scene: python3 tools/make.py video start seconds workdir
Every scene starts from a ready picture (scene0.png, scene1.png ...), drawn on the canvas beside the screen while the scene before
it plays, and goes on in rectangles. Scenes do not depend on each other, so they are encoded at the same time.
film.bin: 'REC4', pictures, scenes, the place of every picture in 16-bit words, 256 colours a scene (32 bits each), then the words:
swap << 15 | rectangles, 1 + number of the scene whose picture has to be loaded now (0: none), and 2 words a rectangle (tools/rects.c)."""
import glob, io, os, struct, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from PIL import Image
def packed(im):
    """The watch's own picture format (TGA with a palette). zeus would make it from a PNG too, but changes the colours a little."""
    pal = np.zeros((256, 4), np.uint8); pal[:, 3] = 255; q = np.array(im.getpalette('RGB'), np.uint8).reshape(-1, 3); pal[:len(q), :3] = q
    head = struct.pack('<BBBHHBHHHHBB', 46, 1, 1, 0, 256, 32, 0, 0, im.width, im.height, 8, 32)
    return head + (b'SOMH' + struct.pack('<IH', im.width, 1)).ljust(46, b'\0') + pal.tobytes() + im.tobytes()
def colours(x, k=256):
    """The k colours that fit the pixels best."""
    rng = np.random.default_rng(0); w = np.sqrt(np.array([3, 5, 2.])); x = x.reshape(-1, 3); x = x[rng.choice(len(x), 24000, replace=False)].astype(np.float32) * w; c = x[rng.choice(len(x), k, replace=False)]
    for _ in range(8):
        a = ((c ** 2).sum(1) - 2 * x @ c.T).argmin(1); n = np.bincount(a, minlength=k); z = np.stack([np.bincount(a, x[:, q], k) for q in range(3)], 1)
        c = np.where(n[:, None] > 0, z / np.maximum(n, 1)[:, None], x[rng.choice(len(x), k)]).astype(np.float32)
    return np.clip(c / w + .5, 0, 255).astype(np.uint8)
def overlap(a, b):
    w, h = min(a[2], b[2]) - max(a[0], b[0]), min(a[3], b[3]) - max(a[1], b[1])
    return w * h / ((a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - w * h) if w > 0 and h > 0 else 0
def faces(p, n):
    """Writes where the faces are in the n pictures of a scene: looked for in every 6th picture, together with the ones before and after it."""
    found = {k: [] for k in range(0, n, 6)}
    for l in subprocess.run(['nice', '-n', '15', here + '/faces', here + '/facefinder', p + '.rgb', '0', str(n), '6', '24'], check=True, capture_output=True, text=True).stdout.splitlines():
        k, r, c, z, q = l.split(); r, c, z = int(r), int(c), int(z); found[int(k)].append((float(q), (c - z / 2, r - z / 2, c + z / 2, r + z / 2)))
    boxes = {}
    for k in found:
        near = [j for j in (k - 6, k, k + 6) if j in found]; d = sorted((q for j in near for q in found[j]), key=lambda q: -q[0]); boxes[k] = []
        while d:
            same = [q for q in d if overlap(d[0][1], q[1]) > .2]; d = [q for q in d if overlap(d[0][1], q[1]) <= .2]
            if sum(q[0] for q in same) / len(near) > 3: boxes[k].append(np.mean([q[1] for q in same], 0))
    with open(p + '.faces', 'w') as o:
        for i in range(n):
            for x, y, x2, y2 in boxes[min(boxes, key=lambda k: abs(k - i))]:
                e = (x2 - x) / 8; o.write(f'{i} {max(0, int(x - e))} {max(0, int(y - e))} {min(W, int(x2 + e))} {min(H, int(y2 + e))}\n')
def encode(p, frames, env):
    faces(p, len(frames))
    colours(frames[::8]).tofile(p + '.pal')
    subprocess.run(['nice', '-n', '15', here + '/rects', p + '.rgb', str(CALLS), p + '.bin', p + '.out'], env=env, check=True)
video, start, seconds, work = sys.argv[1], sys.argv[2], float(sys.argv[3]), sys.argv[4]
W, H, CALLS, LOAD_AT, LOAD, CUT = 432, 240, 280, 2, 150, 40 # rectangles a picture; picture of a scene in which the next one is loaded, and what that and the change of canvases cost
here = os.path.dirname(os.path.abspath(__file__)); out = here + '/../assets/bip-max/'; count = int(seconds * 24000 / 1001)
ff = ['ffmpeg', '-v', 'error', '-y', '-ss', start]
for c in ('rects', 'faces'): subprocess.run(['cc', '-O3', '-ffast-math', '-march=native', '-o', f'{here}/{c}', f'{here}/{c}.c'], check=True)
subprocess.run(ff + ['-i', video, '-frames:v', str(count), '-vf', f'scale={W}:{H}:flags=lanczos', '-pix_fmt', 'rgb24', '-f', 'rawvideo', work + '/film.rgb'], check=True)
subprocess.run(ff + ['-t', str(count * 1001 / 24000), '-i', video, '-vn', '-ac', '1', '-ar', '32000', '-c:a', 'libmp3lame', '-b:a', '32k', '-write_xing', '0', '-id3v2_version', '0', out + 'sound.mp3'], check=True)
s = np.memmap(work + '/film.rgb', np.uint8, mode='r').reshape(-1, H, W, 3)
assert len(s) == count
cuts = [0] + [i for i in range(1, count) if np.abs(s[i, ::2, ::2].astype(np.int16) - s[i - 1, ::2, ::2]).mean() > 25] + [count]
for f in glob.glob(out + 'scene*'): os.remove(f)
pool, jobs, load, pictures = ThreadPoolExecutor(3), [], {}, 0 # three cores at low priority: the computer stays usable
for k, (a, b) in enumerate(zip(cuts, cuts[1:])):
    p = f'{work}/scene{k}'; s[a:b].tofile(p + '.rgb')
    im = Image.fromarray(s[a]).quantize(128, Image.Quantize.MEDIANCUT, kmeans=1, dither=Image.Dither.NONE)
    d = packed(im); open(f'{out}scene{k}.png', 'wb').write(d); 
    png = io.BytesIO(); im.save(png, 'PNG', optimize=True); pictures += png.tell(); open(f'{out}scene{k}.bin', 'wb').write(b'FILE' + png.getvalue()) # the same as a PNG, 4 letters in front so that zeus leaves it alone
    np.asarray(im.convert('RGB')).tofile(p + '.start')
    env = {**os.environ, 'IMG': p + '.start', 'K': '12', 'MING': '3000', 'SNAP': '1', 'PAL': p + '.pal', 'FACES': p + '.faces', 'FW': '8'}
    if b < count: at = min(LOAD_AT, b - a - 1); load[a + at] = k + 2; env['LESS'] = f'{at}:{LOAD}'
    env['CUT'] = str(CUT)
    jobs.append((p, pool.submit(encode, p, s[a:b], env)))
show = []
for p, j in jobs:
    j.result(); d = open(p + '.bin', 'rb').read(); q = 0
    while q < len(d): n = struct.unpack_from('<H', d, q)[0]; show.append(d[q + 2:q + 2 + n * 4]); q += 2 + n * 4
assert len(show) == count
with open(work + '/shown.rgb', 'wb') as o:
    for p, _ in jobs: o.write(open(p + '.out', 'rb').read())
turns = [struct.pack('<HH', (i in cuts) << 15 | len(show[i]) // 4, load.get(i, 0)) + show[i] for i in range(count)]
pal = np.concatenate([np.fromfile(p + '.pal', np.uint8).reshape(256, 3).astype(np.uint32) @ np.array([65536, 256, 1], np.uint32) for p, _ in jobs]).astype('<u4')
offs = np.cumsum([0] + [len(t) // 2 for t in turns])
with open(out + 'film.bin', 'wb') as o: o.write(b'REC4' + struct.pack('<II', count, len(jobs)) + struct.pack(f'<{len(offs)}I', *offs) + pal.tobytes() + b''.join(turns))
x = np.memmap(work + '/shown.rgb', np.uint8, mode='r').reshape(-1, H, W, 3)
psnr = [10 * np.log10(65025 / max(1e-9, ((x[i].astype(float) - s[i]) ** 2).mean())) for i in range(count)]
n = np.array([len(a) // 4 for a in show])
print(f'{count} pictures, {len(jobs)} scenes, rectangles {n.mean():.0f} (most {n.max()}), {os.path.getsize(out + "film.bin") / 1e6:.2f} MB + scene pictures {pictures / 1e6:.2f} MB, {np.mean(psnr):.1f} dB, worst {min(psnr):.1f}')
