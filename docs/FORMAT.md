# DCV3

Little-endian. The drawing code is `packages/codec/dcv.js`, the encoder `packages/encoder/src/scenes.js`.

A film is painted: the canvas keeps its picture, and every new picture is a list of filled rectangles over the last one. Every
film is coded on a grid of 432 x 240; `w : h` is its true shape, which the player restores when it draws. The film is cut into
scenes of at most 8 seconds. Each starts from a ready picture, a PNG with 128 colours, stored upright and turned a quarter
clockwise, because the watch can scale a picture on a canvas but not turn it.

| Offset | Type | Field |
| --- | --- | --- |
| 0 | u32 | `DCV3` |
| 4, 6 | u16 | 432, 240 |
| 8, 10 | u16 | pictures per second x 100, and x 1000 |
| 12 | u32 | number of pictures n |
| 16, 20 | u32 | sound: offset, length (MP3, 32 kHz mono, constant frame size, no bit reservoir) |
| 24 | u32 | length of the header (all before the first picture) |
| 28 | u16 | number of scenes |
| 32, 34 | u16 | bytes per MP3 frame, its duration in 10 us |
| 36, 38 | u16 | shape of the picture, w : h |
| 40 | u32 | bytes of the largest picture |
| 44 | u32 | number of this clip, the same in every copy (phone app and Sync); 0: none |
| 48, 52 | u32 | thumbnail PNG: offset, length |
| 56, 60 | u32 | title, UTF-8: offset, length |
| 64 | u32[6] a scene | first picture; offset of its 256 colours (u32 each, 0xRRGGBB); upright PNG: offset, length; turned PNG: offset, length |
| | u32[n + 1] | where every picture begins |

A picture is 16-bit words. The first: number of rectangles, plus 0x8000 when the start picture of the next scene has to be drawn
now, on the canvas beside the screen. Then two words a rectangle, sorted from top to bottom:

- rows down from the rectangle before (from row 0 at first, round and round modulo 240) x 432 + x;
- width code << 12 | height code << 8 | colour. Codes stand for 1, 2, 3, 4, 5, 6, 8, 10, 13, 17, 23, 32, 48, 80, then 160 and
  432 for widths, 144 and 240 for heights. 0xff00 draws nothing and only moves down.

There is no entropy coding: LZ4 saves nothing here, Huffman 18 %, for more time than the watch has to spare.
