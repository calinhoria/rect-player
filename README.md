<img src="docs/icons/app.svg" width="112" alt="">

# Rect Player

Plays videos on Amazfit / Zepp OS watches, with sound. Zepp OS has no video decoder, so Rect Player brings its own format, an
encoder, which runs on an Android phone or on a computer, and a player for the watch.

| Part | What it does |
| --- | --- |
| `packages/codec` | the DCV format and its drawing code, one file without imports; runs on the watch, in Node and in the browser |
| `packages/encoder` | any video to `.dcv`, and the YouTube script |
| `apps/phone` | the Android app: converts videos on the phone and keeps the list of those that belong on the watch |
| `apps/watch` | the Zepp OS app: a file list with Sync, the player, and its settings page in the Zepp app on the phone |
| `apps/studio` | the earlier way through a computer: an upload page that converts and serves clips. The watch app no longer asks it |

Needs Node 22.15 or newer, `ffmpeg`, a C compiler (on a Mac: `xcode-select --install`), `yt-dlp` for YouTube, and the `zeus` CLI to build the watch app. Run `npm install` once.

## What it looks like

| | | |
| :---: | :---: | :---: |
| <img src="docs/screenshots/watch-list.png" width="240" alt="Watch: a list of three videos with a Sync button"> | <img src="docs/screenshots/watch-sync.png" width="240" alt="Watch: a video arriving, 62 percent"> | <img src="docs/screenshots/watch-player.png" width="240" alt="Watch: the player with its controls"> |
| Videos on the watch | Sync, with progress | The player and its controls |
| <img src="docs/screenshots/watch-playing.png" width="240" alt="Watch held sideways: the picture without controls"> | <img src="docs/screenshots/watch-sideways.png" width="240" alt="Watch held sideways: the controls turn with the video"> | <img src="docs/screenshots/watch-round.png" width="240" alt="A round watch with the same controls"> |
| Sideways, larger | The controls turn too | A round watch |
| <img src="docs/screenshots/phone-list.png" width="240" alt="Android app: three videos that wait for Sync"> | <img src="docs/screenshots/phone-menu.png" width="240" alt="Android app: the actions of a video"> | <img src="docs/screenshots/phone-pick.png" width="240" alt="Android app: three videos selected"> |
| The Android app | The actions of a video | Several at once |

The phone pictures are screenshots. The watch pictures are drawn on a computer from the app's own page code and a converted
video, not photographed.

## From the phone to the watch

No computer is needed.

1. Android: open Rect Player and add a video, or share one to it from the gallery. It is converted on the phone.
2. Watch: open Rect Player and tap Sync. New videos come over; those deleted or taken off on the phone go.

[docs/GUIDE.md](docs/GUIDE.md) explains every button, how to install both apps, and what to do when something does not work.

Measured on a OnePlus Nord 4 and a Bip Max: an episode of 7:18 converts in 89 s and is sent over Bluetooth in 105 s (15 MB, 146 KB/s).

## From the command line

```bash
node packages/encoder/bin/rect.mjs film.mp4 --out clips
node packages/encoder/bin/youtube.mjs "https://www.youtube.com/watch?v=..."
node packages/encoder/bin/youtube.mjs "https://www.youtube.com/playlist?list=..." --max 20
```

A minute takes about 2 to 4 MB with sound, at 24-25 fps (30 and 60 fps videos become 24), and about 12 seconds to convert on
an M-series Mac.

Zepp OS shows pictures from files only, so a player that makes 24 pictures a second has to write 24 files a second. Rect Player paints
instead: the canvas keeps its picture, and every new one is about 280 filled rectangles over it ([docs/FORMAT.md](docs/FORMAT.md)). Playing writes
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

`.dcv` files in `apps/watch/clips/` are only built into the app for the watches named to `node tools/assets.mjs` (for example `bip-max`); normally videos come from the phone. A long press on a clip in the list, then a tap, deletes it from the watch; a
long press on a playing video shows drawing times and skipped pictures. A tap shows the controls, which lie the way
the video does: turn, whole / filling the screen, previous, pause, next, position and volume. Dragging up or down on the
picture changes the volume without them. A jump goes to the nearest start of a scene, at most a few seconds away. Clips made before the
canvas player show "Old format" in the list and can only be deleted.

## Phone app

```bash
export ANDROID_HOME=~/Library/Android/sdk   # with build-tools 36, platform android-36 and NDK 28
sh apps/phone/tools/build.sh                # apps/phone/dist/rect-player.apk
adb install -r apps/phone/dist/rect-player.apk
```

Plain Java without libraries, for Android 8 or newer on a 64-bit ARM phone. The pictures are coded by the same C programs as on the computer, the
sound by [LAME](https://lame.sourceforge.io) (LGPL). The Zepp app fetches the videos from it at `localhost:8790`, inside the phone.

## Tried on

The Amazfit Bip Max. In the canvas test app, The Goldbergs upright with sound: every picture of a minute in time, 26.8 ms drawing
and 37.6 ms with the screen of the 41.7 ms there are. No other watch has been tried: a larger screen has more to draw.

`apps/probe*` are the test apps that measured what the watch can do; their films are not in the repository.
`old/picture-player` holds the player before this one, which wrote every picture to a file.

Thanks to [zeppos-zv](https://github.com/ARTEMIY-FCC/zeppos-zv) (MIT) for the media player rules in `lib/audio.js`.
Licences of others' code: `THIRD-PARTY.md`.
