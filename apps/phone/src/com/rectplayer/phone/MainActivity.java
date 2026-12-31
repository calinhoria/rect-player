package com.rectplayer.phone;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.Intent;
import android.content.res.ColorStateList;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.text.InputFilter;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.Menu;
import android.view.View;
import android.view.WindowInsets;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;
import android.widget.Button;
import android.widget.EditText;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.PopupMenu;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.TextView;
import java.io.IOException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.function.Consumer;

/** The videos for the watch: add, rename, delete, choose which ones belong on it. Sync on the watch does the rest.
 * Every video has its actions behind three dots; a long press selects several. */
public class MainActivity extends Activity {
  private static final int PICK = 2, TEXT = 0xffffffff, SOFT = 0xffa3a3ad, CARD = 0xff1d1d24, ACCENT = 0xffff5a5f;
  private LinearLayout list, top, picked;
  private final Set<String> chosen = new LinkedHashSet<>(); // ids; while there are any, a tap selects
  private final Map<String, View[]> busy = new HashMap<>(); // the line and the bar of what is being converted
  private String shown = ""; // what the list was made from
  private boolean menu;
  private OnBackInvokedCallback back;
  private TextView state, log, sum;
  private float d;

  @Override protected void onCreate(Bundle b) {
    super.onCreate(b);
    d = getResources().getDisplayMetrics().density;
    LinearLayout v = new LinearLayout(this), all = new LinearLayout(this);
    all.setOrientation(LinearLayout.VERTICAL);
    top = new LinearLayout(this);
    v.setOrientation(LinearLayout.VERTICAL);
    v.setPadding(px(20), 0, px(20), px(20));
    top.setPadding(px(20), 0, px(20), 0);
    top.setGravity(Gravity.CENTER_VERTICAL);
    ImageView i = new ImageView(this);
    i.setImageResource(R.drawable.icon);
    top.addView(i, new LinearLayout.LayoutParams(px(56), px(56)));
    TextView name = text("Rect Player", 26, TEXT, true);
    name.setPadding(px(14), 0, 0, 0);
    top.addView(name);
    all.addView(top, new LinearLayout.LayoutParams(-1, px(80)));
    picked = new LinearLayout(this);
    picked.setGravity(Gravity.CENTER_VERTICAL);
    picked.setPadding(px(8), 0, px(12), 0);
    picked.setVisibility(View.GONE);
    all.addView(picked, new LinearLayout.LayoutParams(-1, px(80)));
    state = text("", 15, 0xffffb245, false);
    v.addView(state);
    Button add = new Button(this);
    add.setText("Add videos");
    add.setAllCaps(false);
    add.setTextSize(18);
    add.setTextColor(TEXT);
    add.setBackground(round(ACCENT));
    add.setStateListAnimator(null);
    add.setOnClickListener((x) -> startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("video/*").putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true), PICK));
    LinearLayout.LayoutParams wide = new LinearLayout.LayoutParams(-1, px(56));
    wide.topMargin = px(4);
    v.addView(add, wide);
    list = new LinearLayout(this);
    list.setOrientation(LinearLayout.VERTICAL);
    v.addView(list);
    sum = text("", 15, SOFT, false);
    v.addView(sum);
    log = text("", 13, 0xff7d7d88, false);
    log.setTextIsSelectable(true);
    v.addView(log);
    ScrollView s = new ScrollView(this);
    s.addView(v);
    all.addView(s, new LinearLayout.LayoutParams(-1, 0, 1));
    if (Build.VERSION.SDK_INT >= 30) all.setOnApplyWindowInsetsListener((w, in) -> { // the app lies under the system bars
      android.graphics.Insets e = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
      w.setPadding(e.left, e.top, e.right, e.bottom);
      return in;
    });
    setContentView(all);
    if (Build.VERSION.SDK_INT >= 33) requestPermissions(new String[] {"android.permission.POST_NOTIFICATIONS"}, 1);
    if (b == null) shared(getIntent()); // not again after the screen was turned
  }
  @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); shared(i); }

  @SuppressWarnings("deprecation") private void shared(Intent i) {
    if (Intent.ACTION_SEND.equals(i.getAction())) { Uri u = i.getParcelableExtra(Intent.EXTRA_STREAM); if (u != null) add(u); }
    else if (Intent.ACTION_SEND_MULTIPLE.equals(i.getAction())) { List<Uri> all = i.getParcelableArrayListExtra(Intent.EXTRA_STREAM); if (all != null) for (Uri u : all) add(u); }
  }
  @Override protected void onActivityResult(int ask, int result, Intent i) {
    if (ask != PICK || result != RESULT_OK || i == null) return;
    ClipData c = i.getClipData();
    if (c != null) for (int k = 0; k < c.getItemCount(); k++) add(c.getItemAt(k).getUri());
    else if (i.getData() != null) add(i.getData());
  }
  /** Other apps may only hand over what they own, never a file of this app. */
  private void add(Uri u) { if ("content".equals(u.getScheme())) Videos.add(this, u); }

  private int px(int v) { return Math.round(v * d); }
  private GradientDrawable round(int color) { GradientDrawable g = new GradientDrawable(); g.setColor(color); g.setCornerRadius(px(16)); return g; }
  private TextView text(String t, int size, int color, boolean bold) {
    TextView w = new TextView(this);
    w.setText(t);
    w.setTextSize(size);
    w.setTextColor(color);
    if (bold) w.setTypeface(Typeface.DEFAULT_BOLD);
    w.setPadding(0, px(12), 0, 0);
    return w;
  }
  /** A row: picture, title, a line below, a bar while it is being converted, three dots. */
  private void row(String id, Bitmap picture, String title, String sub, int percent, Consumer<Menu> actions) {
    boolean on = chosen.contains(id);
    LinearLayout r = new LinearLayout(this), t = new LinearLayout(this);
    r.setGravity(Gravity.CENTER_VERTICAL);
    r.setPadding(px(10), px(10), px(4), px(10));
    GradientDrawable card = round(on ? 0xff3a2328 : CARD);
    if (on) card.setStroke(px(2), ACCENT);
    r.setBackground(card);
    r.setForeground(new RippleDrawable(ColorStateList.valueOf(0x22ffffff), null, round(TEXT)));
    if (picture != null) {
      ImageView i = new ImageView(this);
      i.setImageBitmap(picture);
      i.setBackground(round(CARD));
      i.setClipToOutline(true);
      r.addView(i, new LinearLayout.LayoutParams(px(60), px(60)));
    }
    t.setOrientation(LinearLayout.VERTICAL);
    t.setPadding(px(12), 0, px(8), 0);
    TextView a = text(title, 17, TEXT, true), b = text(sub, 14, SOFT, false);
    a.setPadding(0, 0, 0, px(2)); b.setPadding(0, 0, 0, 0);
    a.setMaxLines(2); a.setEllipsize(TextUtils.TruncateAt.END);
    t.addView(a); t.addView(b);
    if (percent >= 0) {
      ProgressBar p = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
      p.setProgress(percent);
      t.addView(p, new LinearLayout.LayoutParams(-1, -2));
      busy.put(id, new View[] {b, p});
    }
    r.addView(t, new LinearLayout.LayoutParams(0, -2, 1));
    TextView dots = sign(chosen.isEmpty() ? "⋮" : on ? "✓" : "", on ? ACCENT : SOFT, (chosen.isEmpty() ? "Actions for " : "Select ") + title);
    r.addView(dots, new LinearLayout.LayoutParams(px(48), px(56)));
    View.OnClickListener open = (x) -> {
      if (!chosen.isEmpty()) { choose(id); return; }
      PopupMenu m = new PopupMenu(this, dots, Gravity.END);
      actions.accept(m.getMenu());
      menu = true; // the list may not be made again under it
      m.setOnDismissListener((y) -> { menu = false; show(); });
      m.show();
    };
    r.setOnClickListener(open);
    dots.setOnClickListener(open);
    r.setOnLongClickListener((x) -> { choose(id); return true; });
    r.setSelected(on);
    LinearLayout.LayoutParams l = new LinearLayout.LayoutParams(-1, -2);
    l.topMargin = px(10);
    list.addView(r, l);
  }
  private TextView sign(String t, int color, String says) {
    TextView x = text(t, 24, color, true);
    x.setPadding(0, 0, 0, 0);
    x.setGravity(Gravity.CENTER);
    x.setContentDescription(says);
    return x;
  }
  private static void action(Menu m, String t, Runnable r) { m.add(t).setOnMenuItemClickListener((x) -> { r.run(); return true; }); }

  // ─── several at once ───
  private void choose(String id) { if (!chosen.remove(id)) chosen.add(id); show(); }
  private void leave() { chosen.clear(); show(); }
  /** The bar in place of the title: how many, all, delete. */
  private void bar(List<String> ids) {
    boolean on = !chosen.isEmpty();
    top.setVisibility(on ? View.GONE : View.VISIBLE);
    picked.setVisibility(on ? View.VISIBLE : View.GONE);
    if (Build.VERSION.SDK_INT >= 33) { // back leaves the selection first
      if (on && back == null) getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, back = this::leave);
      else if (!on && back != null) { getOnBackInvokedDispatcher().unregisterOnBackInvokedCallback(back); back = null; }
    }
    picked.removeAllViews();
    if (!on) return;
    TextView x = sign("✕", TEXT, "Stop selecting"), n = text(chosen.size() + " selected", 20, TEXT, true);
    x.setOnClickListener((w) -> leave());
    picked.addView(x, new LinearLayout.LayoutParams(px(52), px(56)));
    n.setPadding(px(4), 0, 0, 0);
    picked.addView(n, new LinearLayout.LayoutParams(0, -2, 1));
    boolean all = chosen.size() == ids.size();
    TextView a = word(all ? "None" : "All", SOFT), d = word("Delete", ACCENT);
    a.setOnClickListener((w) -> { if (all) leave(); else { chosen.addAll(ids); show(); } });
    d.setOnClickListener((w) -> deleteChosen());
    picked.addView(a);
    picked.addView(d);
  }
  private TextView word(String t, int color) {
    TextView w = text(t, 17, color, true);
    w.setGravity(Gravity.CENTER);
    w.setPadding(px(12), px(14), px(12), px(14));
    return w;
  }
  private void deleteChosen() {
    Set<String> ids = new HashSet<>(chosen);
    new AlertDialog.Builder(this).setMessage("Delete " + (ids.size() == 1 ? "this video" : ids.size() + " videos") + "? The next Sync also takes them off the watch. The original videos stay.").setNegativeButton("Keep", null).setPositiveButton("Delete", (x, y) -> {
      for (Videos.Job j : Videos.waiting()) if (ids.contains(j.id)) Videos.drop(j);
      for (Clip c : Videos.ready(this)) if (ids.contains(c.id())) c.file.delete();
      leave();
    }).show();
  }
  @SuppressWarnings("deprecation") @Override public void onBackPressed() { if (chosen.isEmpty()) super.onBackPressed(); else leave(); }

  private void rename(Clip c) {
    EditText e = new EditText(this);
    e.setText(c.title);
    e.setSelectAllOnFocus(true);
    e.setSingleLine();
    e.setFilters(new InputFilter[] {new InputFilter.LengthFilter(60)});
    new AlertDialog.Builder(this).setTitle("Rename").setView(e).setNegativeButton("Cancel", null).setPositiveButton("Save", (x, y) -> {
      String t = e.getText().toString().trim();
      if (t.isEmpty()) return;
      try { c.rename(t); } catch (IOException q) { Server.say("Not renamed: " + q.getMessage()); }
      show();
    }).show();
  }
  private void delete(Clip c) {
    new AlertDialog.Builder(this).setMessage("Delete \"" + c.title + "\"? The next Sync also takes it off the watch. The original video stays.").setNegativeButton("Keep", null).setPositiveButton("Delete", (x, y) -> { c.file.delete(); show(); }).show();
  }
  private static String doing(Videos.Job j) { return j.error != null ? j.error : j.work == null ? "Waiting" : "Converting, " + j.percent + "%"; }
  private void show() {
    state.setText(Server.state.equals("Ready") ? "" : Server.state);
    state.setVisibility(state.length() > 0 ? View.VISIBLE : View.GONE);
    log.setText(Server.log());
    if (menu) return;
    List<Videos.Job> jobs = Videos.waiting();
    List<Clip> clips = Videos.ready(this);
    List<String> ids = new ArrayList<>();
    StringBuilder now = new StringBuilder();
    for (Videos.Job j : jobs) { ids.add(j.id); now.append(j.id).append(j.error).append('\n'); }
    for (Clip c : clips) { ids.add(c.id()); now.append(c.id()).append(c.title).append(Videos.marked(this, "off", c.uid)).append(Videos.marked(this, "there", c.uid)).append('\n'); }
    chosen.retainAll(ids);
    now.append(chosen);
    // only the numbers have moved: leave the rows alone, a finger may be on one
    if (shown.equals(now.toString())) {
      for (Videos.Job j : jobs) { View[] v = busy.get(j.id); if (v != null) { ((TextView) v[0]).setText(doing(j)); ((ProgressBar) v[1]).setProgress(j.percent); } }
      return;
    }
    shown = now.toString();
    busy.clear();
    list.removeAllViews();
    bar(ids);
    for (Videos.Job j : jobs) row(j.id, null, j.title, doing(j), j.error != null ? -1 : j.percent, (m) -> action(m, j.error != null ? "Remove" : "Stop converting", () -> Videos.drop(j)));
    int n = 0, open = 0;
    long bytes = 0;
    for (Clip c : clips) {
      boolean on = !Videos.marked(this, "off", c.uid), there = Videos.marked(this, "there", c.uid);
      if (on) { n++; bytes += c.file.length(); }
      if (on != there) open++;
      row(c.id(), c.thumb(), c.title, String.format(Locale.ROOT, "%d:%02d, %.1f MB\n%s", (int) c.seconds / 60, (int) c.seconds % 60, c.file.length() / 1048576.0, on ? there ? "On the watch" : "Waits for Sync" : there ? "Leaves the watch at the next Sync" : "Only on the phone"), -1, (m) -> {
        action(m, on ? "Take off the watch" : "Put on the watch", () -> Videos.mark(this, "off", c.uid, on)); // shown when the menu closes
        action(m, "Rename", () -> rename(c));
        action(m, "Delete", () -> delete(c));
      });
    }
    sum.setText(n == 0 && open == 0 ? "Add a video. When it is converted, open Rect Player on the watch and tap Sync." : String.format(Locale.ROOT, "%d for the watch, %.1f MB. %s", n, bytes / 1048576.0, open > 0 ? "Open Rect Player on the watch and tap Sync." : "The watch has them all."));
  }

  @Override protected void onStart() {
    super.onStart();
    Server.changed = () -> runOnUiThread(this::show);
    startForegroundService(new Intent(this, Server.class));
    show();
  }
  @Override protected void onStop() { super.onStop(); Server.changed = null; }
}
