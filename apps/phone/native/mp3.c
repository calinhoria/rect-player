// mp3 rate out.mp3 < sound: 16 bit samples of one channel -> MP3, 32 kHz, 32 kbit. Made with LAME, https://lame.sourceforge.io (LGPL).
// Every frame has 144 bytes and stands alone (no bit reservoir, no header frame): the watch starts the sound anywhere by counting.
#include <stdio.h>
#include <stdlib.h>
#include "lame/lame.h"
int main(int n, char **a) {
  if (n < 3) return 1;
  FILE *f = fopen(a[2], "wb"); lame_t l = lame_init(); if (!f || !l) return 1;
  lame_set_num_channels(l, 1); lame_set_mode(l, MONO); lame_set_in_samplerate(l, atoi(a[1])); lame_set_out_samplerate(l, 32000);
  lame_set_brate(l, 32); lame_set_VBR(l, vbr_off); lame_set_disable_reservoir(l, 1); lame_set_bWriteVbrTag(l, 0); lame_set_write_id3tag_automatic(l, 0);
  if (lame_init_params(l) < 0) return 1;
  static short s[8192]; static unsigned char o[8192 * 5 / 4 + 7200]; int k, z;
  while ((k = fread(s, 2, 8192, stdin)) > 0) { z = lame_encode_buffer(l, s, s, k, o, sizeof o); if (z < 0 || fwrite(o, 1, z, f) != (size_t)z) return 1; }
  z = lame_encode_flush(l, o, sizeof o); if (z < 0 || fwrite(o, 1, z, f) != (size_t)z) return 1;
  lame_close(l); return fclose(f) != 0;
}
