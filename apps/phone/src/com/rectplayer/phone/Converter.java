package com.rectplayer.phone;

import android.content.Context;
import android.graphics.Rect;
import android.media.Image;
import android.media.MediaCodec;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.os.Build;
import android.os.ParcelFileDescriptor;
import java.io.BufferedOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.FutureTask;
import java.util.concurrent.Semaphore;
import java.util.concurrent.atomic.AtomicLong;

/**
 * A video of the phone -> a clip for the watch. The same work as packages/encoder: the film is cut into scenes, and the
 * same three C programs make rectangles of them, several scenes at a time. Android decodes instead of ffmpeg.
 */
class Converter {
  static { System.loadLibrary("scale"); }
  static native boolean scale(ByteBuffer y, ByteBuffer u, ByteBuffer v, int[] size, int[] steps, byte[] out);

  private static final int W = Clip.W, H = Clip.H, SIZE = W * H * 3;
  // the same numbers as packages/encoder/src/scenes.js: what a Bip Max holds
  private static final double CALL_MS = 0.0965, REST_MS = 14.7, MAX_FPS = 25;
  private static final int MAX_CALLS = 280, LOAD_AT = 2, LOAD_COST = 150, CUT_COST = 40, LONGEST = 8, SHORTEST = 4, FACE = 8, LOOK = 6, LOAD = 0x8000, THUMB = 96;
  private static final int SOUND_FRAME = 144; // bytes: MP3 at 32 kbit and 32 kHz

  interface Source { ParcelFileDescriptor open() throws IOException; }
  interface Progress { void at(double part); }

  private final Context context;
  private final Source source;
  private final Progress progress;
  private final File dir;
  volatile boolean stop;
  String note = "", spent = "";
  private long shrink, held; // where the time goes, ns
  private volatile long heard;
  private final AtomicLong work = new AtomicLong();
  private final List<Process> running = new ArrayList<>();

  private final int cores = Math.max(1, Math.min(4, Runtime.getRuntime().availableProcessors() - 2));
  private final ExecutorService workers = Executors.newFixedThreadPool(cores);
  private static final int AT_ONCE = 3; // pictures being made small
  private final ExecutorService shrinkers = Executors.newFixedThreadPool(AT_ONCE);
  private final Semaphore room = new Semaphore(cores + 1); // scenes on the disk at a time: 60 MB each
  private final List<Future<Clip.Scene>> scenes = new ArrayList<>();
  private OutputStream scene;
  private int inScene, pictures, calls, longest, thumbAt;
  private boolean cut;
  private byte[] last;
  private byte[] thumb = new byte[0];
  private volatile int done;
  private double expected = 1;

  Converter(Context c, Source s, Progress p) { context = c; source = s; progress = p; dir = new File(c.getCacheDir(), "work"); }

  void convert(File to, String title) throws Exception {
    wipe();
    if (!dir.mkdirs()) throw new IOException("no room for the work");
    try {
      FutureTask<byte[]> hear = new FutureTask<>(this::sound); // beside the pictures
      new Thread(hear).start();
      double fps;
      int[] shape;
      try (ParcelFileDescriptor f = source.open()) {
        MediaExtractor x = new MediaExtractor();
        try {
          x.setDataSource(f.getFileDescriptor());
          int t = track(x, "video/");
          if (t < 0) throw new IOException("this file has no video");
          MediaFormat m = x.getTrackFormat(t);
          x.selectTrack(t);
          fps = pickFps(measure(x));
          shape = shape(m);
          x.seekTo(0, MediaExtractor.SEEK_TO_CLOSEST_SYNC);
          double length = m.containsKey(MediaFormat.KEY_DURATION) ? m.getLong(MediaFormat.KEY_DURATION) / 1e6 : 0;
          expected = Math.max(1, length * fps);
          calls = Math.max(100, Math.min(MAX_CALLS, (int) ((1000 / fps - REST_MS) / CALL_MS)));
          longest = (int) Math.round(LONGEST * fps);
          thumbAt = (int) (Math.min((length > 0 ? length : 40) * 0.25, 10) * fps);
          video(x, m, fps, turn(m));
        } finally { x.release(); }
      }
      if (last == null) throw new IOException("no picture could be read");
      flush(false);
      List<Clip.Scene> all = new ArrayList<>();
      long t = System.nanoTime();
      for (Future<Clip.Scene> s : scenes) all.add(s.get());
      byte[] sound = new byte[0];
      try { sound = hear.get(); } catch (ExecutionException e) { if (e.getCause() instanceof Stopped) throw e; note = "no sound: " + e.getCause().getMessage(); }
      spent = String.format(Locale.ROOT, "waiting for small pictures %.1f s, waiting for scenes %.1f + %.1f s, scenes %.1f s in %d, sound %.1f s", shrink / 1e9, held / 1e9, (System.nanoTime() - t) / 1e9, work.get() / 1e9, cores, heard / 1e9);
      check();
      Clip.write(to, all, fps, shape[0], shape[1], sound, sound.length > 0 ? SOUND_FRAME : 0, thumb, title);
    } catch (ExecutionException e) {
      throw e.getCause() instanceof Exception ? (Exception) e.getCause() : e;
    } finally {
      stop = true;
      workers.shutdownNow();
      shrinkers.shutdown();
      synchronized (running) { for (Process p : running) p.destroy(); }
      if (scene != null) scene.close();
      wipe();
    }
  }
  static class Stopped extends IOException { Stopped() { super("stopped"); } }
  private void check() throws Stopped { if (stop) throw new Stopped(); }
  private void wipe() { File[] f = dir.listFiles(); if (f != null) for (File q : f) q.delete(); dir.delete(); }

  // ─── what the file is ───
  private static int track(MediaExtractor x, String kind) {
    for (int i = 0; i < x.getTrackCount(); i++) { String m = x.getTrackFormat(i).getString(MediaFormat.KEY_MIME); if (m != null && m.startsWith(kind)) return i; }
    return -1;
  }
  private static int get(MediaFormat f, String k, int other) { try { return f.containsKey(k) ? f.getInteger(k) : other; } catch (ClassCastException e) { return other; } }
  private static int turn(MediaFormat m) { return ((get(m, MediaFormat.KEY_ROTATION, 0) % 360) + 360) % 360; }
  /** Pictures a second, from the times of the first ones: what the file says of itself is often missing or wrong. */
  private static double measure(MediaExtractor x) {
    List<Long> t = new ArrayList<>();
    for (int k = 0; k < 240 && x.getSampleTime() >= 0; k++) { t.add(x.getSampleTime()); if (!x.advance()) break; }
    long[] a = t.stream().mapToLong(Long::longValue).sorted().toArray();
    int end = a.length - (a.length > 20 ? 8 : 0); // the last ones may still miss pictures in between
    return end > 1 && a[end - 1] > a[0] ? (end - 1) * 1e6 / (a[end - 1] - a[0]) : 24;
  }
  static double pickFps(double source) {
    double f = source;
    while (f > MAX_FPS * 1.01) f /= 2;
    if (f < 20 && source > MAX_FPS) f = 24;
    for (double real : new double[] {24000 / 1001.0, 24, 25}) if (Math.abs(f - real) < 0.02) f = real; // times are rounded in some files
    return Math.round(Math.max(1, f) * 1000) / 1000.0;
  }
  private static int[] shape(MediaFormat m) {
    double w = get(m, "display-width", 0), h = get(m, "display-height", 0);
    if (w <= 0 || h <= 0) {
      w = m.getInteger(MediaFormat.KEY_WIDTH); h = m.getInteger(MediaFormat.KEY_HEIGHT);
      int a = get(m, "sar-width", 1), b = get(m, "sar-height", 1);
      if (a > 0 && b > 0) w = w * a / b;
    }
    if (turn(m) % 180 != 0) { double t = w; w = h; h = t; }
    if (Math.abs(w / h / ((double) W / H) - 1) < 0.02) return new int[] {W, H};
    double k = 1000 / Math.max(w, h);
    return new int[] {(int) Math.max(1, Math.round(w * k)), (int) Math.max(1, Math.round(h * k))};
  }

  // ─── decoding ───
  /** Gives what is left to do with this buffer, in order; it is kept until then. Null: nothing. */
  private interface Out { Rest take(MediaCodec c, int index, MediaCodec.BufferInfo i, MediaFormat f) throws Exception; }
  private interface Rest { void done() throws Exception; }
  private void decode(MediaExtractor x, MediaFormat m, Out out) throws Exception {
    MediaCodec c = MediaCodec.createDecoderByType(m.getString(MediaFormat.KEY_MIME));
    ArrayDeque<Object[]> open = new ArrayDeque<>();
    try {
      c.configure(m, null, null, 0);
      c.start();
      MediaCodec.BufferInfo i = new MediaCodec.BufferInfo();
      MediaFormat f = c.getOutputFormat();
      boolean fed = false;
      for (long quiet = System.nanoTime(); (i.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) == 0;) {
        check();
        boolean moved = false;
        for (int k; !fed && (k = c.dequeueInputBuffer(0)) >= 0; moved = true) {
          int n = x.readSampleData(c.getInputBuffer(k), 0);
          if (n < 0) { fed = true; c.queueInputBuffer(k, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM); } else { c.queueInputBuffer(k, 0, n, x.getSampleTime(), 0); x.advance(); }
        }
        if (open.size() >= AT_ONCE) { finish(c, open); moved = true; }
        int k = c.dequeueOutputBuffer(i, moved || !open.isEmpty() ? 0 : 5000);
        if (k == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) f = c.getOutputFormat();
        else if (k >= 0) {
          Rest r = i.size > 0 ? out.take(c, k, i, f) : null;
          if (r != null) open.add(new Object[] {k, r}); else c.releaseOutputBuffer(k, false);
          moved = true;
        } else if (!moved && !open.isEmpty()) { finish(c, open); moved = true; }
        if (moved) quiet = System.nanoTime(); else if (System.nanoTime() - quiet > 20e9) throw new IOException("the decoder of the phone stopped");
      }
      while (!open.isEmpty()) finish(c, open);
    } finally {
      while (!open.isEmpty()) try { finish(c, open); } catch (Exception e) { /* it has ended already; but nobody may still be reading its pictures when it goes */ }
      c.release();
    }
  }

  private static void finish(MediaCodec c, ArrayDeque<Object[]> open) throws Exception { Object[] o = open.remove(); ((Rest) o[1]).done(); c.releaseOutputBuffer((int) o[0], false); }

  private void video(MediaExtractor x, MediaFormat m, double fps, int turn) throws Exception {
    m.setInteger(MediaFormat.KEY_COLOR_FORMAT, android.media.MediaCodecInfo.CodecCapabilities.COLOR_FormatYUV420Flexible);
    if (Build.VERSION.SDK_INT >= 31) m.setInteger(MediaFormat.KEY_COLOR_TRANSFER_REQUEST, MediaFormat.COLOR_TRANSFER_SDR_VIDEO); // HDR films come out in normal colours where the phone can do it
    byte[][] pic = {null};
    long[] next = {0}; // the picture pic belongs to
    decode(x, m, (c, k, i, f) -> {
      if (i.presentationTimeUs < 0) return null;
      long at = Math.round(i.presentationTimeUs * fps / 1e6);
      Image g = c.getOutputImage(k);
      if (g == null) throw new IOException("this kind of video cannot be read");
      Rect r = g.getCropRect();
      Image.Plane[] p = g.getPlanes();
      int standard = get(f, MediaFormat.KEY_COLOR_STANDARD, 0), colours = standard == 6 ? 2 : standard == 1 || standard == 0 && r.height() >= 720 ? 1 : 0;
      int[] size = {r.left, r.top, r.width(), r.height(), g.getFormat() == 54 ? 2 : 1, turn, colours, get(f, MediaFormat.KEY_COLOR_RANGE, 2) == 1 ? 1 : 0}; // 54: P010
      int[] steps = {p[0].getRowStride(), p[0].getPixelStride(), p[1].getRowStride(), p[1].getPixelStride()};
      Future<byte[]> small = shrinkers.submit(() -> { byte[] to = new byte[SIZE]; return scale(p[0].getBuffer(), p[1].getBuffer(), p[2].getBuffer(), size, steps, to) ? to : null; });
      return () -> {
        long t = System.nanoTime();
        byte[] to;
        try { to = small.get(); } finally { g.close(); }
        shrink += System.nanoTime() - t;
        if (to == null) throw new IOException("a picture came out incomplete");
        for (byte[] same = pic[0] != null ? pic[0] : new byte[SIZE]; next[0] < at; next[0]++) add(same);
        pic[0] = to;
      };
    });
    if (pic[0] != null) add(pic[0]);
  }

  /** The sound as MP3: 32 kHz, one channel, every 36 ms a frame of the same size. */
  private byte[] sound() throws Exception {
    long t0 = System.nanoTime();
    File program = program("mp3"), out = new File(dir, "sound.mp3");
    try (ParcelFileDescriptor fd = source.open()) {
      MediaExtractor x = new MediaExtractor();
      Process[] p = {null};
      try {
        x.setDataSource(fd.getFileDescriptor());
        int t = track(x, "audio/");
        if (t < 0) return new byte[0];
        if (!program.exists()) throw new IOException("this version has no MP3 maker");
        x.selectTrack(t);
        OutputStream[] pipe = {null};
        long[] written = {0};
        int[] kind = {0, 0};
        decode(x, x.getTrackFormat(t), (c, k, i, f) -> {
          int rate = f.getInteger(MediaFormat.KEY_SAMPLE_RATE), ch = f.getInteger(MediaFormat.KEY_CHANNEL_COUNT);
          boolean real = get(f, MediaFormat.KEY_PCM_ENCODING, 2) == 4; // floats
          if (p[0] == null) { kind[0] = rate; kind[1] = ch; p[0] = start(Arrays.asList(program.getPath(), String.valueOf(rate), out.getPath()), null); pipe[0] = new BufferedOutputStream(p[0].getOutputStream(), 65536); }
          if (rate != kind[0]) throw new IOException("the sound changes its rate");
          ByteBuffer b = c.getOutputBuffer(k).order(ByteOrder.nativeOrder());
          b.position(i.offset).limit(i.offset + i.size);
          // the file has no times: silence where some is missing
          long missing = Math.round(i.presentationTimeUs * (double) rate / 1e6) - written[0];
          if (missing > rate / 20) { byte[] z = new byte[8192]; for (long q = missing * 2; q > 0; q -= z.length) pipe[0].write(z, 0, (int) Math.min(q, z.length)); written[0] += missing; }
          int n = i.size / ch / (real ? 4 : 2);
          byte[] mono = new byte[n * 2];
          for (int q = 0; q < n; q++) {
            double sum = 0, weight = 0;
            for (int j = 0; j < ch; j++) {
              double g = ch >= 6 ? j == 2 ? 1 : j == 3 ? 0 : j < 2 ? 0.707 : 0.5 : 1, v = real ? b.getFloat() * 32767 : b.getShort(); // left, right, middle (voices), bass, the rest
              sum += g * v; weight += g;
            }
            // several channels in one are quieter than they were: made up for, as ffmpeg does on the computer
            int v = (int) Math.max(-32768, Math.min(32767, Math.round(sum / weight * (ch > 1 ? 1.414 : 1))));
            mono[q * 2] = (byte) v; mono[q * 2 + 1] = (byte) (v >> 8);
          }
          pipe[0].write(mono);
          written[0] += n;
          return null;
        });
        if (p[0] == null) return new byte[0];
        pipe[0].close();
        finish(p[0], "mp3");
        byte[] b = Files.readAllBytes(out.toPath());
        heard = System.nanoTime() - t0;
        for (int q = 0; q + 1 < b.length; q += SOUND_FRAME) if (b[q] != -1 || (b[q + 1] & 0xe0) != 0xe0) throw new IOException("frames of different size");
        return b;
      } finally { x.release(); if (p[0] != null) p[0].destroy(); }
    }
  }

  // ─── scenes ───
  private void add(byte[] pic) throws Exception {
    check();
    if (pictures == thumbAt) thumb = thumb(pic);
    if (last != null) {
      if (pic != last) {
        long d = 0;
        for (int y = 0; y < H; y += 2) for (int i = y * W * 3, e = i + W * 3; i < e; i += 6) d += Math.abs((pic[i] & 255) - (last[i] & 255)) + Math.abs((pic[i + 1] & 255) - (last[i + 1] & 255)) + Math.abs((pic[i + 2] & 255) - (last[i + 2] & 255));
        if (d > 25L * 3 * (W / 2) * (H / 2)) cut = true;
      }
      if (cut && inScene >= SHORTEST || inScene >= longest) { flush(true); cut = false; }
    }
    if (scene == null) { long t = System.nanoTime(); while (!room.tryAcquire(1, java.util.concurrent.TimeUnit.SECONDS)) check(); held += System.nanoTime() - t; failed(); scene = new FileOutputStream(new File(dir, "scene" + scenes.size() + ".rgb")); }
    scene.write(pic);
    inScene++; pictures++;
    last = pic;
  }
  /** Stop early when a scene did not work. */
  private void failed() throws Exception { for (Future<Clip.Scene> s : scenes) if (s.isDone()) s.get(); }
  private void flush(boolean more) throws IOException {
    if (scene == null) return;
    scene.close();
    scene = null;
    int n = inScene, k = scenes.size();
    inScene = 0;
    scenes.add(workers.submit(() -> { long t = System.nanoTime(); try { return work(new File(dir, "scene" + k).getPath(), n, more); } finally { work.addAndGet(System.nanoTime() - t); room.release(); } }));
  }

  private File program(String name) { return new File(context.getApplicationInfo().nativeLibraryDir, "lib" + name + ".so"); }
  private Process start(List<String> args, Map<String, String> env) throws IOException {
    ProcessBuilder b = new ProcessBuilder(args);
    if (env != null) b.environment().putAll(env);
    Process p = b.start();
    synchronized (running) { running.add(p); }
    return p;
  }
  private void finish(Process p, String name) throws Exception {
    int code = p.waitFor();
    synchronized (running) { running.remove(p); }
    check();
    if (code != 0) throw new IOException(name + " failed (" + code + ")");
  }
  private String run(String name, Map<String, String> env, String... args) throws Exception {
    List<String> a = new ArrayList<>(Arrays.asList(program(name).getPath()));
    a.addAll(Arrays.asList(args));
    Process p = start(a, env);
    p.getOutputStream().close();
    StringBuilder s = new StringBuilder();
    byte[] b = new byte[65536];
    try (InputStream in = p.getInputStream()) { for (int r; (r = in.read(b)) > 0;) s.append(new String(b, 0, r, StandardCharsets.US_ASCII)); }
    finish(p, name);
    return s.toString();
  }

  private static byte[] read(String f) throws IOException { return Files.readAllBytes(new File(f).toPath()); }
  private File faces; // the face patterns, as a file for the program
  private synchronized String patterns() throws IOException {
    if (faces == null) { File f = new File(dir, "facefinder"); try (InputStream in = context.getAssets().open("facefinder")) { Files.copy(in, f.toPath()); } faces = f; }
    return faces.getPath();
  }

  private Clip.Scene work(String p, int n, boolean more) throws Exception {
    check();
    run("start", null, p + ".rgb", p + ".pal", p + ".start", p + ".idx");
    Files.write(new File(p + ".faces").toPath(), faceBoxes(run("faces", null, patterns(), p + ".rgb", "0", "" + n, "" + LOOK, "24"), n).getBytes(StandardCharsets.US_ASCII));
    int at = more ? Math.min(LOAD_AT, n - 1) : -1;
    Map<String, String> env = new java.util.HashMap<>();
    env.put("IMG", p + ".start"); env.put("PAL", p + ".pal"); env.put("FACES", p + ".faces"); env.put("FW", "" + FACE);
    env.put("K", "12"); env.put("MING", "3000"); env.put("SNAP", "1"); env.put("CUT", "" + CUT_COST);
    if (more) env.put("LESS", at + ":" + LOAD_COST);
    run("rects", env, p + ".rgb", "" + calls, p + ".bin");
    byte[] bin = read(p + ".bin"), pal = read(p + ".pal"), idx = read(p + ".idx"), few = Arrays.copyOf(idx, 384), pixels = Arrays.copyOfRange(idx, 384, idx.length);
    Clip.Scene s = new Clip.Scene();
    s.n = n;
    for (int q = 0; q < bin.length;) {
      int k = bin[q] & 255 | (bin[q + 1] & 255) << 8;
      byte[] b = Arrays.copyOfRange(bin, q, q + 2 + k * 4);
      if (s.frames.size() == at) b[1] |= (byte) (LOAD >> 8);
      s.frames.add(b);
      q += b.length;
    }
    if (s.frames.size() != n) throw new IOException("a scene came back incomplete");
    s.colours = new byte[1024];
    for (int i = 0; i < 256; i++) for (int j = 0; j < 3; j++) s.colours[i * 4 + j] = pal[i * 3 + 2 - j];
    s.upright = Clip.png(W, H, few, pixels);
    s.turned = Clip.png(H, W, few, Clip.quarter(pixels));
    for (String e : new String[] {".rgb", ".pal", ".start", ".idx", ".faces", ".bin"}) new File(p + e).delete();
    synchronized (this) { done += n; progress.at(Math.min(1, done / expected)); }
    return s;
  }

  /** 96 x 96 in 128 colours. The program for the start pictures does it: it gets one filled with copies. */
  private byte[] thumb(byte[] pic) throws Exception {
    byte[] all = new byte[SIZE], small = new byte[THUMB * THUMB], few;
    // the middle; the grid has 9:5, which is close enough to the true shape for so small a picture
    for (int y = 0; y < H; y++) for (int x = 0; x < W; x++) {
      int px = x % THUMB, py = y % THUMB, x0 = (W - H) / 2 + px * H / THUMB, x1 = (W - H) / 2 + (px + 1) * H / THUMB, y0 = py * H / THUMB, y1 = (py + 1) * H / THUMB;
      for (int j = 0; j < 3; j++) { int s = 0; for (int b = y0; b < y1; b++) for (int a = x0; a < x1; a++) s += pic[(b * W + a) * 3 + j] & 255; all[(y * W + x) * 3 + j] = (byte) (s / ((x1 - x0) * (y1 - y0))); }
    }
    String p = new File(dir, "thumb").getPath();
    Files.write(new File(p + ".rgb").toPath(), all);
    run("start", null, p + ".rgb", p + ".pal", p + ".start", p + ".idx");
    byte[] idx = read(p + ".idx");
    few = Arrays.copyOf(idx, 384);
    for (int y = 0; y < THUMB; y++) System.arraycopy(idx, 384 + y * W, small, y * THUMB, THUMB);
    return Clip.png(THUMB, THUMB, few, small);
  }

  // ─── faces: as in scenes.js ───
  private static double overlap(double[] a, double[] b) {
    double w = Math.min(a[2], b[2]) - Math.max(a[0], b[0]), h = Math.min(a[3], b[3]) - Math.max(a[1], b[1]), s = w * h;
    return w > 0 && h > 0 ? s / ((a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - s) : 0;
  }
  static String faceBoxes(String text, int n) {
    List<List<double[]>> found = new ArrayList<>(), boxes = new ArrayList<>();
    for (int k = 0; k < n; k += LOOK) found.add(new ArrayList<>());
    for (String l : text.split("\n")) if (!l.isEmpty()) {
      String[] t = l.split(" ");
      double r = Double.parseDouble(t[1]), c = Double.parseDouble(t[2]), z = Double.parseDouble(t[3]);
      found.get(Integer.parseInt(t[0]) / LOOK).add(new double[] {c - z / 2, r - z / 2, c + z / 2, r + z / 2, Double.parseDouble(t[4])});
    }
    for (int i = 0; i < found.size(); i++) {
      List<double[]> d = new ArrayList<>(), out = new ArrayList<>();
      int from = Math.max(0, i - 1), to = Math.min(found.size(), i + 2);
      for (int j = from; j < to; j++) d.addAll(found.get(j));
      d.sort((a, b) -> Double.compare(b[4], a[4]));
      while (!d.isEmpty()) {
        double[] best = d.get(0), mean = new double[4];
        double sum = 0;
        int m = 0;
        List<double[]> rest = new ArrayList<>();
        for (double[] q : d) if (q == best || overlap(best, q) > 0.2) { m++; sum += q[4]; for (int j = 0; j < 4; j++) mean[j] += q[j]; } else rest.add(q);
        d = rest;
        for (int j = 0; j < 4; j++) mean[j] /= m;
        if (sum / (to - from) > 3) out.add(mean);
      }
      boxes.add(out);
    }
    StringBuilder s = new StringBuilder();
    for (int k = 0; k < n; k++) for (double[] b : boxes.get(Math.min(boxes.size() - 1, (int) Math.round(k / (double) LOOK)))) {
      double e = (b[2] - b[0]) / 8;
      s.append(String.format(Locale.ROOT, "%d %d %d %d %d\n", k, (int) Math.max(0, Math.floor(b[0] - e)), (int) Math.max(0, Math.floor(b[1] - e)), (int) Math.min(W, Math.floor(b[2] + e)), (int) Math.min(H, Math.floor(b[3] + e))));
    }
    return s.toString();
  }
}
