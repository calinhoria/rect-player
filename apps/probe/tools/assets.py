# Makes assets/bip-max and page/sizes.js. python tools/assets.py source.rgb   (287 x 160 pictures, 3 bytes a pixel, no header)
# All test pictures go into one pack.bin that starts with junk: zeus turns every asset that starts like a PNG into raw pixels.
import io, json, os, shutil, struct, sys, time
import numpy as np
from PIL import Image, ImageDraw, ImageFont
W, H, SETS = 287, 160, 50
here = os.path.dirname(os.path.abspath(__file__)); root = here + '/..'; out = root + '/assets/bip-max'
src = np.memmap(sys.argv[1], np.uint8, 'r').reshape(-1, H, W, 3)
FROM = int(sys.argv[2]) if len(sys.argv) > 2 else 2600
shutil.rmtree(out, ignore_errors=True); os.makedirs(out + '/fonts')

def held(f):
    """A pixel that changes by 12 or less keeps its old colour: much smaller files, no visible difference."""
    g = [f[0].astype(int)]
    for a in f[1:]:
        a = a.astype(int); g.append(np.where(np.abs(a - g[-1]).max(2, keepdims=True) <= 12, g[-1], a))
    return np.stack(g).astype(np.uint8)
pal = lambda a: Image.fromarray(np.ascontiguousarray(a)).quantize(256, method=Image.Quantize.MEDIANCUT, dither=0)
def png(im):
    b = io.BytesIO(); im.save(b, 'PNG', optimize=True, bits=8); b = b.getvalue()
    assert b[24] == 8 and b[25] == 3, 'must be 8 bits with a palette'
    return b
def tga(im, rle=False):
    """The watch's own format: rows are padded to 16 pixels, the visible width stands in the id."""
    a = np.array(im); h, w = a.shape; full = (w + 15) // 16 * 16; a = np.pad(a, ((0, 0), (0, full - w)))
    p = np.zeros((256, 3), np.uint8); q = np.array(im.getpalette(), np.uint8).reshape(-1, 3)[:256]; p[:len(q)] = q
    head = struct.pack('<BBBHHBHHHHBB', 46, 1, 9 if rle else 1, 0, 256, 32, 0, 0, full, h, 8, 32) + b'SOMH' + struct.pack('<II', w, 1) + bytes(34)
    data = bytearray()
    if rle:
        for r in a.tolist():
            i = 0
            while i < full:
                j = i
                while j + 1 < full and r[j + 1] == r[i] and j - i < 127: j += 1
                if j > i: data += bytes([128 | (j - i), r[i]]); i = j + 1; continue
                s = i
                while i < full and i - s < 128 and not (i + 1 < full and r[i] == r[i + 1]): i += 1
                data += bytes([i - s - 1]) + bytes(r[s:i])
    else: data = a.tobytes()
    return head + np.hstack([p[:, ::-1], np.full((256, 1), 255, np.uint8)]).astype(np.uint8).tobytes() + bytes(data)

pack, PACK = bytearray(b'rect test pack..'), {}
def put(name, b): PACK.setdefault(name, []).append([len(pack), len(b)]); pack.extend(b)

font = lambda s: ImageFont.load_default(s)
def cell(a, n, w=W, h=H):
    """A picture with its number and red, green and blue patches, to check place and colours by eye."""
    im = Image.fromarray(a).resize((w, h)); d = ImageDraw.Draw(im); s = h // 2
    d.rectangle([0, 0, s, s], fill='black'); d.text((s // 2, s // 2), str(n), font=font(s), fill='white', anchor='mm')
    for i, c in enumerate(['red', 'lime', 'blue']): d.rectangle([w - (3 - i) * s // 2, h - s // 2, w - (2 - i) * s // 2 - 1, h - 1], fill=c)
    return np.array(im)

# 1 strips of several widths, numbered
f = held(src[FROM:FROM + 8])
for n in (2, 4, 7, 8):
    im = pal(np.hstack([cell(f[i], i + 1) for i in range(n)])); put('n%d' % n, png(im))
    if n == 7: put('raw7', tga(im))
# 2 the film: 50 strips in a row, played four times under new names
for n in (7, 4):
    for s in range(SETS): put('film%d' % n, png(pal(np.hstack(held(src[FROM + s * n:FROM + s * n + n])))))
# 4 windows: a still and strips of 8 small cells with a white frame
put('still', png(pal(src[FROM])))
for k, (x, y) in enumerate([(10, 20), (100, 60), (180, 30)]):
    c = []
    for i in range(8):
        a = cell(src[FROM + i * 3, y:y + 64, x:x + 80], i + 1, 80, 64); a[[0, -1]] = 255; a[:, [0, -1]] = 255; c.append(a)
    put('win', png(pal(np.hstack(c))))
    big = [np.array(Image.fromarray(a).resize((120, 96), 0)) for a in c]; put('big', png(pal(np.hstack(big))))
# 6 other formats
c = [cell(f[i], i + 1) for i in range(8)]
put('grid', png(pal(np.vstack([np.hstack(c[:4]), np.hstack(c[4:])]))))
b = io.BytesIO(); Image.fromarray(c[0]).save(b, 'JPEG', quality=80); put('jpg', b.getvalue())
put('raw', tga(pal(c[0]))); put('rle', tga(pal(c[0]), True))
z = Image.open(io.BytesIO(tga(pal(c[0]), True))).convert('RGB').crop((0, 0, W, H)); assert (np.array(z) == np.array(pal(c[0]).convert('RGB'))).all(), 'rle'
open(out + '/pack.bin', 'wb').write(pack)
# 5 the canvas can only draw assets
pal(np.array(Image.fromarray(src[FROM]).resize((288, 160)))).save(out + '/still.png')
shutil.copy(here + '/tiles.ttf', out + '/fonts/tiles.ttf')
for n in ('px.png', 'icon.png'): shutil.copy(root + '/../watch/assets/bip-max/' + n, out + '/' + n)
open(root + '/page/sizes.js', 'w').write("// written by tools/assets.py\nexport const BUILD = '%s', PACK = %s\n" % (time.strftime('%H:%M'), json.dumps(PACK, separators=(',', ':'))))
print(len(pack), {k: (len(v), sum(x[1] for x in v) // len(v)) for k, v in PACK.items()})
