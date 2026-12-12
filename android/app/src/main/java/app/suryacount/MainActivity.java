package app.suryacount;

import android.Manifest;
import android.app.Activity;
import android.content.ClipData;
import android.content.Intent;
import android.net.Uri;
import android.util.Base64;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.speech.tts.TextToSpeech;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.widget.FrameLayout;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.core.content.FileProvider;
import androidx.webkit.WebViewAssetLoader;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.util.Locale;

/** A thin shell: shows the bundled web app, hands it the camera, and speaks the count. */
public class MainActivity extends Activity {
    private static final String START_URL = "https://appassets.androidplatform.net/web/index.html";
    private WebView web;
    private volatile boolean backWanted = false;   // a page of the app wants the back button (Settings is open)
    private Object backCallback = null;            // android.window.OnBackInvokedCallback on Android 13 and later
    private TextToSpeech tts;
    private boolean ttsReady;
    private PermissionRequest pendingRequest;
    private FrameLayout root;
    private android.webkit.ValueCallback<Uri[]> pendingFiles;
    private String pendingSave;
    private static final int REQ_OPEN = 11, REQ_SAVE = 12, REQ_HEALTH = 13;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        // the volume buttons change the app's voice (media volume), not the ringer, even between words
        setVolumeControlStream(android.media.AudioManager.STREAM_MUSIC);
        if (webViewTooOld()) { showUpdateWebView(); return; }

        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#FFF8EE"));
        // The WebView sits inside a padded frame so its content never slides under the status bar.
        root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#FFF8EE"));
        root.addView(web, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        setContentView(root);
        root.setOnApplyWindowInsetsListener((v, insets) -> {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                android.graphics.Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            } else {
                v.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                        insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            }
            return insets;
        });

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        // the page needs only its own bundled files: no phone files, no other apps' content, no location
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setGeolocationEnabled(false);
        WebView.setWebContentsDebuggingEnabled(false);

        final WebViewAssetLoader loader = new WebViewAssetLoader.Builder()
                .addPathHandler("/", new AssetHandler())
                .build();
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return loader.shouldInterceptRequest(request.getUrl());
            }

            /** The page's process died (low memory, a graphics driver fault): start the screen again
             *  instead of letting the whole app close. The rounds so far come back from the draft. */
            @Override
            public boolean onRenderProcessGone(WebView view, android.webkit.RenderProcessGoneDetail detail) {
                if (view == web) {
                    root.removeView(web);
                    web.destroy();
                    web = null;
                    recreate();
                }
                return true;
            }

            /** The app never browses: an email link opens the phone's mail app, anything else is refused. */
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if ("appassets.androidplatform.net".equals(url.getHost())) return false;
                if ("mailto".equals(url.getScheme())) {
                    try {
                        startActivity(new Intent(Intent.ACTION_SENDTO, url));
                    } catch (RuntimeException e) {
                        android.util.Log.e("SuryaMail", "no mail app", e);
                    }
                }
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                runOnUiThread(() -> handleCameraRequest(request));
            }

            /** "Restore progress": lets the user pick the file they saved earlier. */
            @Override
            public boolean onShowFileChooser(WebView v, android.webkit.ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (pendingFiles != null) pendingFiles.onReceiveValue(null);
                pendingFiles = callback;
                try {
                    Intent pick = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                    pick.addCategory(Intent.CATEGORY_OPENABLE);
                    pick.setType("*/*");
                    startActivityForResult(pick, REQ_OPEN);
                } catch (RuntimeException e) {
                    pendingFiles = null;
                    callback.onReceiveValue(null);
                }
                return true;
            }

            /** The page's console messages are not written to the phone's log. */
            @Override
            public boolean onConsoleMessage(android.webkit.ConsoleMessage m) {
                return true;
            }
        });
        web.addJavascriptInterface(new Bridge(), "AndroidBridge");

        tts = new TextToSpeech(this, status -> {
            ttsReady = status == TextToSpeech.SUCCESS;
            // a little slower and lower than normal, so the phone voice sounds calm
            if (ttsReady) { tts.setSpeechRate(0.9f); tts.setPitch(0.95f); }
        });

        // nothing saved (or the page crashed and left no state): load the app fresh
        if (savedInstanceState == null || web.restoreState(savedInstanceState) == null) web.loadUrl(START_URL);
    }

    /** The pose engine needs Chrome/WebView 91 or newer (WebAssembly SIMD, ES modules). */
    private boolean webViewTooOld() {
        try {
            android.content.pm.PackageInfo p = androidx.webkit.WebViewCompat.getCurrentWebViewPackage(this);
            if (p == null || p.versionName == null) return false;
            int major = Integer.parseInt(p.versionName.split("\\.")[0]);
            return major < 91;
        } catch (RuntimeException e) { return false; }
    }

    /** A plain screen instead of a blank page on phones whose Android System WebView is too old. */
    private void showUpdateWebView() {
        android.widget.LinearLayout box = new android.widget.LinearLayout(this);
        box.setOrientation(android.widget.LinearLayout.VERTICAL);
        int pad = (int) (28 * getResources().getDisplayMetrics().density);
        box.setPadding(pad, pad * 2, pad, pad);
        box.setBackgroundColor(Color.parseColor("#FFF8EE"));
        android.widget.TextView text = new android.widget.TextView(this);
        text.setTextSize(19);
        text.setTextColor(Color.parseColor("#3A1E0A"));
        text.setText(getString(R.string.update_webview));
        android.widget.Button go = new android.widget.Button(this);
        go.setText(getString(R.string.update_webview_button));
        go.setOnClickListener(v -> {
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=com.google.android.webview")));
            } catch (RuntimeException e) { /* no Play Store */ }
        });
        box.addView(text);
        box.addView(go);
        setContentView(box);
    }

    private void handleCameraRequest(PermissionRequest request) {
        boolean wantsCamera = false;
        for (String r : request.getResources()) {
            if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r)) wantsCamera = true;
        }
        if (!wantsCamera) { request.deny(); return; }
        if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
            request.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
        } else {
            if (pendingRequest != null) pendingRequest.deny();     // an older request is answered first
            pendingRequest = request;
            requestPermissions(new String[]{Manifest.permission.CAMERA}, 1);
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        boolean granted = grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED;
        // notifications refused: the web page turns the reminder switch off and says why
        if (requestCode == 2 && !granted) callPage("window.onNotifyDenied && window.onNotifyDenied()");
        if (requestCode != 1 || pendingRequest == null) return;
        if (granted) {
            pendingRequest.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
        } else {
            pendingRequest.deny();
            // "don't ask again": Android no longer shows the question, so the page offers the app's settings
            if (!shouldShowRequestPermissionRationale(Manifest.permission.CAMERA))
                callPage("window.onCameraBlocked && window.onCameraBlocked()");
        }
        pendingRequest = null;
    }

    private void callPage(String js) {
        runOnUiThread(() -> { if (web != null) web.evaluateJavascript(js, null); });
    }

    private void sendBack() {
        if (web != null) web.evaluateJavascript("window.onBack && window.onBack()", null);
    }

    /** Android 12 and earlier: the back button closes the Settings page while it is open. */
    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (backWanted) {
            sendBack();
            return;
        }
        super.onBackPressed();
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        Uri uri = resultCode == RESULT_OK && data != null ? data.getData() : null;
        if (requestCode == REQ_OPEN) {
            if (pendingFiles != null) pendingFiles.onReceiveValue(uri == null ? null : new Uri[]{uri});
            pendingFiles = null;
        } else if (requestCode == REQ_HEALTH) {
            boolean ok;
            String info;
            try {
                java.util.Set<String> got = HealthStore.permissionContract().parseResult(resultCode, data);
                ok = HealthStore.allGranted(got);
                info = "result " + resultCode + ", granted " + got.size() + " after " + (System.currentTimeMillis() - healthAskedAt) + " ms";
            } catch (RuntimeException e) { ok = false; info = e.getClass().getSimpleName() + ": " + e.getMessage(); }
            final String why = info;
            if (ok) healthResult(true, why);
            else HealthStore.checkGranted(this, g -> { healthResult(g, why); return kotlin.Unit.INSTANCE; });
        } else if (requestCode == REQ_SAVE) {
            String text = pendingSave;
            pendingSave = null;
            if (uri == null || text == null) return;       // the user backed out
            boolean ok = false;
            try (java.io.OutputStream out = getContentResolver().openOutputStream(uri)) {
                if (out != null) {
                    out.write(text.getBytes(java.nio.charset.StandardCharsets.UTF_8));
                    ok = true;
                }
            } catch (IOException | RuntimeException e) {
                android.util.Log.e("SuryaSave", "save failed", e);
            }
            if (web != null) web.evaluateJavascript("window.onFileSaved && window.onFileSaved(" + ok + ")", null);
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        // tell the web app it is on screen again so it can refresh today's numbers
        if (web != null) web.evaluateJavascript("window.dispatchEvent(new Event('focus')); window.appResumed && window.appResumed()", null);
    }

    @Override
    protected void onPause() {
        // practice pauses (camera let go) instead of ending when the app leaves the screen
        if (web != null) web.evaluateJavascript("window.appPaused && window.appPaused()", null);
        super.onPause();
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (web != null) web.saveState(outState);
    }

    @Override
    protected void onDestroy() {
        if (tts != null) tts.shutdown();
        if (web != null) { web.destroy(); web = null; }   // late callbacks then find no page
        super.onDestroy();
    }

    /** Serves files from the app's assets folder with the content types the web app needs. */
    private class AssetHandler implements WebViewAssetLoader.PathHandler {
        @Override
        public WebResourceResponse handle(String path) {
            try {
                return new WebResourceResponse(mime(path), null, getAssets().open(path));
            } catch (IOException e) {
                return new WebResourceResponse(null, null, null);
            }
        }

        private String mime(String p) {
            if (p.endsWith(".html")) return "text/html";
            if (p.endsWith(".js") || p.endsWith(".mjs")) return "text/javascript";
            if (p.endsWith(".css")) return "text/css";
            if (p.endsWith(".wasm")) return "application/wasm";
            if (p.endsWith(".ogg")) return "audio/ogg";
            if (p.endsWith(".json")) return "application/json";
            if (p.endsWith(".svg")) return "image/svg+xml";
            if (p.endsWith(".png")) return "image/png";
            if (p.endsWith(".jpg")) return "image/jpeg";
            return "application/octet-stream";
        }
    }

    private long healthAskedAt = 0;

    private void healthResult(boolean granted) { healthResult(granted, ""); }

    /** Tells the web app whether saving is allowed; info says what happened, shown when it failed. */
    private void healthResult(boolean granted, String info) {
        String safe = org.json.JSONObject.quote(info == null ? "" : info);
        runOnUiThread(() -> { if (web != null) web.evaluateJavascript("window.onHealth && window.onHealth(" + granted + ", " + safe + ")", null); });
    }

    /** Called from the web app to speak the count aloud. */
    private class Bridge {
        /** Health Connect on this phone: "available", "update" (needs installing or updating) or "none". */
        @JavascriptInterface
        public String healthStatus() {
            try { return HealthStore.status(MainActivity.this); } catch (RuntimeException e) { return "none"; }
        }

        /** Asks for the two write permissions (or opens the Play Store to install Health Connect). */
        @JavascriptInterface
        public void healthAsk() {
            runOnUiThread(() -> {
                try {
                    if ("update".equals(HealthStore.status(MainActivity.this))) {
                        Intent store = new Intent(Intent.ACTION_VIEW,
                                Uri.parse("market://details?id=com.google.android.apps.healthdata&url=healthconnect%3A%2F%2Fonboarding"));
                        store.setPackage("com.android.vending");
                        startActivity(store);
                        healthResult(false);
                        return;
                    }
                    HealthStore.checkGranted(MainActivity.this, g -> {
                        if (g) healthResult(true);
                        else runOnUiThread(() -> {
                            try {
                                healthAskedAt = System.currentTimeMillis();
                                startActivityForResult(HealthStore.permissionIntent(MainActivity.this), REQ_HEALTH);
                            } catch (RuntimeException e) { healthResult(false, e.getClass().getSimpleName() + ": " + e.getMessage()); }
                        });
                        return kotlin.Unit.INSTANCE;
                    });
                } catch (RuntimeException e) { healthResult(false, e.getClass().getSimpleName() + ": " + e.getMessage()); }
            });
        }

        /** Keeps a safety copy of everything the web app stores, in the app's private files. */
        @JavascriptInterface
        public void backupWrite(String json) {
            if (json == null || json.length() > 20_000_000) return;
            java.io.File dir = getFilesDir();
            java.io.File tmp = new java.io.File(dir, "progress-mirror.tmp"), out = new java.io.File(dir, "progress-mirror.json");
            try (java.io.FileOutputStream f = new java.io.FileOutputStream(tmp)) {
                f.write(json.getBytes(java.nio.charset.StandardCharsets.UTF_8));
                f.getFD().sync();
            } catch (IOException e) { return; }
            if (!tmp.renameTo(out)) tmp.delete();
        }

        /** Opens this app's page in the phone's settings (to allow the camera after "don't ask again"). */
        @JavascriptInterface
        public void openAppSettings() {
            runOnUiThread(() -> {
                try {
                    startActivity(new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                            Uri.fromParts("package", getPackageName(), null)));
                } catch (RuntimeException e) { /* nothing to open */ }
            });
        }

        /** The safety copy, or "" if there is none. */
        @JavascriptInterface
        public String backupRead() {
            java.io.File in = new java.io.File(getFilesDir(), "progress-mirror.json");
            if (!in.isFile() || in.length() > 20_000_000) return "";
            try {
                byte[] b = new byte[(int) in.length()];
                try (java.io.FileInputStream f = new java.io.FileInputStream(in)) {
                    int off = 0, n;
                    while (off < b.length && (n = f.read(b, off, b.length - off)) > 0) off += n;
                }
                return new String(b, java.nio.charset.StandardCharsets.UTF_8);
            } catch (IOException e) { return ""; }
        }

        /** Opens Health Connect's settings, to allow the app there by hand. */
        @JavascriptInterface
        public void healthOpen() {
            runOnUiThread(() -> {
                try { startActivity(HealthStore.settingsIntent()); }
                catch (RuntimeException e) { healthResult(false, "open: " + e.getClass().getSimpleName()); }
            });
        }

        /** How many Health Connect permissions are still to be allowed; answered to window.onHealthMissing(n). */
        @JavascriptInterface
        public void healthMissing() {
            HealthStore.missingCount(MainActivity.this, n -> { callPage("window.onHealthMissing && window.onHealthMissing(" + n + ")"); return kotlin.Unit.INSTANCE; });
        }

        /** Checks again whether the permissions are granted (after coming back from Health Connect). */
        @JavascriptInterface
        public void healthCheck() {
            HealthStore.checkGranted(MainActivity.this, g -> { if (g) healthResult(true); return kotlin.Unit.INSTANCE; });
        }

        /** Writes one finished practice to Health Connect. */
        @JavascriptInterface
        public void healthSave(double startMs, double endMs, double kcal, double totalKcal, String title) {
            HealthStore.save(MainActivity.this, (long) startMs, (long) endMs, kcal, totalKcal, title == null ? "Suryanamaskar" : title,
                    ok -> kotlin.Unit.INSTANCE);
        }

        /** Matches the area behind the status bar to the app's light or dark appearance. */
        @JavascriptInterface
        public void setDark(final boolean dark) {
            runOnUiThread(() -> {
                int color = Color.parseColor(dark ? "#1E140F" : "#FFF8EE");
                root.setBackgroundColor(color);
                web.setBackgroundColor(color);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && getWindow().getInsetsController() != null) {
                    int light = android.view.WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                            | android.view.WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                    getWindow().getInsetsController().setSystemBarsAppearance(dark ? 0 : light, light);
                }
            });
        }

        @JavascriptInterface
        public void speak(String text, String languageTag) {
            speakQueued(text, languageTag, true);
        }

        /** flush = say it now and drop anything waiting; otherwise it is added to the queue. */
        @JavascriptInterface
        public void speakQueued(String text, String languageTag, boolean flush) {
            if (!ttsReady || text == null) return;
            try {
                Locale wanted = Locale.forLanguageTag(languageTag == null ? "en-IN" : languageTag);
                int ok = tts.isLanguageAvailable(wanted);
                tts.setLanguage(ok >= TextToSpeech.LANG_AVAILABLE ? wanted : Locale.forLanguageTag("en-IN"));
                tts.speak(text, flush ? TextToSpeech.QUEUE_FLUSH : TextToSpeech.QUEUE_ADD, null, "say");
            } catch (RuntimeException ignored) {
                // speech is optional
            }
        }

        /** "Save progress": asks the user where to keep the file, then writes it there. */
        @JavascriptInterface
        public void saveFile(final String name, final String text) {
            runOnUiThread(() -> {
                try {
                    pendingSave = text;
                    Intent make = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                    make.addCategory(Intent.CATEGORY_OPENABLE);
                    make.setType("application/json");
                    make.putExtra(Intent.EXTRA_TITLE, name);
                    startActivityForResult(make, REQ_SAVE);
                } catch (RuntimeException e) {
                    pendingSave = null;
                    if (web != null) web.evaluateJavascript("window.onFileSaved && window.onFileSaved(false)", null);
                }
            });
        }

        /** App version and phone model, added to feedback emails so problems can be traced. */
        @JavascriptInterface
        public String appInfo() {
            String version = "";
            try {
                version = getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
            } catch (PackageManager.NameNotFoundException ignored) {
                // leave blank
            }
            return "Suryanamaskar " + version + ", " + Build.MANUFACTURER + " " + Build.MODEL + ", Android " + Build.VERSION.RELEASE;
        }

        /** The Settings page is open (true) or closed (false): while open, the back button closes it. */
        @JavascriptInterface
        public void setBackWanted(final boolean wanted) {
            runOnUiThread(() -> {
                backWanted = wanted;
                if (Build.VERSION.SDK_INT >= 33) {
                    android.window.OnBackInvokedDispatcher d = getOnBackInvokedDispatcher();
                    if (wanted && backCallback == null) {
                        android.window.OnBackInvokedCallback cb = () -> sendBack();
                        d.registerOnBackInvokedCallback(android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, cb);
                        backCallback = cb;
                    } else if (!wanted && backCallback != null) {
                        d.unregisterOnBackInvokedCallback((android.window.OnBackInvokedCallback) backCallback);
                        backCallback = null;
                    }
                }
            });
        }

        /** Like setReminder, plus a day on which part of the daily plan is done and what to say on that day. */
        @JavascriptInterface
        public void setReminder2(final boolean enabled, final int hour, final int minute, final String title,
                                 final String text, final String lastDay, final String partDay, final String partText) {
            getSharedPreferences(ReminderReceiver.PREFS, MODE_PRIVATE).edit()
                    .putString("partDay", partDay == null ? "" : partDay)
                    .putString("partText", partText == null ? "" : partText)
                    .apply();
            setReminder(enabled, hour, minute, title, text, lastDay);
        }

        /** Keeps the screen on during practice, rest and the guide; elsewhere it turns off as usual. */
        @JavascriptInterface
        public void keepAwake(final boolean on) {
            runOnUiThread(() -> {
                if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            });
        }

        /** A special day (Rath Saptami): that morning's reminder says this instead. */
        @JavascriptInterface
        public void setSpecialDay(String day, String text) {
            getSharedPreferences(ReminderReceiver.PREFS, MODE_PRIVATE).edit()
                    .putString("specialDay", day == null ? "" : day).putString("specialText", text == null ? "" : text).apply();
        }

        /** The Sunday evening summary: on or off, and the text for the week ending on weekEnd (ask: request the notification permission). */
        @JavascriptInterface
        public void setWeekly(final boolean enabled, String title, String text, String weekEnd, String noneText, final boolean ask) {
            getSharedPreferences(ReminderReceiver.PREFS, MODE_PRIVATE).edit()
                    .putBoolean("weekly", enabled).putString("weekTitle", title == null ? "" : title)
                    .putString("weekText", text == null ? "" : text).putString("weekEnd", weekEnd == null ? "" : weekEnd)
                    .putString("weekNone", noneText == null ? "" : noneText).apply();
            runOnUiThread(() -> {
                // asked only when the person switches it on, not on every start (it is on by default)
                if (ask && enabled && Build.VERSION.SDK_INT >= 33
                        && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                    requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 2);
                }
                ReminderReceiver.scheduleWeekly(MainActivity.this);
            });
        }

        /** Whether the widget writes its number in Devanagari digits (Marathi, Hindi) or 0-9. */
        @JavascriptInterface
        public void widgetDigits(boolean devanagari) {
            getSharedPreferences(SunWidget.PREFS, MODE_PRIVATE).edit().putBoolean("dev", devanagari).apply();
        }

        /** The home-screen widget's numbers, redrawn at once. */
        @JavascriptInterface
        public void widgetUpdate(String day, int count, int goal, String label, String line, String todayWord) {
            getSharedPreferences(SunWidget.PREFS, MODE_PRIVATE).edit()
                    .putString("day", day == null ? "" : day).putInt("count", count).putInt("goal", goal)
                    .putString("label", label == null ? "" : label).putString("line", line == null ? "" : line)
                    .putString("todayWord", todayWord == null ? "" : todayWord).apply();
            SunWidget.refresh(MainActivity.this);
        }

        /** Switches the daily reminder on or off and stores what it should say. */
        @JavascriptInterface
        public void setReminder(final boolean enabled, final int hour, final int minute,
                                final String title, final String text, final String lastDay) {
            getSharedPreferences(ReminderReceiver.PREFS, MODE_PRIVATE).edit()
                    .putBoolean("enabled", enabled).putInt("hour", hour).putInt("minute", minute)
                    .putString("title", title).putString("text", text).putString("lastDay", lastDay == null ? "" : lastDay)
                    .apply();
            runOnUiThread(() -> {
                if (enabled && Build.VERSION.SDK_INT >= 33
                        && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                    requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 2);
                }
                ReminderReceiver.schedule(MainActivity.this);
                // today's practice is done (or reminders are off): the reminder already shown goes away
                String today = new java.text.SimpleDateFormat("yyyy-MM-dd", java.util.Locale.US).format(new java.util.Date());
                if (!enabled || today.equals(lastDay)) {
                    android.app.NotificationManager nm = (android.app.NotificationManager) getSystemService(NOTIFICATION_SERVICE);
                    if (nm != null) nm.cancel(1);
                }
            });
        }

        /** Opens the phone's share sheet with the summary picture (WhatsApp status, Instagram and so on). */
        @JavascriptInterface
        public void shareImage(String base64Image, final String text) {
            try {
                byte[] png = Base64.decode(base64Image, Base64.DEFAULT);
                File dir = new File(getCacheDir(), "share");
                if (!dir.exists() && !dir.mkdirs()) return;
                File file = new File(dir, "suryanamaskar.jpg");
                try (FileOutputStream out = new FileOutputStream(file)) {
                    out.write(png);
                }
                final Uri uri = FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".files", file);
                runOnUiThread(() -> {
                    Intent send = new Intent(Intent.ACTION_SEND);
                    send.setType("image/jpeg");
                    send.putExtra(Intent.EXTRA_STREAM, uri);
                    if (text != null) send.putExtra(Intent.EXTRA_TEXT, text);
                    send.setClipData(ClipData.newRawUri("", uri));
                    send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    startActivity(Intent.createChooser(send, null));
                });
            } catch (IOException | RuntimeException e) {
                android.util.Log.e("SuryaShare", "share failed", e);
            }
        }
    }
}
