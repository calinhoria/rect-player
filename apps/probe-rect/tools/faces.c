// faces facefinder film.rgb from to every smallest: a line "picture row column size score" for every place that looks like a face.
// Own reader for the face patterns of pico (tools/facefinder, version 6 of the file; its layout is described in core/picornt.c).
// pico: Copyright (c) 2013 Nenad Markus, MIT License, https://github.com/nenadmarkus/pico. Plain C, no hardware or system parts needed.
#include <stdio.h>
#include <stdlib.h>
#include <stdint.h>
#include <string.h>
enum { W = 432, H = 240, MT = 1024 };
static uint8_t rgb[W * H * 3], g[W * H]; static int8_t T[MT * 448 + 24]; static int32_t thr[MT]; static int off[MT][64][2];
int main(int n, char **a) {
  FILE *f = fopen(a[1], "rb"); size_t z = fread(T, 1, sizeof T, f); int32_t h[6]; memcpy(h, T, 24); int nt = h[3];
  if (h[0] != 6 || h[2] != 6 || nt > MT || z != 24 + (size_t)nt * 448) return fprintf(stderr, "bad cascade\n"), 1;
  int8_t *t0 = T + 24; int32_t st = -1073741824; for (int i = nt - 1; i >= 0; i--) { int32_t v; memcpy(&v, t0 + i * 448 + 444, 4); if (v > -536870912) st = v; thr[i] = st > v ? st : v; }
  f = fopen(a[2], "rb");
  for (int k = atoi(a[3]); k < atoi(a[4]); k += atoi(a[5])) {
    fseeko(f, (off_t)k * sizeof rgb, SEEK_SET); if (fread(rgb, 1, sizeof rgb, f) != sizeof rgb) break;
    for (int i = 0; i < W * H; i++) g[i] = (rgb[i * 3] * 77 + rgb[i * 3 + 1] * 150 + rgb[i * 3 + 2] * 29) >> 8;
    for (float sc = atoi(a[6]); sc <= 220; sc *= 1.1f) {
      int s = sc, step = s / 10 > 1 ? s / 10 : 1, o = s / 2 + 1;
      for (int i = 0; i < nt; i++) for (int j = 1; j < 64; j++) { int8_t *q = t0 + i * 448 + 4 * (j - 1); off[i][j][0] = ((q[0] * s) >> 8) * W + ((q[1] * s) >> 8); off[i][j][1] = ((q[2] * s) >> 8) * W + ((q[3] * s) >> 8); }
      for (int r = o; r <= H - 1 - o; r += step) for (int c = o; c <= W - 1 - o; c += step) {
        const uint8_t *b = g + r * W + c; int32_t sum = 0; int i = 0;
        for (; i < nt; i++) { const int8_t *t = t0 + i * 448; int x = 1; for (int d = 0; d < 6; d++) x = 2 * x + (b[off[i][x][0]] - b[off[i][x][1]] <= t[252 + x]); int16_t v; memcpy(&v, t + 316 + 2 * (x - 64), 2); sum += v; if (sum <= thr[i]) break; }
        if (i == nt) printf("%d %d %d %d %.3f\n", k, r, c, s, (sum - thr[nt - 1]) / (double)h[4]);
      }
    }
  }
}
