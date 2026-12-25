package in.flova.app;

import android.content.Intent;
import android.content.SharedPreferences;
import android.media.AudioManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.os.Build;
import android.util.Log;
import android.os.VibrationAttributes;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.webkit.JavascriptInterface;

import androidx.core.content.FileProvider;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.BridgeActivity;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MainActivity extends BridgeActivity {
    private static final String TAG = "MainActivity";
    /** Set on every home screen widget tap, so the app answers with one light press pulse. */
    static final String EXTRA_WIDGET_TAP = "in.flova.app.WIDGET_TAP";
    private long lastWidgetPressAt = 0L;
    /** A widget tap waiting for the app to be on screen (Android drops vibrations from apps in the background). */
    private boolean widgetPressPending = false;
    private static final long MAX_IMAGE_BYTES = 15 * 1024 * 1024L; // 15MB
    private final ExecutorService backgroundExecutor = Executors.newSingleThreadExecutor();

    @Override
    public void onCreate(Bundle savedInstanceState) {
        pressFeedbackIfFromWidget(getIntent());
        registerPlugin(FlovaSharePlugin.class);
        registerPlugin(FlovaTtsPlugin.class);
        super.onCreate(savedInstanceState);
        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().addJavascriptInterface(new FlovaSystemUIBridge(), "FlovaSystemUI");
            // Honour the page's meta viewport width, so screens can be laid out at one design width and
            // scaled to each phone (see src/native/fitViewport.ts). Text size stays at 100%.
            getBridge().getWebView().getSettings().setUseWideViewPort(true);
            getBridge().getWebView().getSettings().setLoadWithOverviewMode(true);
        }
        handleSendIntent(getIntent());
        refreshHomeWidgets();
    }

    /** Home screen widgets lose their content if the system stopped the app; redraw them on open. */
    private void refreshHomeWidgets() {
        try {
            FlovaMicWidgetProvider.refreshAll(this);
            FlovaQuickActionsWidgetProvider.refreshAll(this);
            FlovaQuickActionsFixedProvider.refreshAll(this, FlovaQuickActions3x2WidgetProvider.class, R.layout.widget_quick_actions_3x2);
            FlovaQuickActionsFixedProvider.refreshAll(this, FlovaQuickActions4x2WidgetProvider.class, R.layout.widget_quick_actions_4x2);
        } catch (Exception e) {
            Log.w(TAG, "Widget refresh failed: " + e.getMessage());
        }
    }

    private final class FlovaSystemUIBridge {
        @JavascriptInterface
        public void setStatusBar(String colorHex, boolean lightIcons) {
            runOnUiThread(() -> {
                try {
                    WindowInsetsControllerCompat controller =
                        WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
                    if (controller != null) {
                        controller.setAppearanceLightStatusBars(!lightIcons);
                    }
                    if (colorHex != null && colorHex.startsWith("#")) {
                        getWindow().setStatusBarColor(Color.parseColor(colorHex));
                    }
                } catch (Exception e) {
                    Log.w(TAG, "setStatusBar failed: " + e.getMessage());
                }
            });
        }

        /**
         * Touch feedback. Uses the system's own haptic patterns, so it feels like the rest of the phone
         * and follows the person's "Touch feedback" setting (no VIBRATE permission needed).
         */
        @JavascriptInterface
        public void haptic(String kind) {
            final String k = kind == null ? "" : kind;
            runOnUiThread(() -> {
                try {
                    if ("start".equals(k) && System.currentTimeMillis() - lastWidgetPressAt < 2500) return;
                    if (vibrateEffect(k)) return;
                    View view = getBridge() != null ? getBridge().getWebView() : null;
                    if (view == null) view = getWindow().getDecorView();
                    view.setHapticFeedbackEnabled(true);
                    view.performHapticFeedback(hapticConstant(k));
                } catch (Exception e) {
                    Log.w(TAG, "haptic failed: " + e.getMessage());
                }
            });
        }

        /**
         * While FLOVA listens, Google's speech service plays its own start/stop beeps on the
         * notification channel. FLOVA mutes only that channel for the listening session (and plays
         * its own sounds on the media channel), then restores it. Never touches a channel the person
         * had already muted. Returns false if the phone does not allow it (the beeps then stay).
         */
        @JavascriptInterface
        public boolean quietSystemSounds(boolean quiet) {
            try {
                if (quiet) return muteNotificationSounds();
                restoreNotificationSounds();
                return true;
            } catch (Exception e) {
                Log.w(TAG, "quietSystemSounds failed: " + e.getMessage());
                return false;
            }
        }

        /** "Download my data": save a text file the person can keep, via the Android share sheet. */
        @JavascriptInterface
        public boolean shareFile(String fileName, String mimeType, String content) {
            try {
                String safe = fileName == null ? "flova-export.json" : fileName.replaceAll("[^A-Za-z0-9._-]", "_");
                if (safe.isEmpty() || safe.length() > 80) safe = "flova-export.json";
                File dir = new File(getCacheDir(), "exports");
                if (!dir.exists() && !dir.mkdirs()) return false;
                File out = new File(dir, safe);
                try (FileOutputStream fos = new FileOutputStream(out)) {
                    fos.write((content == null ? "" : content).getBytes(StandardCharsets.UTF_8));
                }
                Uri uri = FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".fileprovider", out);
                Intent send = new Intent(Intent.ACTION_SEND);
                send.setType(mimeType == null || mimeType.isEmpty() ? "application/json" : mimeType);
                send.putExtra(Intent.EXTRA_STREAM, uri);
                send.putExtra(Intent.EXTRA_SUBJECT, safe);
                send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                Intent chooser = Intent.createChooser(send, "Save your FLOVA data");
                runOnUiThread(() -> startActivity(chooser));
                return true;
            } catch (Exception e) {
                Log.w(TAG, "shareFile failed: " + e.getMessage());
                return false;
            }
        }
    }

    /** Widget tap: remember it; the gentle press pulse plays in onResume, once FLOVA is on screen. */
    private void pressFeedbackIfFromWidget(Intent intent) {
        if (intent == null || !intent.getBooleanExtra(EXTRA_WIDGET_TAP, false)) return;
        intent.removeExtra(EXTRA_WIDGET_TAP); // not again on rotation or when the activity is recreated
        lastWidgetPressAt = System.currentTimeMillis();
        widgetPressPending = true;
    }

    private static final String AUDIO_PREFS = "flova_audio";
    private static final String KEY_MUTED_BY_FLOVA = "notification_muted_by_flova";

    private boolean muteNotificationSounds() {
        AudioManager am = getSystemService(AudioManager.class);
        if (am == null) return false;
        if (am.isStreamMute(AudioManager.STREAM_NOTIFICATION)) return true; // already silent by the person's choice
        // Remember first, so a crash mid-session is undone on the next launch.
        getSharedPreferences(AUDIO_PREFS, MODE_PRIVATE).edit().putBoolean(KEY_MUTED_BY_FLOVA, true).commit();
        am.adjustStreamVolume(AudioManager.STREAM_NOTIFICATION, AudioManager.ADJUST_MUTE, 0);
        return true;
    }

    /** Undo FLOVA's own mute only (safe to call any time). */
    private void restoreNotificationSounds() {
        SharedPreferences prefs = getSharedPreferences(AUDIO_PREFS, MODE_PRIVATE);
        if (!prefs.getBoolean(KEY_MUTED_BY_FLOVA, false)) return;
        try {
            AudioManager am = getSystemService(AudioManager.class);
            if (am != null) am.adjustStreamVolume(AudioManager.STREAM_NOTIFICATION, AudioManager.ADJUST_UNMUTE, 0);
        } catch (Exception e) {
            Log.w(TAG, "restore notification sounds failed: " + e.getMessage());
        }
        prefs.edit().putBoolean(KEY_MUTED_BY_FLOVA, false).apply();
    }

    @Override
    public void onPause() {
        // Leaving the app mid-listening must never leave notifications silent.
        restoreNotificationSounds();
        super.onPause();
    }

    @Override
    public void onResume() {
        super.onResume();
        restoreNotificationSounds(); // recovers from a crash while listening
        if (!widgetPressPending) return;
        widgetPressPending = false;
        try {
            if (!vibrateEffect("press")) getWindow().getDecorView().performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY);
        } catch (Exception e) {
            Log.w(TAG, "widget press feedback failed: " + e.getMessage());
        }
    }

    /**
     * Press: one short, gentle pulse, just enough to feel the tap. Uses the motor's own light click
     * where available, a soft 20 ms pulse on motors with strength control, and a 22 ms pulse otherwise
     * (shorter than that and simple motors do not spin up at all).
     */
    static VibrationEffect pressEffect(Vibrator vibrator) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R
            && vibrator.areAllPrimitivesSupported(VibrationEffect.Composition.PRIMITIVE_CLICK)) {
            return VibrationEffect.startComposition()
                .addPrimitive(VibrationEffect.Composition.PRIMITIVE_CLICK, 0.6f)
                .compose();
        }
        if (vibrator.hasAmplitudeControl()) {
            return VibrationEffect.createOneShot(20, 120);
        }
        return VibrationEffect.createOneShot(22, VibrationEffect.DEFAULT_AMPLITUDE);
    }

    /**
     * Plays the phone's own predefined effect (tuned by the maker for its motor) as a touch vibration,
     * so the phone's "touch vibration" strength applies. Returns false where this is not available
     * (Android 9 and older, or no vibrator), and the caller falls back to View haptics.
     */
    private boolean vibrateEffect(String kind) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return false;
        Vibrator vibrator;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            VibratorManager manager = getSystemService(VibratorManager.class);
            vibrator = manager != null ? manager.getDefaultVibrator() : null;
        } else {
            vibrator = (Vibrator) getSystemService(VIBRATOR_SERVICE);
        }
        if (vibrator == null || !vibrator.hasVibrator()) return false;
        VibrationEffect effect = effectFor(kind, vibrator);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            vibrator.vibrate(effect, VibrationAttributes.createForUsage(VibrationAttributes.USAGE_TOUCH));
        } else {
            vibrator.vibrate(effect);
        }
        return true;
    }

    private static VibrationEffect effectFor(String kind, Vibrator vibrator) {
        if ("press".equals(kind) || "start".equals(kind)) return pressEffect(vibrator);
        // Richer two-beat patterns where the motor supports composed primitives (most phones from 2020 on).
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            boolean click = vibrator.areAllPrimitivesSupported(VibrationEffect.Composition.PRIMITIVE_CLICK);
            boolean tick = vibrator.areAllPrimitivesSupported(VibrationEffect.Composition.PRIMITIVE_TICK);
            if (click && tick) {
                switch (kind) {
                    case "success":
                        return VibrationEffect.startComposition()
                            .addPrimitive(VibrationEffect.Composition.PRIMITIVE_TICK, 0.6f)
                            .addPrimitive(VibrationEffect.Composition.PRIMITIVE_CLICK, 1.0f, 70)
                            .compose();
                    case "error":
                        return VibrationEffect.startComposition()
                            .addPrimitive(VibrationEffect.Composition.PRIMITIVE_CLICK, 0.9f)
                            .addPrimitive(VibrationEffect.Composition.PRIMITIVE_CLICK, 0.9f, 90)
                            .compose();
                    case "end":
                        return VibrationEffect.startComposition()
                            .addPrimitive(VibrationEffect.Composition.PRIMITIVE_TICK, 0.8f)
                            .addPrimitive(VibrationEffect.Composition.PRIMITIVE_TICK, 0.5f, 60)
                            .compose();
                    default:
                        break;
                }
            }
        }
        switch (kind) {
            case "heavy":
                return VibrationEffect.createPredefined(VibrationEffect.EFFECT_HEAVY_CLICK);
            case "error":
                return VibrationEffect.createPredefined(VibrationEffect.EFFECT_DOUBLE_CLICK);
            case "success":
            case "toggleOn":
                return VibrationEffect.createPredefined(VibrationEffect.EFFECT_CLICK);
            case "select":
            case "toggleOff":
            case "end":
            case "tap":
            default:
                return VibrationEffect.createPredefined(VibrationEffect.EFFECT_TICK);
        }
    }

    /** Maps FLOVA's feedback kinds to the closest system pattern available on this Android version. */
    static int hapticConstant(String kind) {
        final int api = Build.VERSION.SDK_INT;
        switch (kind) {
            case "select":
                return api >= 34 ? HapticFeedbackConstants.SEGMENT_TICK : HapticFeedbackConstants.CLOCK_TICK;
            case "toggleOn":
                return api >= 34 ? HapticFeedbackConstants.TOGGLE_ON : HapticFeedbackConstants.CONTEXT_CLICK;
            case "toggleOff":
                return api >= 34 ? HapticFeedbackConstants.TOGGLE_OFF : HapticFeedbackConstants.CLOCK_TICK;
            case "success":
                return api >= 30 ? HapticFeedbackConstants.CONFIRM : HapticFeedbackConstants.VIRTUAL_KEY;
            case "error":
                return api >= 30 ? HapticFeedbackConstants.REJECT : HapticFeedbackConstants.LONG_PRESS;
            case "start":
                return api >= 30 ? HapticFeedbackConstants.GESTURE_START : HapticFeedbackConstants.VIRTUAL_KEY;
            case "end":
                return api >= 30 ? HapticFeedbackConstants.GESTURE_END : HapticFeedbackConstants.CLOCK_TICK;
            case "heavy":
                return HapticFeedbackConstants.LONG_PRESS;
            case "tap":
            default:
                return HapticFeedbackConstants.KEYBOARD_TAP;
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        pressFeedbackIfFromWidget(intent);
        handleSendIntent(intent);
    }

    @Override
    public void onDestroy() {
        super.onDestroy();
        backgroundExecutor.shutdown();
    }

    private void handleSendIntent(Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        String type = intent.getType();

        if (Intent.ACTION_SEND.equals(action) && type != null) {
            Log.d(TAG, "Received ACTION_SEND with MIME: " + type);

            if (type.startsWith("text/")) {
                handleSendText(intent);
            } else if (type.startsWith("image/")) {
                handleSendImage(intent);
            }
        }
    }

    private void handleSendText(Intent intent) {
        String sharedText = intent.getStringExtra(Intent.EXTRA_TEXT);
        if (sharedText == null || sharedText.trim().isEmpty()) {
            CharSequence charSeq = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
            if (charSeq != null) sharedText = charSeq.toString();
        }

        if (sharedText != null && !sharedText.trim().isEmpty()) {
            try {
                // Bound text length to 4KB
                if (sharedText.length() > 4096) {
                    sharedText = sharedText.substring(0, 4096);
                }
                String token = FlovaShareStore.storeText(this, sharedText);
                dispatchTokenToWebView(token);
            } catch (Exception e) {
                Log.e(TAG, "Failed to store shared text: " + e.getMessage(), e);
            }
        }
    }

    private void handleSendImage(Intent intent) {
        Uri streamUri = intent.getParcelableExtra(Intent.EXTRA_STREAM);
        if (streamUri == null) {
            Log.w(TAG, "No EXTRA_STREAM URI in ACTION_SEND intent");
            return;
        }

        // Copy off the main thread immediately while transient URI read permission is active
        backgroundExecutor.execute(() -> {
            File tmpFile = null;
            try {
                File cacheDir = new File(getCacheDir(), "shared_receipts_tmp");
                if (!cacheDir.exists()) cacheDir.mkdirs();

                tmpFile = new File(cacheDir, "recv_" + UUID.randomUUID().toString() + ".tmp");
                try (InputStream in = getContentResolver().openInputStream(streamUri);
                     FileOutputStream out = new FileOutputStream(tmpFile)) {

                    if (in == null) {
                        Log.e(TAG, "Unable to open input stream for shared image content");
                        return;
                    }

                    byte[] buffer = new byte[16384];
                    int bytesRead;
                    long totalBytes = 0;

                    while ((bytesRead = in.read(buffer)) != -1) {
                        totalBytes += bytesRead;
                        if (totalBytes > MAX_IMAGE_BYTES) {
                            Log.e(TAG, "Shared image exceeds max 15MB limit. Aborting.");
                            tmpFile.delete();
                            return;
                        }
                        out.write(buffer, 0, bytesRead);
                    }
                    out.flush();
                }

                // File copied successfully -> store in authoritative FlovaShareStore
                String token = FlovaShareStore.storeImage(this, tmpFile);
                runOnUiThread(() -> dispatchTokenToWebView(token));

            } catch (Exception e) {
                Log.e(TAG, "Failed to copy shared image stream: " + e.getMessage(), e);
                if (tmpFile != null && tmpFile.exists()) {
                    tmpFile.delete();
                }
            }
        });
    }

    private void dispatchTokenToWebView(String token) {
        FlovaSharePlugin.setPendingShareToken(token);
        if (getBridge() != null && getBridge().getWebView() != null) {
            String routeUrl = "/catch?sharedToken=" + Uri.encode(token);
            Log.d(TAG, "Navigating WebView to catch screen");
            String js = "try { "
                + "  window.dispatchEvent(new CustomEvent('flovaShareIntent', { detail: { token: '" + token + "' } })); "
                + "  if (window.location && window.location.origin && !'null'.equals(window.location.origin) && !window.location.href.startsWith('about:')) { "
                + "    window.history.pushState({}, '', '" + routeUrl + "'); "
                + "    window.dispatchEvent(new PopStateEvent('popstate')); "
                + "  } "
                + "} catch (e) { console.error('dispatchToken error', e); }";
            getBridge().getWebView().evaluateJavascript(js, null);
        }
    }
}
