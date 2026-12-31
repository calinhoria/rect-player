# Using Rect Player

## Install

**Android app.** Build `rect-player.apk` (see the README) and install it. Android 8 or newer, 64-bit ARM.

**Watch app.** In the Zepp app turn on developer mode, then run `zeus preview -t "Amazfit Bip Max"` in `apps/watch` with the name of
your watch, and scan the QR code with the Zepp app (Developer mode, Mini Program). Such a code works for a week.

## On the phone

<img src="screenshots/phone-list.png" width="270" alt="Three videos that wait for Sync"> <img src="screenshots/phone-menu.png" width="270" alt="The actions of a video"> <img src="screenshots/phone-pick.png" width="270" alt="Three videos selected">

- **Add videos** picks one or more; or share a video to Rect Player from another app. Several are converted one after the other.
- **The three dots** of a video, or a tap on it: put it on the watch or take it off, rename it, delete it. While it is being
  converted they stop that.
- **A long press** starts a selection. Tap more videos, or All, then Delete. The cross or the back gesture ends it.
- Below each title stands where the video is: "On the watch", "Waits for Sync", "Leaves the watch at the next Sync", "Only on the phone".

Deleting only removes the converted copy. The original video stays.

## On the watch

<img src="screenshots/watch-list.png" width="230" alt="The list of videos"> <img src="screenshots/watch-sync.png" width="230" alt="A video arriving"> <img src="screenshots/watch-player.png" width="230" alt="The player">

- **Sync** makes the watch hold what the phone app has marked for it: it fetches new videos and deletes the others. Keep the app
  open until it is done; a minute of video is about 2 MB and takes some 15 seconds.
- **Tap** a video to play it, **long press** it and then tap it to delete it from the watch.

While a video plays:

| Do this | and |
| --- | --- |
| tap | the controls show; they go by themselves |
| drag up or down | volume |
| button at the top left | turn the video a quarter |
| button at the top right | whole picture, or filling the screen |
| drag the upper slide | another moment; it lands on the nearest start of a scene |
| long press | numbers: pictures shown and skipped, drawing times |

A video goes on where it was left, from the start of that scene (at most 8 seconds earlier). After the end, or in its last
5 seconds, it starts anew.

## When something does not work

| The watch says | |
| --- | --- |
| Open Rect Player on the phone | open the Android app, then Sync again |
| Phone not there | the watch has no connection to the Zepp app |
| It broke off, Sync again | the transfer stopped; Sync goes on with what is missing |
| Delete all 3? Sync again | the phone app has no videos for the watch. A second tap on Sync deletes them, waiting keeps them |
| Storage is full | delete videos on the watch |
| Old format, convert again | made by an early version; delete it and convert the original again |

## Limits

- Everything is coded for 432 x 240 at up to 24-25 pictures a second; videos with 30 or 60 become 24.
- Only the Bip Max has been tried. The app is built for 24 watches, but on the others nobody has measured the speed.
- There is no app for iPhone.
