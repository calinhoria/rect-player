# Reel

Plays videos on Amazfit / Zepp OS watches, with sound. Zepp OS has no video decoder, so Reel brings its own format, an
encoder for the computer and a player for the watch.

| Part | What it does |
| --- | --- |
| `packages/codec` | the DCV decoder, one file without imports; runs on the watch, in Node and in the browser |
| `packages/encoder` | any video to `.dcv`, and the YouTube script |
| `apps/studio` | runs on the computer: a page to upload videos from the phone, converts them, serves the clips |
| `apps/watch` | the Zepp OS app: a file list, the player, and its settings page in the Zepp app on the phone |

Needs Node 22.15 or newer, `ffmpeg`, `yt-dlp` for YouTube, and the `zeus` CLI to build the watch app. Run `npm install` once.

## From the phone to the watch

1. Computer: `npm start`. It prints an address such as `http://192.168.1.20:8787/ab12cd34`.
2. Zepp app: Reel, Settings: type that address. "Upload a video" opens the upload page; pick a video and a quality.
3. Open Reel on the watch, then in the settings "Show my clips" and "Send to watch".

The phone cannot convert video inside the Zepp app, so the computer has to be on and on the same Wi-Fi for steps 1-3.
Afterwards the clip is on the watch and needs neither.

## From the command line

```bash
node packages/encoder/bin/reel.mjs film.mp4 --out clips
node packages/encoder/bin/youtube.mjs "https://www.youtube.com/watch?v=..."
node packages/encoder/bin/youtube.mjs "https://www.youtube.com/playlist?list=..." --max 20
```

A minute takes about 1.9 MB with sound, at 24-25 fps (30 and 60 fps videos become 24).

Clips hold the whole picture. The player never stretches it: upright or turned a
quarter, each either whole (black bars) or filling the screen (edges cut off). One file serves all four: the decoder
writes the picture turned, because turning on the watch's screen costs more time than a frame has.

## Watch app

```bash
cd apps/watch
npm run build     # or: npm run bridge
npm test          # the player on a pretend watch
```

`.dcv` files in `apps/watch/clips/` are built into the app. A long press on a clip in the list deletes it from the watch; a
long press on a playing video shows frame rate, decode and write times. A tap shows the controls, which lie the way
the video does: turn, whole / filling the screen, previous, pause, next, position and volume. Dragging up or down on the
picture changes the volume without them. Pictures go round in about 60 files (2 seconds ahead and 10 more).

## Measured on an Amazfit Bip Max

Bluey, upright, with sound: 24 of 24 fps, 4 of 406 pictures late; per picture 4.4 ms decoding, 10.9 ms writing,
19.9 ms for the screen, of the 41.7 ms there are. 30 fps is just out of reach.

Still open: the rate with turned pictures, transfer over Bluetooth, whether the phone allows the plain `http` address, and
any other watch. Every shown picture is a file written to the watch's flash storage.

Thanks to [zeppos-zv](https://github.com/ARTEMIY-FCC/zeppos-zv) (MIT) for the central trick (a stored PNG with checksums
made by the encoder) and for the media player rules in `lib/audio.js`.
