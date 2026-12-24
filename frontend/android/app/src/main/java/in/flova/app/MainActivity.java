package in.flova.app;

import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.util.Log;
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
    private static final long MAX_IMAGE_BYTES = 15 * 1024 * 1024L; // 15MB
    private final ExecutorService backgroundExecutor = Executors.newSingleThreadExecutor();

    @Override
    public void onCreate(Bundle savedInstanceState) {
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

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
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
