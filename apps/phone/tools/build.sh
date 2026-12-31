#!/bin/sh
# Builds dist/rect-player.apk with the tools of the Android SDK (ANDROID_HOME). The C programs are the ones of packages/encoder.
set -e
cd "$(dirname "$0")/.."
T=$(ls -d "$ANDROID_HOME"/build-tools/36.* | tail -1); J="$ANDROID_HOME/platforms/android-36/android.jar"
CC=$(ls "$ANDROID_HOME"/ndk/28.*/toolchains/llvm/prebuilt/*/bin/aarch64-linux-android26-clang | tail -1); E=../../packages/encoder/native
cp ../../docs/icons/app.png res/drawable/icon.png
rm -rf dist; mkdir -p dist/gen dist/classes dist/assets dist/lib/arm64-v8a
cp $E/facefinder dist/assets/
# programs, not libraries: Android only lets an app run files that are named like one
L=dist/lib/arm64-v8a; F="-O3 -ffast-math -Wl,-z,max-page-size=16384"
for t in rects faces start; do "$CC" $F -s -o $L/lib$t.so $E/$t.c -lm; done
"$CC" $F -w -DHAVE_CONFIG_H -Inative/lame -s -o $L/libmp3.so native/mp3.c native/lame/*.c -lm
"$CC" $F -s -shared -fPIC -o $L/libscale.so native/scale.c -lm
"$T/aapt2" compile --dir res -o dist/res.zip
"$T/aapt2" link -o dist/raw.apk -I "$J" --manifest AndroidManifest.xml --java dist/gen -A dist/assets dist/res.zip
javac -nowarn --release 11 -cp "$J" -d dist/classes $(find src dist/gen -name '*.java')
"$T/d8" --release --min-api 26 --lib "$J" --output dist $(find dist/classes -name '*.class')
(cd dist && zip -qr raw.apk classes.dex lib)
"$T/zipalign" -f 4 dist/raw.apk dist/aligned.apk
# the debug key of this computer: an update needs the same one
"$T/apksigner" sign --ks "$HOME/.android/debug.keystore" --ks-pass pass:android --out dist/rect-player.apk dist/aligned.apk
"$T/apksigner" verify dist/rect-player.apk && ls -l dist/rect-player.apk
