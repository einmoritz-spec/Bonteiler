package de.bonteiler.app;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.content.ActivityNotFoundException;
import android.content.ComponentName;
import android.content.ContentResolver;
import android.content.Intent;
import android.database.Cursor;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;
import android.window.OnBackInvokedDispatcher;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

/**
 * Zeigt die Web-App und verbindet sie mit dem Widget. Gegenstück ist native.js: dort heißt
 * {@link Bridge} „BonteilerApp“, und window.bonteilerWake() holt ab, was hier wartet.
 */
public class MainActivity extends Activity {
    static final String UPLOAD = "de.bonteiler.app.UPLOAD";
    static final String LIST = "de.bonteiler.app.LIST";
    private static final int PICK_FOR_PAGE = 1, PICK_BONS = 2, SAVE = 3;
    private static final int MAX_BYTES = 20 * 1024 * 1024;

    private WebView web;
    private View offline;
    private ValueCallback<Uri[]> pageCallback;
    private String saveText;
    private boolean fromWidget;
    private final List<Uri> inbox = new ArrayList<>(); // geteilte und gewählte PDFs, bis die Seite sie abholt
    private String view = "";                          // Seite, die als Nächstes aufgehen soll

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(getColor(R.color.bg));
        web = new WebView(this);
        web.setBackgroundColor(getColor(R.color.bg));
        root.addView(web);
        root.addView(offline = offlineView());
        setContentView(root);
        root.setOnApplyWindowInsetsListener((v, in) -> {
            Insets i = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.ime() | WindowInsets.Type.displayCutout());
            v.setPadding(i.left, i.top, i.right, i.bottom);
            return WindowInsets.CONSUMED;
        });

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        web.addJavascriptInterface(new Bridge(), "BonteilerApp");
        web.setWebViewClient(new WebViewClient() {
            // Nur Bonteiler selbst darf hier laden, denn nur Bonteiler darf an die Brücke
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                if (r.getUrl().toString().startsWith(BuildConfig.START_URL)) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, r.getUrl())); } catch (ActivityNotFoundException ignored) {}
                return true;
            }
            @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
                if (r.isForMainFrame()) { web.setVisibility(View.INVISIBLE); offline.setVisibility(View.VISIBLE); }
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (pageCallback != null) pageCallback.onReceiveValue(null);
                pageCallback = cb;
                boolean pdf = String.join(",", p.getAcceptTypes()).contains("pdf");
                if (!pick(PICK_FOR_PAGE, pdf ? "application/pdf" : "*/*", p.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE)) pageCallback = null;
                return true;
            }
        });
        if (Build.VERSION.SDK_INT >= 33) getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::goBack);

        // Nach einer Wiederherstellung hängt noch der alte Intent dran, der ist aber schon erledigt
        if (b == null) take(getIntent());
        web.loadUrl(BuildConfig.START_URL);
    }

    @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); setIntent(i); take(i); wake(); }
    @Override protected void onResume() { super.onResume(); web.onResume(); wake(); }
    @Override protected void onPause() { web.onPause(); super.onPause(); }
    @Override protected void onDestroy() { web.destroy(); super.onDestroy(); }
    @SuppressLint("GestureBackNavigation") // nur Android 12, ab 13 gilt der Callback aus onCreate
    @Override public void onBackPressed() { goBack(); }

    private void goBack() {
        web.evaluateJavascript("(() => { const d = document.querySelector('#sheet'); d?.close(); return !!d; })()", closed -> {
            if ("true".equals(closed)) return;
            if (web.canGoBack()) web.goBack(); else moveTaskToBack(true);
        });
    }

    private void wake() { web.evaluateJavascript("window.bonteilerWake?.()", null); }

    /* ---------- Was von außen kommt ---------- */
    private void take(Intent i) {
        if (i == null || i.getAction() == null || (i.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return;
        switch (i.getAction()) {
            case UPLOAD: fromWidget = true; pick(PICK_BONS, "application/pdf", true); break;
            case LIST: synchronized (inbox) { view = "list"; } break;
            case Intent.ACTION_SEND: collect(stream(i)); break;
            case Intent.ACTION_SEND_MULTIPLE: {
                ArrayList<Uri> all = i.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
                if (all != null) for (Uri u : all) collect(u);
                break;
            }
            case Intent.ACTION_VIEW: collect(i.getData()); break;
        }
    }

    private static Uri stream(Intent i) { return i.getParcelableExtra(Intent.EXTRA_STREAM); }

    // Nur content://, damit keine fremde App eigene Dateien von Bonteiler unterschiebt
    private void collect(Uri u) {
        if (u == null || !ContentResolver.SCHEME_CONTENT.equals(u.getScheme())) return;
        synchronized (inbox) { inbox.add(u); }
    }

    private boolean pick(int code, String type, boolean many) {
        try {
            startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                .setType(type).putExtra(Intent.EXTRA_ALLOW_MULTIPLE, many), code);
            return true;
        } catch (ActivityNotFoundException e) { return false; }
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        List<Uri> picked = new ArrayList<>();
        if (result == RESULT_OK && data != null) {
            if (data.getClipData() != null) for (int n = 0; n < data.getClipData().getItemCount(); n++) picked.add(data.getClipData().getItemAt(n).getUri());
            else if (data.getData() != null) picked.add(data.getData());
        }
        if (code == PICK_FOR_PAGE && pageCallback != null) {
            pageCallback.onReceiveValue(picked.isEmpty() ? null : picked.toArray(new Uri[0]));
            pageCallback = null;
        } else if (code == PICK_BONS) {
            for (Uri u : picked) collect(u);
            if (picked.isEmpty() && fromWidget) moveTaskToBack(true); // abgebrochen: zurück zum Startbildschirm
            else wake();
            fromWidget = false;
        } else if (code == SAVE) {
            if (!picked.isEmpty() && saveText != null) write(picked.get(0), saveText);
            saveText = null;
        }
    }

    private void write(Uri to, String text) {
        try (OutputStream out = getContentResolver().openOutputStream(to, "wt")) {
            out.write(text.getBytes(StandardCharsets.UTF_8));
            Toast.makeText(this, R.string.saved, Toast.LENGTH_SHORT).show();
        } catch (IOException | RuntimeException e) {
            Toast.makeText(this, R.string.save_failed, Toast.LENGTH_LONG).show();
        }
    }

    private String nameOf(Uri u) {
        try (Cursor c = getContentResolver().query(u, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (c != null && c.moveToFirst() && c.getString(0) != null) return c.getString(0);
        } catch (RuntimeException ignored) {}
        return "bon.pdf";
    }

    private byte[] read(Uri u) throws IOException {
        try (InputStream in = getContentResolver().openInputStream(u)) {
            if (in == null) throw new IOException();
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            for (int n; (n = in.read(buf)) > 0; ) {
                out.write(buf, 0, n);
                if (out.size() > MAX_BYTES) throw new IOException("zu groß");
            }
            return out.toByteArray();
        }
    }

    /* ---------- Ohne Internet beim ersten Start ---------- */
    private View offlineView() {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        TextView t = new TextView(this);
        t.setText(R.string.offline); t.setTextColor(getColor(R.color.muted)); t.setGravity(Gravity.CENTER);
        Button again = new Button(this);
        again.setText(R.string.retry);
        again.setOnClickListener(v -> { offline.setVisibility(View.GONE); web.setVisibility(View.VISIBLE); web.loadUrl(BuildConfig.START_URL); });
        box.addView(t);
        box.addView(again, new LinearLayout.LayoutParams(-2, -2));
        box.setVisibility(View.GONE);
        return box;
    }

    /** Läuft auf einem eigenen Thread der WebView. */
    private final class Bridge {
        @JavascriptInterface public String pending() { return Store.pending(MainActivity.this); }

        @JavascriptInterface public void publish(String json, String ack) {
            try { Store.publish(MainActivity.this, json, Long.parseLong(ack)); } catch (JSONException | NumberFormatException e) { return; }
            ListWidget.refresh(MainActivity.this);
        }

        /** Seite, die aufgehen soll, oder leer. */
        @JavascriptInterface public String takeView() { synchronized (inbox) { String v = view; view = ""; return v; } }

        /** [{name, data}] mit den PDFs in Base64 */
        @JavascriptInterface public String takeFiles() {
            List<Uri> all;
            synchronized (inbox) { all = new ArrayList<>(inbox); inbox.clear(); }
            JSONArray out = new JSONArray();
            for (Uri u : all) {
                try { out.put(new JSONObject().put("name", nameOf(u)).put("data", Base64.encodeToString(read(u), Base64.NO_WRAP))); }
                catch (IOException | JSONException | RuntimeException e) {
                    runOnUiThread(() -> Toast.makeText(MainActivity.this, R.string.read_failed, Toast.LENGTH_LONG).show());
                }
            }
            return out.toString();
        }

        @JavascriptInterface public void saveFile(String name, String text) {
            runOnUiThread(() -> {
                saveText = text;
                try {
                    startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                        .setType("application/json").putExtra(Intent.EXTRA_TITLE, name), SAVE);
                } catch (ActivityNotFoundException e) { Toast.makeText(MainActivity.this, R.string.save_failed, Toast.LENGTH_LONG).show(); }
            });
        }

        @JavascriptInterface public void pinWidget() {
            runOnUiThread(() -> getSystemService(AppWidgetManager.class)
                .requestPinAppWidget(new ComponentName(MainActivity.this, ListWidget.class), null, null));
        }

        /** Hell oder Dunkel aus den Einstellungen gilt auch für den Rand um die Seite. */
        @JavascriptInterface public void theme(String color, boolean dark) {
            runOnUiThread(() -> {
                int c;
                try { c = android.graphics.Color.parseColor(color); } catch (IllegalArgumentException e) { return; }
                ((View) web.getParent()).setBackgroundColor(c);
                web.setBackgroundColor(c);
                int light = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                getWindow().getInsetsController().setSystemBarsAppearance(dark ? 0 : light, light);
            });
        }
    }
}
