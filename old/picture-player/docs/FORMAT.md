# DCV2

Little-endian. The reference decoder is `packages/codec/dcv.js`; the encoder runs it over every file it makes and compares
the checksums of every picture.

A picture is `S x H` bytes: PNG rows of one filter byte (0) and `S - 1` palette indices. `S * H <= 65535`, both multiples of
8. The decoder keeps it inside the bytes of an uncompressed PNG, so a finished picture is one file write.

| Offset | Type | Field |
| --- | --- | --- |
| 0 | u32 | `DCV2` |
| 4, 6 | u16 | S, H |
| 8, 10 | u16 | frames per second x 100, and x 1000 (0 in older files: use the first) |
| 12 | u32 | number of frames n |
| 16, 20 | u32 | sound: offset, length (MP3, 32 kHz mono, constant frame size, no bit reservoir) |
| 24 | u32 | length of the header (all before the first frame) |
| 28, 30 | u16 | number of scenes, 0 |
| 32, 34 | u16 | bytes per MP3 frame, its duration in 10 us |
| 36, 38 | u16 | shape of the picture, w : h |
| 40 | u32 | bytes of the largest frame |
| 48, 52 | u32 | thumbnail PNG: offset, length |
| 56, 60 | u32 | title, UTF-8: offset, length |
| 64 | u32[] | first frame of every scene (key frames) |
| | u32[n + 1] | frame offsets |

A frame is 16-bit words: flags (1 key frame, 2 same picture as before). A key frame goes on with 768 palette bytes, the CRC of
the PLTE chunk, the number of tiles and the tiles (16 indices each), and starts from an all-zero picture. Unless flag 2 is set:
Adler-32 and IDAT CRC for the PNG, then the blocks as plain 16-bit words. There is no entropy coding on purpose: on the watch
(Bip Max) unpacking symbols cost far more time than drawing. The encoder's price of a block is its bits plus its work.

Blocks of 8 x 8 in rows. One word per block: blocks to skip before it (5 bits) << 11 | code.

| Code | Meaning | Words that follow |
| --- | --- | --- |
| 0-1295 | four 4 x 4 blocks, base 6: skip, copy, fill, two colours, four colours, tile | those of each part |
| 1300-1555 | fill with colour code - 1300 | |
| 1590 | two colours, pattern doubled to 8 x 8 | a, a ^ b << 8; mask |
| 1598 | skip more blocks | how many |
| 1599 | end of the frame | |
| 1600- | copy code - 1599 blocks | direction: dy * S + dx + 32768 |
| 1800- | copy code - 1799 blocks, direction of the last such copy | |

Parts: copy = direction; fill = colour; two colours = a, a ^ b << 8, then the mask; four colours = a, a ^ b << 8, then a ^ c,
a ^ b ^ c ^ d << 8, then the low and the high bits of the 16 pixels; tile = number x 4. Copies read the previous picture, up to
31 pixels away.
