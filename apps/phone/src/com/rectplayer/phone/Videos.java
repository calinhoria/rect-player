package com.rectplayer.phone;

import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.os.PowerManager;
import android.provider.OpenableColumns;
import java.io.File;
import java.io.IOException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** The clips that are ready, and the videos that wait to be converted, one after the other. */
class Videos {
  static class Job {
    final String id = "v" + Long.toString(System.nanoTime(), 36), title;
    final Uri uri;
    ParcelFileDescriptor first; // keeps the right to read a shared video
    volatile int percent;
    volatile String error;
    volatile Converter work;
    Job(Uri u, String t) { uri = u; title = t; }
  }
  private static final List<Job> jobs = new ArrayList<>();
  private static Thread worker;

  static File folder(Context c) { File d = new File(c.getFilesDir(), "clips"); d.mkdirs(); return d; }
  static List<Clip> ready(Context c) {
    File[] f = folder(c).listFiles((d, n) -> n.endsWith(".dcv"));
    List<Clip> out = new ArrayList<>();
    if (f == null) return out;
    Arrays.sort(f, (a, b) -> Long.compare(b.lastModified(), a.lastModified()));
    for (File q : f) try { out.add(new Clip(q)); } catch (IOException e) { /* not one of ours */ }
    return out;
  }
  static synchronized List<Job> waiting() { return new ArrayList<>(jobs); }
  static synchronized boolean busy() { return worker != null; }

  private static String name(Context c, Uri u) {
    String n = null;
    try (Cursor q = c.getContentResolver().query(u, new String[] {OpenableColumns.DISPLAY_NAME}, null, null, null)) { if (q != null && q.moveToFirst()) n = q.getString(0); } catch (RuntimeException e) { /* it has none */ }
    if (n == null) n = u.getLastPathSegment();
    n = n == null ? "Video" : n.replaceAll("\\.[A-Za-z0-9]{2,4}$", "").replace('_', ' ').trim();
    if (!n.contains(" ")) n = n.replace('.', ' ');
    return n.isEmpty() ? "Video" : n.length() > 60 ? n.substring(0, 60).trim() : n;
  }
  static void add(Context context, Uri u) {
    Context c = context.getApplicationContext();
    Job j = new Job(u, name(c, u));
    try { j.first = c.getContentResolver().openFileDescriptor(u, "r"); if (j.first == null) throw new IOException("it is empty"); } catch (IOException | RuntimeException e) { j.error = "Cannot be opened: " + e.getMessage(); Server.say("\"" + j.title + "\": " + j.error); }
    synchronized (Videos.class) {
      jobs.add(j);
      if (worker == null && j.error == null) { worker = new Thread(() -> run(c)); worker.start(); }
    }
    Server.tell();
  }
  static void drop(Job j) {
    synchronized (Videos.class) { jobs.remove(j); }
    Converter w = j.work;
    if (w != null) w.stop = true;
    close(j);
    Server.tell();
  }
  private static void close(Job j) { try { if (j.first != null) j.first.close(); } catch (IOException e) { /* closed is what we want */ } }

  private static void run(Context c) {
    PowerManager.WakeLock awake = c.getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "rect:convert");
    awake.acquire(6 * 3600 * 1000L);
    try {
      while (true) {
        Job j = null;
        synchronized (Videos.class) {
          for (Job q : jobs) if (q.error == null) { j = q; break; }
          if (j == null) { worker = null; break; }
        }
        convert(c, j);
      }
    } finally { awake.release(); Server.tell(); }
  }
  private static void convert(Context c, Job j) {
    long t = System.nanoTime();
    // a file of its own for every reader: they must not share a position. /proc gives one for a shared video too
    Converter.Source s = () -> {
      try { ParcelFileDescriptor f = c.getContentResolver().openFileDescriptor(j.uri, "r"); if (f != null) return f; } catch (SecurityException e) { /* the right to it has ended, but the first one is still open */ }
      return ParcelFileDescriptor.open(new File("/proc/self/fd/" + j.first.getFd()), ParcelFileDescriptor.MODE_READ_ONLY);
    };
    Converter w = new Converter(c, s, (part) -> { int p = (int) (part * 100); if (p != j.percent) { j.percent = p; Server.tell(); } });
    j.work = w;
    File to = new File(folder(c), j.id + ".dcv");
    try {
      synchronized (Videos.class) { if (!jobs.contains(j)) return; }
      w.convert(to, j.title);
      synchronized (Videos.class) { if (!jobs.remove(j)) to.delete(); } // taken back in the last moment
      Clip k = new Clip(to);
      double took = (System.nanoTime() - t) / 1e9;
      Server.say(String.format(Locale.ROOT, "Converted \"%s\": %.0f s of video in %.0f s, %.1f MB%s", j.title, k.seconds, took, to.length() / 1048576.0, w.note.isEmpty() ? "" : ", " + w.note));
      Server.say("  " + w.spent);
    } catch (Exception | OutOfMemoryError | UnsatisfiedLinkError e) {
      if (!(e instanceof Converter.Stopped) && waiting().contains(j)) { j.error = e.getMessage() == null ? e.toString() : e.getMessage(); Server.say("Not converted, \"" + j.title + "\": " + j.error); }
    } finally { close(j); }
  }

  // ─── what belongs on the watch ───
  /** Numbers kept between starts. "off": not for the watch. "there": on the watch, as far as we were told. */
  private static Set<String> kept(Context c, String k) { return new HashSet<>(c.getSharedPreferences("sync", 0).getStringSet(k, new HashSet<>())); }
  private static void keep(Context c, String k, Set<String> v) { c.getSharedPreferences("sync", 0).edit().putStringSet(k, v).commit(); }
  static synchronized boolean marked(Context c, String k, int uid) { return kept(c, k).contains("" + uid); }
  static synchronized void mark(Context c, String k, int uid, boolean yes) { Set<String> v = kept(c, k); if (yes) v.add("" + uid); else v.remove("" + uid); keep(c, k, v); }

  private static JSONArray list(Context c, boolean forWatch) throws JSONException {
    JSONArray a = new JSONArray();
    for (Clip k : ready(c)) if (!forWatch || !marked(c, "off", k.uid)) a.put(new JSONObject().put("id", k.id()).put("uid", k.uid).put("title", k.title).put("state", "ready").put("length", Math.round(k.seconds)).put("bytes", k.file.length()));
    for (Job j : waiting()) if (j.error == null) a.put(new JSONObject().put("id", j.id).put("title", j.title).put("state", "busy").put("done", j.percent));
    return a;
  }
  static String json(Context c) throws JSONException { return new JSONObject().put("clips", list(c, false)).toString(); }
  /** The watch says what it has and what was deleted there, and hears what it should have. */
  static String sync(Context c, String said) throws JSONException {
    JSONObject q = new JSONObject(said);
    JSONArray have = q.optJSONArray("have"), gone = q.optJSONArray("gone");
    Set<String> there = new HashSet<>();
    for (int k = 0; have != null && k < have.length(); k++) there.add("" + have.getInt(k));
    for (int k = 0; gone != null && k < gone.length(); k++) mark(c, "off", gone.getInt(k), true);
    JSONArray want = list(c, true);
    Set<String> stay = new HashSet<>();
    for (int k = 0; k < want.length(); k++) if (want.getJSONObject(k).has("uid")) stay.add("" + want.getJSONObject(k).getInt("uid"));
    if (!stay.isEmpty()) there.retainAll(stay); // the watch deletes the others now; before it deletes all of them it asks
    synchronized (Videos.class) { keep(c, "there", there); }
    Server.tell();
    return new JSONObject().put("clips", want).toString();
  }
}
