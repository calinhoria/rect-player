package com.rectplayer.phone;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import java.io.ByteArrayOutputStream;
import java.io.DataOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.RandomAccessFile;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.List;
import java.util.zip.CRC32;
import java.util.zip.Deflater;

/** The DCV3 file (docs/FORMAT.md): putting it together, and reading its title and length. */
class Clip {
  static final int W = 432, H = 240, HEAD = 64, MAGIC = 0x33564344;
  static class Scene { int n; List<byte[]> frames = new ArrayList<>(); byte[] colours, upright, turned; }

  final File file;
  String title = "";
  double seconds;
  int uid; // the same number in the copy on the watch: that is how Sync knows it
  Clip(File f) throws IOException {
    file = f;
    try (RandomAccessFile r = new RandomAccessFile(f, "r")) {
      byte[] b = new byte[HEAD];
      r.readFully(b);
      ByteBuffer h = ByteBuffer.wrap(b).order(ByteOrder.LITTLE_ENDIAN);
      if (h.getInt(0) != MAGIC) throw new IOException("not a clip");
      seconds = h.getInt(12) * 1000.0 / Math.max(1, h.getShort(10) & 0xffff);
      byte[] t = new byte[Math.min(200, Math.max(0, h.getInt(60)))];
      r.seek(h.getInt(56));
      r.readFully(t);
      title = new String(t, StandardCharsets.UTF_8);
      uid = h.getInt(44);
    }
    if (uid == 0) { uid = number(); change((r) -> { r.seek(44); r.write(little(uid)); }); } // made before clips had one
  }
  static int number() { return 1 + new SecureRandom().nextInt(Integer.MAX_VALUE - 1); }
  private static byte[] little(int v) { return ByteBuffer.allocate(4).order(ByteOrder.LITTLE_ENDIAN).putInt(v).array(); }
  private interface Edit { void on(RandomAccessFile r) throws IOException; }
  private void change(Edit e) throws IOException {
    long t = file.lastModified(); // the list is sorted by it
    try (RandomAccessFile r = new RandomAccessFile(file, "rw")) { e.on(r); }
    file.setLastModified(t);
  }
  /** The title is the last thing in the file. */
  void rename(String to) throws IOException {
    byte[] t = to.getBytes(StandardCharsets.UTF_8);
    change((r) -> {
      byte[] b = new byte[4];
      r.seek(56); r.readFully(b);
      int at = ByteBuffer.wrap(b).order(ByteOrder.LITTLE_ENDIAN).getInt();
      r.seek(at); r.write(t); r.setLength(at + t.length);
      r.seek(60); r.write(little(t.length));
    });
    title = to;
  }
  Bitmap thumb() {
    try (RandomAccessFile r = new RandomAccessFile(file, "r")) {
      byte[] b = new byte[8];
      r.seek(48); r.readFully(b);
      ByteBuffer h = ByteBuffer.wrap(b).order(ByteOrder.LITTLE_ENDIAN);
      int at = h.getInt(), n = h.getInt();
      if (n <= 0 || n > 200000) return null;
      byte[] png = new byte[n];
      r.seek(at); r.readFully(png);
      return BitmapFactory.decodeByteArray(png, 0, n);
    } catch (IOException e) { return null; }
  }
  String id() { return file.getName().replace(".dcv", ""); }

  private static void chunk(DataOutputStream o, String type, byte[] d) throws IOException {
    byte[] t = type.getBytes(StandardCharsets.US_ASCII);
    CRC32 c = new CRC32();
    c.update(t); c.update(d);
    o.writeInt(d.length); o.write(t); o.write(d); o.writeInt((int) c.getValue());
  }
  /** A PNG with a palette. */
  static byte[] png(int w, int h, byte[] palette, byte[] pixels) throws IOException {
    byte[] raw = new byte[(w + 1) * h], b = new byte[65536];
    for (int y = 0; y < h; y++) System.arraycopy(pixels, y * w, raw, y * (w + 1) + 1, w);
    Deflater z = new Deflater(9);
    z.setInput(raw); z.finish();
    ByteArrayOutputStream packed = new ByteArrayOutputStream(), out = new ByteArrayOutputStream();
    while (!z.finished()) packed.write(b, 0, z.deflate(b));
    z.end();
    DataOutputStream o = new DataOutputStream(out);
    o.write(new byte[] {(byte) 137, 80, 78, 71, 13, 10, 26, 10});
    chunk(o, "IHDR", ByteBuffer.allocate(13).putInt(w).putInt(h).put((byte) 8).put((byte) 3).array());
    chunk(o, "PLTE", palette); chunk(o, "IDAT", packed.toByteArray()); chunk(o, "IEND", new byte[0]);
    return out.toByteArray();
  }
  /** A quarter clockwise. */
  static byte[] quarter(byte[] a) {
    byte[] b = new byte[W * H];
    for (int y = 0; y < H; y++) for (int x = 0; x < W; x++) b[x * H + H - 1 - y] = a[y * W + x];
    return b;
  }

  private static int al(int x) { return (x + 3) & ~3; }
  static void write(File to, List<Scene> scenes, double fps, int w, int h, byte[] sound, int soundFrame, byte[] thumb, String title) throws IOException {
    int n = 0, bytes = 0, most = 0;
    for (Scene s : scenes) { n += s.n; for (byte[] f : s.frames) { bytes += f.length; most = Math.max(most, f.length); } }
    byte[] name = title.getBytes(StandardCharsets.UTF_8);
    int table = HEAD + scenes.size() * 24, data = table + (n + 1) * 4, at = al(data + bytes), k = scenes.size();
    int[][] places = new int[k][];
    for (int i = 0; i < k; i++) { int up = at + 1024, turned = up + al(scenes.get(i).upright.length); places[i] = new int[] {at, up, turned}; at = turned + al(scenes.get(i).turned.length); }
    int pSound = at, pThumb = al(pSound + sound.length), pName = al(pThumb + thumb.length);
    ByteBuffer o = ByteBuffer.allocate(pName + name.length).order(ByteOrder.LITTLE_ENDIAN);
    o.putInt(0, MAGIC).putShort(4, (short) W).putShort(6, (short) H).putShort(8, (short) Math.round(fps * 100)).putShort(10, (short) Math.round(fps * 1000)).putInt(12, n);
    o.putInt(16, sound.length > 0 ? pSound : 0).putInt(20, sound.length).putInt(24, data).putShort(28, (short) k);
    o.putShort(32, (short) soundFrame).putShort(34, (short) 3600).putShort(36, (short) w).putShort(38, (short) h).putInt(40, most).putInt(44, number());
    o.putInt(48, thumb.length > 0 ? pThumb : 0).putInt(52, thumb.length).putInt(56, pName).putInt(60, name.length);
    int first = 0, t = table, p = data;
    for (int i = 0; i < k; i++) {
      Scene s = scenes.get(i);
      int[] row = {first, places[i][0], places[i][1], s.upright.length, places[i][2], s.turned.length};
      for (int j = 0; j < 6; j++) o.putInt(HEAD + i * 24 + j * 4, row[j]);
      first += s.n;
      for (byte[] f : s.frames) { o.putInt(t, p); t += 4; put(o, p, f); p += f.length; }
      put(o, places[i][0], s.colours); put(o, places[i][1], s.upright); put(o, places[i][2], s.turned);
    }
    o.putInt(t, p);
    put(o, pSound, sound); put(o, pThumb, thumb); put(o, pName, name);
    File part = new File(to.getPath() + ".part");
    try (FileOutputStream f = new FileOutputStream(part)) { f.write(o.array()); }
    if (!part.renameTo(to)) throw new IOException("cannot save the clip");
  }
  private static void put(ByteBuffer o, int at, byte[] b) { o.position(at); o.put(b); }
}
