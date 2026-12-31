// A scene as rectangles on a canvas that keeps its picture: IMG=start.rgb PAL=colours K=12 MING=3000 LESS=2:150 SNAP=1 rects in.rgb calls out.bin [shown.rgb]
// in.rgb: raw RGB pictures of W x H. IMG: the ready picture that is on the canvas at the start. PAL: 256 colours, RGB.
// K: look ahead. A pixel counts once for every picture it stays as it is, up to K, and its goal is the mean of those.
// LESS=p:n leaves picture p n rectangles fewer: the watch loads the picture of the next scene there. MING: a rectangle has to be worth this.
// For every picture the rectangles that lower the error most are looked for one by one.
// out.bin: for every picture its number of rectangles (16 bits), then 2 words each, see pack().
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <stdint.h>
#ifndef W
#define W 432
#define H 240
#endif
static int cur[H][W][3], I[3][H + 1][W + 1], wt[H][W], WI[H + 1][W + 1]; static int64_t se[H + 1][W + 1]; static int64_t I2[H + 1][W + 1];
static uint32_t s32[H + 1][W + 1], q32[H + 1][W + 1]; static int FW = 1; static double pen; // pen: what one pixel loses because colours come from the table
static const int WT[3] = {3, 5, 2}; static unsigned char *S;
#define BOX(A,x,y,x2,y2) (A[y2][x2]-A[y][x2]-A[y2][x]+A[y][x])
static inline int err(int y, int x) { int e = 0; for (int c = 0; c < 3; c++) { int d = S[(y * W + x) * 3 + c] - cur[y][x][c]; e += WT[c] * d * d; } return e >> 3; }
static void integ(int y0) { for (int y = y0; y < H; y++) { int64_t r = 0; for (int x = 0; x < W; x++) { r += err(y, x) * wt[y][x]; s32[y + 1][x + 1] = se[y + 1][x + 1] = se[y][x + 1] + r; } } }
static double gain(int x, int y, int x2, int y2) {
  double n = BOX(WI, x, y, x2, y2), v = 0;
  for (int c = 0; c < 3; c++) { double s = BOX(I[c], x, y, x2, y2); v += WT[c] * s * s / n; }
  double s2 = BOX(I2, x, y, x2, y2); return BOX(se, x, y, x2, y2) - (s2 - v) / 8 - pen * n;
}
static inline void row(float *restrict g, int y, int y2, int w, int sx, int a, int n) {
#define P4(A) const int32_t *restrict A##0 = (const int32_t *)A[y], *restrict A##1 = (const int32_t *)A[y2];
#define B4(A) (float)(A##1[x + w] - A##1[x] - A##0[x + w] + A##0[x])
  const int (*I0)[W + 1] = I[0], (*I1)[W + 1] = I[1], (*I3)[W + 1] = I[2]; P4(s32) P4(q32) P4(WI) P4(I0) P4(I1) P4(I3) float p = pen;
#define LOOP(st) for (int i = 0; i < n; i++) { int x = (a + i) * st; float N = B4(WI), u = B4(I0), v = B4(I1), z = B4(I3); g[a + i] = B4(s32) - (B4(q32) - (3 * u * u + 5 * v * v + 2 * z * z) / N) * .125f - p * N; }
  if (sx == 1) LOOP(1) else if (sx == 2) LOOP(2) else LOOP(sx)
}
typedef struct { double g; int x, y, x2, y2; } R;
// The gain of a rectangle only depends on the pixels under it. So the gains of a grid of places are kept for every size, and
// after a change only the places that touch it are worked out again: within a picture and from one picture to the next.
static int sz[] = {1, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64, 96, 128, 192, 288, W}; enum { NS = 17, NT = 12 };
typedef struct { int w, h, sx, sy, nx, ny; float *g, *top; } G;
static G gr[NS * NS]; static int ng;
static void grids(void) {
  for (int a = 0; a < NS; a++) for (int b = 0; b < NS; b++) {
    int w = sz[a], h = sz[b]; if (w > W) continue; if (h > H) h = H; if (b && sz[b - 1] >= H) continue; if (w * h < 4) continue;
    G *q = gr + ng++; q->w = w; q->h = h; q->sx = w / 2 > 1 ? w / 2 : 1; q->sy = h / 2 > 1 ? h / 2 : 1; q->nx = (W - w) / q->sx + 1; q->ny = (H - h) / q->sy + 1;
    q->g = malloc(sizeof(float) * q->nx * q->ny); q->top = malloc(sizeof(float) * q->ny);
  }
}
static void touch(int x, int y, int x2, int y2) {
  for (int k = 0; k < ng; k++) {
    G *q = gr + k; int a = x - q->w + 1, b = y - q->h + 1;
    a = a > 0 ? (a + q->sx - 1) / q->sx : 0; b = b > 0 ? (b + q->sy - 1) / q->sy : 0;
    int a2 = (x2 - 1) / q->sx, b2 = (y2 - 1) / q->sy; if (a2 >= q->nx) a2 = q->nx - 1; if (b2 >= q->ny) b2 = q->ny - 1;
    if (a > a2) continue;
    for (int j = b; j <= b2; j++) {
      float *g = q->g + j * q->nx, m = 0;
      if (q->w * q->h * FW <= 1024) row(g, j * q->sy, j * q->sy + q->h, q->w, q->sx, a, a2 - a + 1);
      else for (int i = a; i <= a2; i++) g[i] = gain(i * q->sx, j * q->sy, i * q->sx + q->w, j * q->sy + q->h);
      for (int i = 0; i < q->nx; i++) m = g[i] > m ? g[i] : m;
      q->top[j] = m;
    }
  }
}
static R *best(int *cnt) {
  static R top[NT]; int nt = 0; double low = 0; int lo = 0;
  for (int k = 0; k < ng; k++) {
    G *q = gr + k; int j = 0; for (int i = 1; i < q->ny; i++) if (q->top[i] > q->top[j]) j = i;
    if (q->top[j] <= low) continue;
    float *g = q->g + j * q->nx; int i = 0; while (g[i] != q->top[j]) i++;
    R r = {g[i], i * q->sx, j * q->sy, i * q->sx + q->w, j * q->sy + q->h};
    if (nt < NT) top[nt++] = r; else top[lo] = r;
    if (nt == NT) { lo = 0; for (int z = 1; z < NT; z++) if (top[z].g < top[lo].g) lo = z; low = top[lo].g; }
  }
  for (int k = 0; k < nt; k++) {
    R r = top[k];
    for (int st = 8; st; st >>= 1) { int ch = 1; while (ch) { ch = 0; for (int e = 0; e < 4; e++) for (int s = -st; s <= st; s += 2 * st) { R q = r; (&q.x)[e] += s; if (q.x < 0 || q.y < 0 || q.x2 > W || q.y2 > H || q.x2 <= q.x || q.y2 <= q.y) continue; q.g = gain(q.x, q.y, q.x2, q.y2); if (q.g > r.g + 1) { r = q; ch = 1; } } } }
    top[k] = r;
  }
  // the best one, and others that are nearly as good and do not touch it
  int m = 0;
  while (m < nt) {
    int b = m; for (int k = m; k < nt; k++) if (top[k].g > top[b].g) b = k;
    R t = top[b]; top[b] = top[m]; top[m] = t;
    if (t.g < top[0].g * 0.7) break;
    int hit = 0; for (int k = 0; k < m; k++) if (t.x < top[k].x2 && top[k].x < t.x2 && t.y < top[k].y2 && top[k].y < t.y2) hit = 1;
    if (hit) { top[m] = top[--nt]; continue; }
    m++;
  }
  *cnt = m; return top;
}
// ---- 4 bytes a rectangle: size from a table of 16 widths x 16 heights, colour from the 256 of the scene
static const int TW[16] = {1, 2, 3, 4, 5, 6, 8, 10, 13, 17, 23, 32, 48, 80, 160, W}, TH_[16] = {1, 2, 3, 4, 5, 6, 8, 10, 13, 17, 23, 32, 48, 80, 144, H};
static int pal[4096][3], npal; static uint16_t near_[262144];
static void palette(const char *f) { static unsigned char b[12288]; FILE *g = fopen(f, "rb"); npal = fread(b, 3, 4096, g); fclose(g); for (int i = 0; i < npal; i++) for (int c = 0; c < 3; c++) pal[i][c] = b[i * 3 + c];
  for (int k = 0; k < 262144; k++) { int c[3] = {(k >> 12) * 4 + 2, (k >> 6 & 63) * 4 + 2, (k & 63) * 4 + 2}, m = 1 << 30; for (int i = 0; i < npal; i++) { int e = 0; for (int j = 0; j < 3; j++) { int d = pal[i][j] - c[j]; e += WT[j] * d * d; } if (e < m) { m = e; near_[k] = i; } } } }
static int code(const int *T, int v) { for (int i = 0; i < 16; i++) if (T[i] == v) return i; return -1; }
static R snap(R r) { // the best rectangle of a size in the table near this one
  int w = r.x2 - r.x, h = r.y2 - r.y, a = 0, b = 0; while (a < 15 && TW[a + 1] <= w) a++; while (b < 15 && TH_[b + 1] <= h) b++;
  R m = r; m.g = -1;
  for (int i = a; i <= a + 1 && i < 16; i++) for (int j = b; j <= b + 1 && j < 16; j++) { if (i == 15 && j == 15) continue; for (int e = 0; e < 4; e++) {
    int x = e & 1 ? r.x2 - TW[i] : r.x, y = e & 2 ? r.y2 - TH_[j] : r.y; if (x < 0) x = 0; if (y < 0) y = 0; if (x + TW[i] > W) x = W - TW[i]; if (y + TH_[j] > H) y = H - TH_[j];
    double g = gain(x, y, x + TW[i], y + TH_[j]); if (g > m.g) m = (R){g, x, y, x + TW[i], y + TH_[j]}; } }
  return m;
}
// cur has the exact colours the encoder means, seen the rounded ones of the file: otherwise it repairs its own rounding for ever
static unsigned char seen[H][W][3];
static uint16_t out[4 * 65536]; static uint16_t ci[65536]; static int n;
/** Sorts from top to bottom where rectangles do not cover each other, then writes: rows down * 432 + x, size << 8 | colour. */
static int pack(uint16_t *o) {
  static R q[65536]; static char done[65536]; int k = 0, y = 0, left = n;
  for (int i = 0; i < n; i++) { uint16_t *p = out + 4 * i; q[i].x = p[1] & 511; q[i].y = p[0] & 255; q[i].x2 = q[i].x + (p[2] & 511) + 1; q[i].y2 = q[i].y + (p[0] >> 8) + 1; done[i] = 0; }
  while (left) {
    int b = -1, bd = 999;
    for (int i = 0; i < n; i++) { if (done[i]) continue; int d = (q[i].y - y + H) % H; if (d >= bd) continue; int ok = 1; for (int j = 0; j < i && ok; j++) if (!done[j] && q[j].x < q[i].x2 && q[i].x < q[j].x2 && q[j].y < q[i].y2 && q[i].y < q[j].y2) ok = 0; if (ok) { b = i; bd = d; } }
    if (bd > 150) { o[2 * k] = 100 * 432; o[2 * k++ + 1] = 0xff00; y = (y + 100) % H; continue; }
    o[2 * k] = bd * 432 + q[b].x; o[2 * k++ + 1] = (code(TW, q[b].x2 - q[b].x) << 4 | code(TH_, q[b].y2 - q[b].y)) << 8 | ci[b]; y = q[b].y; done[b] = 1; left--;
  }
  return k;
}
static void put(int x, int y, int x2, int y2, const int *c, const int *full) {
  uint16_t *o = out + 4 * n++; o[0] = y | (y2 - y - 1) << 8; o[1] = x | (c[0] >> 1) << 9; o[2] = (x2 - x - 1) | (c[2] >> 1) << 9; o[3] = c[1];
  for (int yy = y; yy < y2; yy++) for (int xx = x; xx < x2; xx++) { memcpy(cur[yy][xx], full, 12); for (int j = 0; j < 3; j++) seen[yy][xx][j] = c[j]; }
}
int main(int argc, char **v) {
  int calls = atoi(v[2]), ahead = getenv("AHEAD") ? atoi(getenv("AHEAD")) : 0; FILE *f = fopen(v[1], "rb"), *o = fopen(v[3], "wb"), *s = argc > 4 ? fopen(v[4], "wb") : 0;
  static unsigned char pic[H * W * 3], used[H * W * 3]; S = used; grids();  double ming = getenv("MING") ? atof(getenv("MING")) : 200; int snaps = getenv("SNAP") != 0; if (getenv("PAL")) palette(getenv("PAL")); pen = getenv("PEN") ? atof(getenv("PEN")) : 0;
  int K = getenv("K") ? atoi(getenv("K")) : 1, TH = getenv("TH") ? atoi(getenv("TH")) : 10, every = getenv("EVERY") ? atoi(getenv("EVERY")) : 0; FILE *im = getenv("IMG") ? fopen(getenv("IMG"), "rb") : 0; double icost = 22; int lp = -1, ln = 0; if (getenv("LESS")) sscanf(getenv("LESS"), "%d:%d", &lp, &ln);
  // FACES: lines "picture x y x2 y2"; a mistake inside counts FW times
  static unsigned char mul[H][W], was[H][W]; static int fb[20000][5]; int nf = 0; FW = getenv("FW") ? atoi(getenv("FW")) : 1;
  if (getenv("FACES")) { FILE *g = fopen(getenv("FACES"), "r"); if (!g) return 1; while (nf < 20000 && fscanf(g, "%d %d %d %d %d", fb[nf], fb[nf] + 1, fb[nf] + 2, fb[nf] + 3, fb[nf] + 4) == 5) nf++; fclose(g); }
  fseek(f, 0, SEEK_END); int NF = ftell(f) / sizeof pic; rewind(f); unsigned char *all = malloc((size_t)NF * sizeof pic); if (fread(all, sizeof pic, NF, f) != NF) return 1;
  for (int fr = 0; fr < NF; fr++) { memcpy(pic, all + (size_t)fr * sizeof pic, sizeof pic);
    for (int y = 0; y < H; y++) for (int x = 0; x < W; x++) wt[y][x] = 1;
    memset(mul, 1, sizeof mul); for (int i = 0; i < nf; i++) if (fb[i][0] == fr) for (int y = fb[i][2]; y < fb[i][4]; y++) for (int x = fb[i][1]; x < fb[i][3]; x++) mul[y][x] = FW;
    int key = im && (fr == 0 || (every && fr % every == 0));
    n = 0;
    static unsigned char ch[H / 16 + 1][W / 16 + 1], keep[H][W]; memset(ch, !fr || key, sizeof ch);
    for (int y = 0; y < H; y++) for (int x = 0; x < W; x++) { unsigned char *a = pic + (y * W + x) * 3, *b = used + (y * W + x) * 3;
      if (K > 1) { int m[3] = {a[0], a[1], a[2]}, n = 1; for (; n < K && fr + n < NF; n++) { unsigned char *q = a - pic + all + (size_t)(fr + n) * sizeof pic; if (abs(a[0] - q[0]) > TH || abs(a[1] - q[1]) > TH || abs(a[2] - q[2]) > TH) break; for (int c = 0; c < 3; c++) m[c] += q[c]; } int d = 0; for (int c = 0; c < 3; c++) { m[c] = (m[c] + n / 2) / n; d |= abs(m[c] - b[c]) > 2; } if (!fr || d || abs(n - keep[y][x]) > 3) { keep[y][x] = n; for (int c = 0; c < 3; c++) b[c] = m[c]; ch[y / 16][x / 16] = 1; } if (mul[y][x] != was[y][x]) { was[y][x] = mul[y][x]; ch[y / 16][x / 16] = 1; } wt[y][x] = keep[y][x] * mul[y][x]; }
      else if (!fr || abs(a[0] - b[0]) > 3 || abs(a[1] - b[1]) > 3 || abs(a[2] - b[2]) > 3) { memcpy(b, a, 3); ch[y / 16][x / 16] = 1; } }
    if (key) { static unsigned char g[H * W * 3]; if (fread(g, 1, sizeof g, im) != sizeof g) return 1; for (int i = 0; i < H * W * 3; i++) ((int *)cur)[i] = g[i]; memcpy(seen, g, sizeof g); }
    if (!fr && !im) { int black[3] = {0, 0, 0}; put(0, 0, W, H, black, black); }
    for (int y = 0; y < H; y++) { int r[3] = {0}, wr = 0; int64_t q = 0; for (int x = 0; x < W; x++) { for (int j = 0; j < 3; j++) { int a = S[(y * W + x) * 3 + j] - 128; r[j] += a * wt[y][x]; q += WT[j] * a * a * wt[y][x]; I[j][y + 1][x + 1] = I[j][y][x + 1] + r[j]; } q32[y + 1][x + 1] = I2[y + 1][x + 1] = I2[y][x + 1] + q; wr += wt[y][x]; WI[y + 1][x + 1] = WI[y][x + 1] + wr; } }
    integ(0);
    if (!fr) touch(0, 0, W, H);
    else for (int y = 0; y * 16 < H; y++) for (int x = 0; x * 16 < W; x++) if (ch[y][x]) { int e = x; while (e * 16 < W && ch[y][e]) e++; touch(x * 16, y * 16, e * 16 < W ? e * 16 : W, y * 16 + 16 < H ? y * 16 + 16 : H); x = e; }
    int lim = calls + (fr ? 0 : ahead) - (key && fr ? icost : 0) - (fr == lp ? ln : 0) - (!fr && getenv("CUT") ? atoi(getenv("CUT")) : 0);
    int bad = 0; while (n < lim) {
      int m, n0 = n; R *t = best(&m); if (!m || t[0].g < ming || bad > 40) break; int y0 = H;
      for (int q = 0; q < m && n < lim; q++) {
        R r = t[q]; if (r.g < ming) break; if (snaps) { r = snap(r); if (r.g < ming * .5) { bad++; continue; } t[q] = r; }
        int c[3]; double a = BOX(WI, r.x, r.y, r.x2, r.y2); for (int j = 0; j < 3; j++) c[j] = BOX(I[j], r.x, r.y, r.x2, r.y2) / a + 128.5;
        int full[3] = {c[0], c[1], c[2]};
        c[0] = c[0] >= 254 ? 254 : (c[0] + 1) & ~1; c[2] = c[2] >= 254 ? 254 : (c[2] + 1) & ~1;
        if (npal) { ci[n] = near_[(c[0] >> 2) << 12 | (c[1] >> 2) << 6 | c[2] >> 2]; memcpy(c, pal[ci[n]], 12); }
        if (n != n0 + q) t[n - n0] = t[q];
        put(r.x, r.y, r.x2, r.y2, c, full); if (r.y < y0) y0 = r.y;
      }
      integ(y0);
      for (int q = 0; q < n - n0; q++) touch(t[q].x, t[q].y, t[q].x2, t[q].y2);
    }
    { static uint16_t o2[2 * 65536]; uint16_t k = pack(o2); fwrite(&k, 2, 1, o); fwrite(o2, 4, k, o); }
    if (s) { unsigned char *p = malloc(sizeof pic); for (int i = 0; i < H * W * 3; i++) p[i] = ((unsigned char *)seen)[i]; fwrite(p, 1, sizeof pic, s); free(p); }
  }
  fclose(o); if (s) fclose(s); return 0;
}
