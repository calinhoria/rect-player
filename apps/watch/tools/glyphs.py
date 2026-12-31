"""Letters for sideways text (the watch cannot turn a TEXT widget): python3 tools/glyphs.py font.ttf -> glyphs.bin
Little-endian: u16 number of letters, u16 line height; per letter u16 code, u16 width, u32 offset; then alpha bytes, row by row."""
import struct, sys
from PIL import Image, ImageDraw, ImageFont
LINE, SIZE = 32, 25
font = ImageFont.truetype(sys.argv[1], SIZE)
up, down = font.getmetrics()
chars = [chr(c) for c in range(32, 127)] + [chr(c) for c in range(0xc0, 0x100)] + list('ĂăȘșȚțŞşŢţ’‘“”–—…·')
table, data, at = [], b'', 4 + len(chars) * 8
for ch in chars:
    w = max(1, round(font.getlength(ch)))
    im = Image.new('L', (w, LINE))
    ImageDraw.Draw(im).text((0, (LINE - up - down) // 2), ch, font=font, fill=255)
    table.append(struct.pack('<HHI', ord(ch), w, at + len(data)))
    data += im.tobytes()
open('glyphs.bin', 'wb').write(struct.pack('<HH', len(chars), LINE) + b''.join(table) + data)
print(len(chars), 'letters,', at + len(data), 'bytes')
