<img src="docs/icons/app.svg" width="112" alt="">

# Rect Player

Plays videos on Amazfit / Zepp OS watches, with sound. Zepp OS has no video decoder, so Rect Player brings its own format, an
encoder for the computer and a player for the watch.

| Part | What it does |
| --- | --- |
| `packages/codec` | the DCV format and its drawing code, one file without imports; runs on the watch, in Node and in the browser |
| `packages/encoder` | any video to `.dcv`, and the YouTube script |
| `apps/studio` | runs on the computer: a page to upload videos from the phone, converts them, serves the clips |
| `apps/watch` | the Zepp OS app: a file list, the player, and its settings page in the Zepp app on the phone |

Needs Node 22.15 or newer, `ffmpeg`, a C compiler (on a Mac: `xcode-select --install`), `yt-dlp` for YouTube, and the `zeus` CLI to build the watch app. Run `npm install` once.

## From the phone to the watch

1. Computer: `npm start`. It prints an address such as `http://192.168.1.20:8787/ab12cd34`.
2. Zepp app: Rect Player, Settings: type that address. "Upload a video" opens the upload page; pick a video.
3. Open Rect Player on the watch, then in the settings "Show my clips" and "Send to watch".

The phone cannot convert video inside the Zepp app, so the computer has to be on and on the same Wi-Fi for steps 1-3.
Afterwards the clip is on the watch and needs neither.

## From the command line

```bash
node packages/encoder/bin/rect.mjs film.mp4 --out clips
node packages/encoder/bin/youtube.mjs "https://www.youtube.com/watch?v=..."
node packages/encoder/bin/youtube.mjs "https://www.youtube.com/playlist?list=..." --max 20
```

A minute takes about 2 to 4 MB with sound, at 24-25 fps (30 and 60 fps videos become 24), and about 26 seconds to convert on
three cores of an M-series Mac.

Zepp OS shows pictures from files only, so a player that makes 24 pictures a second has to write 24 files a second. Rect Player paints
instead: the canvas keeps its picture, and every new one is about 280 filled rectangles over it (docs/FORMAT.md). Playing writes
only the start picture of each scene and the sound, the first time. The encoder gives faces more of the rectangles; it finds them
with [pico](https://github.com/nenadmarkus/pico) (MIT), a small face finder in plain code.

Clips hold the whole picture. The player never stretches it: upright or turned a quarter, each either whole (black bars) or
filling the screen (edges cut off). One file serves all four.

## Watch app

```bash
cd apps/watch
npm run build     # every watch; or: npm run bridge
npm test          # the player on a pretend watch, on every size of screen
zeus preview -t "Amazfit Bip Max"   # a QR code for one watch
```

It fits any screen, square or round: the places come from the size the watch reports. `tools/devices.json` lists the 24 watches
it is built for, all with Zepp OS API 3.6 or newer; after a change there run `node tools/targets.mjs`. A clip is coded once on a
grid of 432 x 240 and drawn at the size of the screen, so every watch plays the same file.

<p><img src="docs/icons/play.svg" width="56" alt="play"> <img src="docs/icons/pause.svg" width="56" alt="pause"> <img src="docs/icons/back.svg" width="56" alt="back"> <img src="docs/icons/fwd.svg" width="56" alt="fwd"> <img src="docs/icons/turn.svg" width="56" alt="turn"> <img src="docs/icons/fill.svg" width="56" alt="fill"> <img src="docs/icons/whole.svg" width="56" alt="whole"> </p>

The icons are rectangles too, in `tools/icons.mjs`.

`.dcv` files in `apps/watch/clips/` are built into the app, for the Bip Max only unless `node tools/assets.mjs` gets other names. A long press on a clip in the list deletes it from the watch; a
long press on a playing video shows drawing times and skipped pictures. A tap shows the controls, which lie the way
the video does: turn, whole / filling the screen, previous, pause, next, position and volume. Dragging up or down on the
picture changes the volume without them. A jump goes to the nearest start of a scene, at most a few seconds away. Clips made before the
canvas player show "Old format" in the list and can only be deleted.

## Tried on

The Amazfit Bip Max. In the canvas test app, The Goldbergs upright with sound: every picture of a minute in time, 26.8 ms drawing
and 37.6 ms with the screen of the 41.7 ms there are. No other watch has been tried: a larger screen has more to draw.
Still open: transfer over Bluetooth, and whether the phone allows the plain `http` address.

`apps/probe*` are the test apps that measured what the watch can do; their films are not in the repository.
`old/picture-player` holds the player before this one, which wrote every picture to a file.

Thanks to [zeppos-zv](https://github.com/ARTEMIY-FCC/zeppos-zv) (MIT) for the media player rules in `lib/audio.js`.
Licences of others' code: `THIRD-PARTY.md`.
