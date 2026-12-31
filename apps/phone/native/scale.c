// A decoded picture (YUV planes of any size) -> 432 x 240 raw RGB, Lanczos. Called by Converter.java.
#include <jni.h>
#include <math.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
enum { W = 432, H = 240 };
typedef struct { int n, out, in; float *w; int *at; } Tap;

static void taps(Tap *t, int in, int out) {
  if (t->in == in && t->out == out) return;
  free(t->w); free(t->at);
  double r = (double)in / out, s = r > 1 ? r : 1, reach = 3 * s;
  t->in = in; t->out = out; t->n = (int)ceil(reach * 2) + 1;
  t->w = calloc((size_t)out * t->n, sizeof(float)); t->at = malloc(out * sizeof(int));
  for (int i = 0; i < out; i++) {
    double c = (i + .5) * r - .5, sum = 0; int a = (int)ceil(c - reach);
    int first = a < 0 ? 0 : a; if (first > in - t->n) first = in - t->n; if (first < 0) first = 0;
    t->at[i] = first; float *w = t->w + i * t->n;
    for (int k = 0; k < t->n; k++) { double x = (a + k - c) / s, v = fabs(x) >= 3 ? 0 : fabs(x) < 1e-9 ? 1 : 3 * sin(M_PI * x) * sin(M_PI * x / 3) / (M_PI * M_PI * x * x);
      int p = a + k; p = p < 0 ? 0 : p >= in ? in - 1 : p; p -= first; if (p >= 0 && p < t->n) { w[p] += v; sum += v; } }
    for (int k = 0; k < t->n; k++) w[k] /= sum;
  }
}
/** Half the size, every sample the mean of four. Cheap, and good enough where a lot of shrinking is still to come. */
static uint8_t *half(const uint8_t *src, int stride, int step, int wide, int w, int h) {
  int ow = w / 2, oh = h / 2; uint8_t *out = malloc((size_t)ow * oh << wide);
  for (int y = 0; y < oh; y++) {
    const uint8_t *restrict a = src + (size_t)y * 2 * stride, *restrict b = a + stride; uint8_t *restrict o = out + ((size_t)y * ow << wide);
    if (!wide && step == 1) for (int x = 0; x < ow; x++) o[x] = (a[2 * x] + a[2 * x + 1] + b[2 * x] + b[2 * x + 1] + 2) >> 2;
    else if (wide && step == 2) { const uint16_t *restrict c = (const uint16_t *)a, *restrict d = (const uint16_t *)b; uint16_t *restrict q = (uint16_t *)o; for (int x = 0; x < ow; x++) q[x] = ((uint32_t)c[2 * x] + c[2 * x + 1] + d[2 * x] + d[2 * x + 1] + 2) >> 2; }
    else if (!wide && step == 2) for (int x = 0; x < ow; x++) o[x] = (a[4 * x] + a[4 * x + 2] + b[4 * x] + b[4 * x + 2] + 2) >> 2;
    else for (int x = 0; x < ow; x++) {
#define V(p, i) (wide ? p[(i) * step] | p[(i) * step + 1] << 8 : p[(i) * step])
      int v = (V(a, 2 * x) + V(a, 2 * x + 1) + V(b, 2 * x) + V(b, 2 * x + 1) + 2) >> 2; if (wide) { o[2 * x] = v; o[2 * x + 1] = v >> 8; } else o[x] = v; }
  }
  return out;
}
/** One plane: w x h samples, step bytes apart, of 1 or 2 bytes, to ow x oh. */
static void plane(const uint8_t *src, int stride, int step, int wide, int w, int h, float *out, int ow, int oh, Tap *tx, Tap *ty) {
  if (w >= ow * 3 && h >= oh * 3) { uint8_t *q = half(src, stride, step, wide, w, h); plane(q, (w / 2) << wide, 1 << wide, wide, w / 2, h / 2, out, ow, oh, tx, ty); free(q); return; }
  taps(tx, w, ow); taps(ty, h, oh);
  float *rows = malloc((size_t)h * ow * sizeof(float)), *line = malloc((w + tx->n) * sizeof(float));
  memset(line, 0, (w + tx->n) * sizeof(float));
  for (int y = 0; y < h; y++) {
    const uint8_t *p = src + (size_t)y * stride;
    if (wide) for (int x = 0; x < w; x++) line[x] = (p[x * step] | p[x * step + 1] << 8) / 256.f; // 10 bits, in the upper part
    else for (int x = 0; x < w; x++) line[x] = p[x * step];
    for (int x = 0; x < ow; x++) { const float *a = line + tx->at[x], *t = tx->w + x * tx->n; float s = 0; for (int k = 0; k < tx->n; k++) s += a[k] * t[k]; rows[y * ow + x] = s; }
  }
  memset(out, 0, (size_t)ow * oh * sizeof(float));
  for (int y = 0; y < oh; y++) for (int k = 0; k < ty->n && ty->at[y] + k < h; k++) { float f = ty->w[y * ty->n + k], *o = out + y * ow, *r = rows + (ty->at[y] + k) * ow; for (int x = 0; x < ow; x++) o[x] += f * r[x]; }
  free(rows); free(line);
}
static uint8_t clip(float v) { return v < 0 ? 0 : v > 255 ? 255 : (uint8_t)(v + .5f); }

/** size: x, y, w, h of the part to be seen, bytes a sample (1, 2), turn (0, 90, 180, 270), colours (0: 601, 1: 709, 2: 2020), full range.  Steps: y stride, y step, uv stride, uv step. */
JNIEXPORT jboolean JNICALL Java_com_rectplayer_phone_Converter_scale(JNIEnv *e, jclass k, jobject jy, jobject ju, jobject jv, jintArray jsize, jintArray jstep, jbyteArray jout) {
  static _Thread_local Tap lx, ly, cx, cy; static _Thread_local float p[3][W * H]; // several pictures at a time
  jint s[8], t[4]; (*e)->GetIntArrayRegion(e, jsize, 0, 8, s); (*e)->GetIntArrayRegion(e, jstep, 0, 4, t);
  const uint8_t *y = (*e)->GetDirectBufferAddress(e, jy), *u = (*e)->GetDirectBufferAddress(e, ju), *v = (*e)->GetDirectBufferAddress(e, jv);
  int b = s[4], w = s[2], h = s[3], cw = (w + 1) / 2, ch = (h + 1) / 2, side = s[5] % 180 != 0, ow = side ? H : W, oh = side ? W : H;
  // never read past what the decoder gave
  if (!y || !u || !v || (*e)->GetDirectBufferCapacity(e, jy) < (jlong)(s[1] + h - 1) * t[0] + (jlong)(s[0] + w - 1) * t[1] + b
    || (*e)->GetDirectBufferCapacity(e, ju) < (jlong)(s[1] / 2 + ch - 1) * t[2] + (jlong)(s[0] / 2 + cw - 1) * t[3] + b || (*e)->GetDirectBufferCapacity(e, jv) < (jlong)(s[1] / 2 + ch - 1) * t[2] + (jlong)(s[0] / 2 + cw - 1) * t[3] + b) return 0;
  plane(y + (size_t)s[1] * t[0] + s[0] * t[1], t[0], t[1], b == 2, w, h, p[0], ow, oh, &lx, &ly);
  size_t c = (size_t)(s[1] / 2) * t[2] + s[0] / 2 * t[3];
  plane(u + c, t[2], t[3], b == 2, cw, ch, p[1], ow, oh, &cx, &cy);
  plane(v + c, t[2], t[3], b == 2, cw, ch, p[2], ow, oh, &cx, &cy);
  static const float KR[3] = {.299f, .2126f, .2627f}, KB[3] = {.114f, .0722f, .0593f};
  float kr = KR[s[6]], kb = KB[s[6]], kg = 1 - kr - kb, ys = s[7] ? 1 : 255.f / 219, cs = s[7] ? 1 : 255.f / 224, yo = s[7] ? 0 : 16;
  static _Thread_local uint8_t out[W * H * 3];
  for (int j = 0; j < oh; j++) for (int i = 0; i < ow; i++) {
    int q = j * ow + i, x = i, z = j; float l = (p[0][q] - yo) * ys, bb = (p[1][q] - 128) * cs, rr = (p[2][q] - 128) * cs;
    if (s[5] == 90) { x = oh - 1 - j; z = i; } else if (s[5] == 180) { x = ow - 1 - i; z = oh - 1 - j; } else if (s[5] == 270) { x = j; z = ow - 1 - i; }
    uint8_t *o = out + (z * W + x) * 3;
    o[0] = clip(l + 2 * (1 - kr) * rr); o[2] = clip(l + 2 * (1 - kb) * bb); o[1] = clip(l - 2 * (1 - kr) * kr / kg * rr - 2 * (1 - kb) * kb / kg * bb);
  }
  (*e)->SetByteArrayRegion(e, jout, 0, sizeof out, (const jbyte *)out);
  return 1;
}
