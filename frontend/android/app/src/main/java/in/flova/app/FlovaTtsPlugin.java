package in.flova.app;

import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.Locale;
import java.util.UUID;

@CapacitorPlugin(name = "FlovaTts")
public class FlovaTtsPlugin extends Plugin {
    private TextToSpeech tts;
    private boolean initialized = false;

    @Override
    public void load() {
        tts = new TextToSpeech(getContext(), status -> {
            initialized = (status == TextToSpeech.SUCCESS);
        });
    }

    @PluginMethod
    public void isAvailable(PluginCall call) {
        String localeTag = call.getString("locale", "en-IN");
        boolean ok = false;
        if (initialized && tts != null) {
            int res = tts.isLanguageAvailable(Locale.forLanguageTag(localeTag));
            ok = res != TextToSpeech.LANG_MISSING_DATA && res != TextToSpeech.LANG_NOT_SUPPORTED;
        }
        JSObject ret = new JSObject();
        ret.put("available", ok);
        call.resolve(ret);
    }

    @PluginMethod
    public void speak(PluginCall call) {
        String text = call.getString("text", "");
        String localeTag = call.getString("locale", "en-IN");
        if (!initialized || tts == null || text == null || text.trim().isEmpty()) {
            call.reject("Android TTS is unavailable.");
            return;
        }

        Locale locale = Locale.forLanguageTag(localeTag);
        int langStatus = tts.setLanguage(locale);
        if (langStatus == TextToSpeech.LANG_MISSING_DATA || langStatus == TextToSpeech.LANG_NOT_SUPPORTED) {
            call.reject("Language not supported on Android TTS: " + localeTag);
            return;
        }

        String utteranceId = UUID.randomUUID().toString();
        tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
            @Override
            public void onStart(String id) {}

            @Override
            public void onDone(String id) {
                if (utteranceId.equals(id)) call.resolve();
            }

            @Override
            public void onError(String id) {
                if (utteranceId.equals(id)) call.reject("Android TTS playback error.");
            }
        });

        int queued = tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, utteranceId);
        if (queued != TextToSpeech.SUCCESS) {
            call.reject("Failed to queue Android TTS utterance.");
        }
    }

    @PluginMethod
    public void stop(PluginCall call) {
        if (tts != null) {
            tts.stop();
        }
        call.resolve();
    }

    @Override
    protected void handleOnDestroy() {
        if (tts != null) {
            tts.stop();
            tts.shutdown();
            tts = null;
        }
        super.handleOnDestroy();
    }
}
