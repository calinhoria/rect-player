package com.rectplayer.phone;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketException;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/**
 * Offers the clips to Rect Player inside the Zepp app, at http://localhost:8790. Only this phone can reach the address.
 * GET /api/clips: the list. GET /clips/ID.dcv: a clip. POST /api/sync: what the
 * watch has, answered with what it should have; /api/has: one has arrived. POST /report: a line of text to show here; GET /log: all of them.
 * A foreground service, because the user is in the Zepp app while the clip is fetched.
 */
public class Server extends Service {
  static final int PORT = 8790;
  static final String STOP = "stop";
  static final StringBuilder lines = new StringBuilder();
  static volatile String state = "Starting...";
  static volatile Runnable changed;
  private volatile ServerSocket door;

  static synchronized void say(String t) {
    lines.insert(0, new SimpleDateFormat("HH:mm:ss", Locale.ROOT).format(new Date()) + "  " + t + "\n");
    if (lines.length() > 6000) lines.setLength(6000);
    tell();
  }
  static synchronized String log() { return lines.toString(); }
  static void tell() { Runnable r = changed; if (r != null) r.run(); }

  @Override public IBinder onBind(Intent i) { return null; }

  @Override public int onStartCommand(Intent i, int flags, int id) {
    if (i != null && STOP.equals(i.getAction())) { stopSelf(); return START_NOT_STICKY; }
    NotificationManager m = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
    m.createNotificationChannel(new NotificationChannel("on", "Ready for the watch", NotificationManager.IMPORTANCE_LOW));
    PendingIntent open = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
    PendingIntent stop = PendingIntent.getService(this, 1, new Intent(this, Server.class).setAction(STOP), PendingIntent.FLAG_IMMUTABLE);
    Notification n = new Notification.Builder(this, "on").setSmallIcon(R.drawable.small).setContentTitle("Rect Player")
        .setContentText("The watch can get your videos").setContentIntent(open).setOngoing(true)
        .addAction(new Notification.Action.Builder(null, "Stop", stop).build()).build();
    if (Build.VERSION.SDK_INT >= 29) startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC); else startForeground(1, n);
    if (door == null) new Thread(this::listen).start();
    return START_STICKY;
  }
  /** Android 15 ends such a service after six hours a day. */
  @Override public void onTimeout(int id, int type) { stopSelf(); }

  @Override public void onDestroy() {
    try { if (door != null) door.close(); } catch (IOException e) { /* closed is what we want */ }
    state = "Stopped";
    tell();
  }

  private void listen() {
    try (ServerSocket s = new ServerSocket(PORT, 8, InetAddress.getByName("127.0.0.1"))) {
      door = s;
      state = "Ready";
      tell();
      while (true) { Socket c = s.accept(); new Thread(() -> answer(c)).start(); }
    } catch (SocketException e) {
      if (door == null) { state = "Address in use: " + e.getMessage(); tell(); } // otherwise the service was stopped
    } catch (IOException e) { state = String.valueOf(e.getMessage()); tell(); }
    door = null;
  }

  private static String line(InputStream in) throws IOException {
    StringBuilder b = new StringBuilder();
    for (int c; (c = in.read()) >= 0 && c != '\n';) if (c != '\r') { b.append((char) c); if (b.length() > 8000) throw new IOException("line too long"); }
    return b.toString();
  }
  private static void send(OutputStream out, String code, String type, long n, String more) throws IOException {
    out.write(("HTTP/1.1 " + code + "\r\ncontent-type: " + type + "\r\ncontent-length: " + n + "\r\n" + more + "connection: close\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
  }

  private void answer(Socket c) {
    try (Socket s = c) {
      s.setSoTimeout(15000);
      InputStream in = new BufferedInputStream(s.getInputStream());
      OutputStream out = s.getOutputStream();
      String[] ask = line(in).split(" ");
      if (ask.length < 2) return;
      int n = 0;
      long from = 0;
      for (String h; !(h = line(in)).isEmpty();) {
        String l = h.toLowerCase(Locale.ROOT);
        if (l.startsWith("content-length:")) n = Integer.parseInt(l.substring(15).trim());
        if (l.matches("range: *bytes=\\d+-")) from = Long.parseLong(l.replaceAll("\\D", ""));
      }
      String path = ask[1].replaceAll("\\?.*", "");
      if (ask[0].equals("POST") && n >= 0 && n < 100000 && (path.equals("/report") || path.equals("/api/sync") || path.equals("/api/has"))) {
        byte[] b = new byte[n];
        for (int k = 0, got; k < n; k += got) if ((got = in.read(b, k, n - k)) < 0) return;
        String said = new String(b, StandardCharsets.UTF_8), back = "{}";
        if (path.equals("/report")) say(said.substring(0, Math.min(1000, said.length())));
        else if (path.equals("/api/sync")) back = Videos.sync(this, said);
        else { Videos.mark(this, "there", Integer.parseInt(said.trim()), true); tell(); }
        byte[] r = back.getBytes(StandardCharsets.UTF_8);
        send(out, "200 OK", "application/json", r.length, "");
        out.write(r);
      } else if (path.equals("/api/clips")) {
        byte[] b = Videos.json(this).getBytes(StandardCharsets.UTF_8);
        send(out, "200 OK", "application/json", b.length, "");
        out.write(b);
      } else if (path.matches("/clips/[a-z0-9]+\\.dcv") && new File(Videos.folder(this), path.substring(7)).isFile()) {
        File f = new File(Videos.folder(this), path.substring(7));
        try (InputStream file = new FileInputStream(f)) {
          long size = f.length(), t = System.nanoTime();
          if (from >= size) { send(out, "416 Range Not Satisfiable", "text/plain", 0, "content-range: bytes */" + size + "\r\n"); return; }
          for (long k = from; k > 0;) k -= file.skip(k);
          send(out, from > 0 ? "206 Partial Content" : "200 OK", "application/octet-stream", size - from, "accept-ranges: bytes\r\n" + (from > 0 ? "content-range: bytes " + from + "-" + (size - 1) + "/" + size + "\r\n" : ""));
          if (ask[0].equals("HEAD")) return;
          byte[] b = new byte[65536];
          for (int r; (r = file.read(b)) > 0;) out.write(b, 0, r);
          out.flush();
          say(String.format(Locale.ROOT, "Zepp took the clip: %.1f MB in %.1f s", (size - from) / 1048576.0, (System.nanoTime() - t) / 1e9));
        }
      } else if (path.equals("/log")) {
        byte[] b = log().getBytes(StandardCharsets.UTF_8);
        send(out, "200 OK", "text/plain; charset=utf-8", b.length, "");
        out.write(b);
      } else send(out, "404 Not Found", "text/plain", 0, "");
    } catch (Exception e) { say("Broken off: " + e.getMessage()); }
  }
}
