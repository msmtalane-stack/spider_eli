package com.msm.eli;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.Vibrator;
import android.os.VibrationEffect;
import android.media.MediaPlayer;
import android.media.AudioManager;
import android.view.KeyEvent;
import android.provider.Settings;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.util.Base64;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import org.vosk.Model;
import org.vosk.Recognizer;
import org.vosk.android.SpeechService;

import org.json.JSONObject;
import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Locale;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public class EliWakeWordService extends Service {
    public static final String ACTION_WAKE = "com.msm.eli.WAKE_WORD";
    public static final String ACTION_PAUSE_FOR_REPLY = "com.msm.eli.PAUSE_FOR_REPLY";
    public static final String ACTION_RESUME_AFTER_REPLY = "com.msm.eli.RESUME_AFTER_REPLY";
    public static final String ACTION_MONITOR_REPLY = "com.msm.eli.MONITOR_REPLY";
    public static final String ACTION_BARGE_IN = "com.msm.eli.BARGE_IN";
    public static final String ACTION_STOPPED = "com.msm.eli.WAKE_SERVICE_STOPPED";
    private static final String CHANNEL_ID = "eli_wake_listener_silent_haptic_v3";
    private static final int NOTIFICATION_ID = 7104;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private SpeechRecognizer recognizer;
    private Model voskModel;
    private Recognizer voskRecognizer;
    private SpeechService voskSpeechService;
    private boolean listening = false;
    private boolean awaitingCommand = false;
    private long commandDeadline = 0L;
    // An explicitly started voice session stays active across app switches until the user stops it.
    private boolean followUpMode = false;
    private boolean localRecognition = false;
    private boolean disableVoskForSession = false;
    // If the offline Vosk audio stream fails at runtime, use Android's recognizer
    // for the rest of this service session instead of repeatedly reopening Vosk.
    private boolean directMode = false;
    // Foreground voice-chat session: every utterance is a turn until the user stops it.
    private boolean conversationMode = false;
    private boolean acknowledgementSpeaking = false;
    private boolean externalReplyPending = false;
    private boolean replyMonitoring = false;
    private boolean bargeInSignaled = false;
    private String lastSpokenText = "";
    private TextToSpeech textToSpeech;
    private MediaPlayer backgroundPlayer;
    private final ArrayList<File> backgroundAudioFiles = new ArrayList<>();
    private PowerManager.WakeLock wakeLock;
    private boolean persianTtsReady = false;
    // Avoid a tight retry loop when Android's speech provider is offline or busy.
    private int consecutiveRecognitionErrors = 0;
    // Noise guard: background commands must include ELI wake phrase; low-confidence
    // recognition is discarded instead of risking another speaker triggering an action.
    private static final float MIN_COMMAND_CONFIDENCE = 0.62f;

    private final Runnable restartTask = new Runnable() {
        @Override public void run() { startRecognition(); }
    };

    // SpeechRecognizer can occasionally emit onEndOfSpeech but never deliver
    // onResults/onError (notably after network stalls). Recover the audio session
    // instead of leaving the microphone apparently active but permanently idle.
    private final Runnable recognitionWatchdog = new Runnable() {
        @Override public void run() {
            if (recognizer != null && !listening && !externalReplyPending && !directMode) {
                updateNotification("پاسخ موتور گفتار نرسید؛ میکروفون در حال بازیابی است");
                resetRecognizer();
                scheduleRestart(350);
            }
        }
    };

    @Override
    public void onCreate() {
        super.onCreate();
        createNotificationChannel();
        startForeground(NOTIFICATION_ID, buildNotification("در انتظار شنیدن «الی»"));
        // Keep the CPU awake while the user has explicitly enabled background wake-word listening.
        PowerManager powerManager = (PowerManager) getSystemService(POWER_SERVICE);
        if (powerManager != null) {
            wakeLock = powerManager.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "ELI:WakeWord");
            wakeLock.setReferenceCounted(false);
            wakeLock.acquire();
        }
        textToSpeech = new TextToSpeech(this, result -> {
            if (result == TextToSpeech.SUCCESS) {
                int language = textToSpeech.setLanguage(new Locale("fa", "IR"));
                persianTtsReady = language != TextToSpeech.LANG_MISSING_DATA
                    && language != TextToSpeech.LANG_NOT_SUPPORTED;
                textToSpeech.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                    @Override public void onStart(String utteranceId) {}
                    @Override public void onDone(String utteranceId) {
                        handler.post(() -> {
                            acknowledgementSpeaking = false;
                            replyMonitoring = false;
                            followUpMode = true;

                            scheduleRestart(350);
                        });
                    }
                    @Override public void onError(String utteranceId) {
                        handler.post(() -> {
                            acknowledgementSpeaking = false;
                            followUpMode = true;

                            scheduleRestart(350);
                        });
                    }
                });
            }
        });
        // Recognition starts in onStartCommand after conversation/wake mode is known.
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent == null ? null : intent.getAction();
        if (ACTION_MONITOR_REPLY.equals(action)) {
            lastSpokenText = intent == null ? "" : intent.getStringExtra("spoken_text");
            replyMonitoring = lastSpokenText != null && !lastSpokenText.trim().isEmpty();
            bargeInSignaled = false;
            externalReplyPending = false;
            scheduleRestart(180);
            updateNotification("گفتگوی صوتی فعال · آماده شنیدن صحبت تو هنگام پاسخ");
            return START_STICKY;
        }
        if (ACTION_PAUSE_FOR_REPLY.equals(action)) {
            externalReplyPending = true;
            followUpMode = false;
            handler.removeCallbacks(restartTask);
            if (voskSpeechService != null) {
                voskSpeechService.setPause(true);
            } else if (recognizer != null) {
                try { recognizer.cancel(); } catch (Exception ignored) {}
            }
            listening = false;
            updateNotification("الی در حال پاسخ‌گویی است · میکروفون موقتاً مکث کرد");
            return START_STICKY;
        }
        if (ACTION_RESUME_AFTER_REPLY.equals(action)) {
            externalReplyPending = false;
            followUpMode = true;

            if (voskSpeechService != null) {
                voskSpeechService.setPause(false);
                updateNotification("پاسخ تمام شد · تشخیص پیوسته فارسی فعال است");
            } else {
                scheduleRestart(450);
                updateNotification("پاسخ تمام شد · شنود دوباره فعال می‌شود");
            }
            return START_STICKY;
        }
        directMode = intent != null && intent.getBooleanExtra("direct_mode", false);
        SharedPreferences sessionPrefs = getSharedPreferences("eli_wake_word", Context.MODE_PRIVATE);
        conversationMode = intent != null
            ? intent.getBooleanExtra("conversation_mode", false)
            : sessionPrefs.getBoolean("conversation_mode_active", false);
        followUpMode = false;
        if (recognizer == null && voskSpeechService == null) createRecognizer();
        startRecognition();
        vibrateMicOpened();
        return START_STICKY;
    }

    private boolean createVoskRecognizer() {
        try {
            voskModel = new Model(EliVoskModelManager.modelDirectory(this).getAbsolutePath());
            voskRecognizer = new Recognizer(voskModel, 16000.0f);
            voskSpeechService = new SpeechService(voskRecognizer, 16000.0f);
            boolean started = voskSpeechService.startListening(new org.vosk.android.RecognitionListener() {
                @Override public void onResult(String hypothesis) {
                    String recognized = extractVoskText(hypothesis, "text");
                    if (!recognized.isEmpty()) handleTranscript(recognized, -1f);
                }
                @Override public void onFinalResult(String hypothesis) {
                    // Final results are emitted only when the stream is stopped.
                }
                @Override public void onPartialResult(String hypothesis) {
                    handleVoskPartial(extractVoskText(hypothesis, "partial"));
                }
                @Override public void onError(Exception error) {
                    handler.post(() -> {
                        // Do not kill the whole voice session on a recoverable Vosk stream error.
                        // Release native audio/model resources, then fall back once to Android speech.
                        stopVoskRecognizer();
                        disableVoskForSession = true;
                        localRecognition = false;
                        updateNotification("موتور آفلاین دچار خطا شد؛ در حال جایگزینی با تشخیص گفتار گوشی");
                        createRecognizer();
                        if (recognizer != null) scheduleRestart(700);
                    });
                }
                @Override public void onTimeout() {}
            });
            if (!started) {
                stopVoskRecognizer();
                return false;
            }
            localRecognition = true;
            listening = true;
            updateNotification("تشخیص پیوسته فارسی آفلاین فعال است · بدون قطع‌و‌وصل بین جمله‌ها");
            return true;
        } catch (Exception error) {
            stopVoskRecognizer();
            updateNotification("موتور آفلاین آماده نشد؛ تشخیص گفتار گوشی جایگزین می‌شود");
            return false;
        }
    }

    private String extractVoskText(String payload, String field) {
        if (payload == null || payload.trim().isEmpty()) return "";
        try {
            return new JSONObject(payload).optString(field, "").trim();
        } catch (Exception ignored) {
            return "";
        }
    }

    private void handleVoskPartial(String partialText) {
        if (!replyMonitoring || bargeInSignaled) return;
        String heard = normalize(partialText);
        boolean shortInterruption = heard.matches("(نه|بس کن|صبر کن|ساکت شو|قطع کن)");
        // Explicit stop phrases always win, even if the spoken reply contains the same short word.
        if (!shortInterruption && (heard.length() < 8 || isLikelyTtsEcho(heard))) return;
        bargeInSignaled = true;
        replyMonitoring = false;
        if (!isUiVisible()) stopBackgroundPlayback();
        Intent event = new Intent(ACTION_BARGE_IN);
        event.setPackage(getPackageName());
        event.putExtra("text", partialText);
        sendBroadcast(event);
    }

    private void stopVoskRecognizer() {
        SpeechService previousService = voskSpeechService;
        voskSpeechService = null;
        if (previousService != null) {
            try { previousService.cancel(); } catch (Exception ignored) {}
            try { previousService.shutdown(); } catch (Exception ignored) {}
        }
        Recognizer previousRecognizer = voskRecognizer;
        voskRecognizer = null;
        if (previousRecognizer != null) {
            try { previousRecognizer.close(); } catch (Exception ignored) {}
        }
        Model previousModel = voskModel;
        voskModel = null;
        if (previousModel != null) {
            try { previousModel.close(); } catch (Exception ignored) {}
        }
        listening = false;
    }

    private void createRecognizer() {
        if (!disableVoskForSession && EliVoskModelManager.isInstalled(this) && createVoskRecognizer()) return;
        if (!SpeechRecognizer.isRecognitionAvailable(this)) {
            updateNotification("سرویس تشخیص گفتار روی این گوشی در دسترس نیست");
            stopSelf();
            return;
        }
        // Do not automatically force on-device recognition for Persian.
        // An on-device engine may exist without an installed fa-IR language pack.
        // Forcing offline mode in that case causes repeated language errors.
        // Use the system recognizer's online-capable path for Persian by default.
        recognizer = SpeechRecognizer.createSpeechRecognizer(this);
        localRecognition = false;
        recognizer.setRecognitionListener(new RecognitionListener() {
            @Override public void onReadyForSpeech(android.os.Bundle params) {
                handler.removeCallbacks(recognitionWatchdog);
                listening = true;
            }
            @Override public void onBeginningOfSpeech() {}
            @Override public void onRmsChanged(float rmsdB) {}
            @Override public void onBufferReceived(byte[] buffer) {}
            @Override public void onEndOfSpeech() {
                listening = false;
                // Normally onResults follows shortly. If the provider hangs, recreate
                // it after a generous grace period so natural pauses are not cut short.
                handler.removeCallbacks(recognitionWatchdog);
                handler.postDelayed(recognitionWatchdog, 12000L);
            }
            @Override public void onError(int error) {
                handler.removeCallbacks(recognitionWatchdog);
                listening = false;
                if (directMode) {
                    updateNotification("دریافت صدا ناموفق بود؛ دوباره تلاش کن");
                    stopSelf();
                } else {
                    consecutiveRecognitionErrors = Math.min(consecutiveRecognitionErrors + 1, 5);
                    long retryDelay = error == SpeechRecognizer.ERROR_RECOGNIZER_BUSY
                        ? 1400L
                        : Math.min(8000L, 500L * (1L << (consecutiveRecognitionErrors - 1)));
                    if (consecutiveRecognitionErrors >= 3) {
                        // Some Android speech providers leave a recognizer instance busy
                        // after repeated network/audio errors. Recreate it before retrying.
                        resetRecognizer();
                    }
                    updateNotification("اتصال گفتار ناپایدار است · تلاش دوباره تا " + (retryDelay / 1000.0) + " ثانیه دیگر");
                    scheduleRestart(retryDelay);
                }
            }
            @Override public void onResults(android.os.Bundle results) {
                handler.removeCallbacks(recognitionWatchdog);
                listening = false;
                consecutiveRecognitionErrors = 0;
                ArrayList<String> matches = results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                if (matches != null && !matches.isEmpty()) {
                    float confidence = -1f;
                    float[] scores = results.getFloatArray(SpeechRecognizer.CONFIDENCE_SCORES);
                    if (scores != null && scores.length > 0) confidence = scores[0];
                    handleTranscript(matches.get(0), confidence);
                }
                else if (directMode) stopSelf();
                if (!directMode && !acknowledgementSpeaking && !externalReplyPending) scheduleRestart(awaitingCommand ? 180 : 650);
            }
            @Override public void onPartialResults(android.os.Bundle partialResults) {
                if (!replyMonitoring || bargeInSignaled) return;
                ArrayList<String> partial = partialResults.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                if (partial == null || partial.isEmpty()) return;
                String heard = normalize(partial.get(0));
                boolean shortInterruption = heard.matches("(نه|بس کن|صبر کن|ساکت شو|قطع کن)");
                if (!shortInterruption && (heard.length() < 8 || isLikelyTtsEcho(heard))) return;
                bargeInSignaled = true;
                replyMonitoring = false;
                if (!isUiVisible()) stopBackgroundPlayback();
                Intent event = new Intent(ACTION_BARGE_IN);
                event.setPackage(getPackageName());
                event.putExtra("text", partial.get(0));
                sendBroadcast(event);
            }
            @Override public void onEvent(int eventType, android.os.Bundle params) {}
        });
        updateNotification(localRecognition
            ? "شنود محلی فعال است · بگو «الی»"
            : "شنود فعال است · تشخیص گفتار ممکن است به سرویس آنلاین گوشی وابسته باشد");
    }

    private void resetRecognizer() {
        handler.removeCallbacks(restartTask);
        handler.removeCallbacks(recognitionWatchdog);
        stopVoskRecognizer();
        SpeechRecognizer previous = recognizer;
        recognizer = null;
        listening = false;
        if (previous != null) {
            try { previous.cancel(); } catch (Exception ignored) {}
            try { previous.destroy(); } catch (Exception ignored) {}
        }
        createRecognizer();
    }

    private void startRecognition() {
        // Vosk owns one long-lived AudioRecord stream and emits a result for each
        // detected utterance; it must not be stopped/restarted between turns.
        if (voskSpeechService != null || recognizer == null || listening || externalReplyPending) return;
        try {
            Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "fa-IR");
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, "fa-IR");
            intent.putExtra(RecognizerIntent.EXTRA_ONLY_RETURN_LANGUAGE_PREFERENCE, false);
            intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3);
            intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
            // Give natural Persian pauses more room so a sentence is less likely
            // to be split into several tiny recognition turns.
            intent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 1500);
            intent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 1100);
            intent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_MINIMUM_LENGTH_MILLIS, 350);
            // Android 11 devices often have no Persian offline model. Allow the installed
            // speech service to use its online Persian recognizer on API 30.
            intent.putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, localRecognition);
            recognizer.startListening(intent);
            listening = true;
        } catch (SecurityException error) {
            updateNotification("مجوز میکروفون غیرفعال شده است");
            stopSelf();
        } catch (Exception error) {
            listening = false;
            scheduleRestart(1200);
        }
    }

    private void scheduleRestart(long delayMs) {
        handler.removeCallbacks(restartTask);
        handler.postDelayed(restartTask, delayMs);
    }

    private String normalize(String value) {
        return value == null ? "" : value.toLowerCase(Locale.ROOT)
            .replace('ي', 'ی').replace('ك', 'ک').trim();
    }

    private boolean isLikelyTtsEcho(String heardValue) {
        String heard = normalize(heardValue);
        String spoken = normalize(lastSpokenText);
        if (heard.isEmpty() || spoken.isEmpty()) return false;
        if (spoken.contains(heard) || heard.contains(spoken)) return true;
        String[] heardWords = heard.split("\\s+");
        String[] spokenWords = spoken.split("\\s+");
        java.util.HashSet<String> heardSet = new java.util.HashSet<>();
        java.util.HashSet<String> spokenSet = new java.util.HashSet<>();
        for (String word : heardWords) if (word.length() > 1) heardSet.add(word);
        for (String word : spokenWords) if (word.length() > 1) spokenSet.add(word);
        if (heardSet.isEmpty() || spokenSet.isEmpty()) return false;
        int overlap = 0;
        for (String word : heardSet) if (spokenSet.contains(word)) overlap++;
        return overlap / (double) Math.min(heardSet.size(), spokenSet.size()) >= 0.78;
    }

    private void handleTranscript(String raw, float confidence) {
        String text = normalize(raw);
        if (text.isEmpty()) {
            if (directMode) stopSelf();
            return;
        }
        if (directMode) {
            sendWake(text, true);
            updateNotification("فرمان صوتی دریافت شد");
            stopSelf();
            return;
        }

        // In always-on/background listening, accept only utterances explicitly
        // addressed to ELI. This prevents nearby conversations from becoming commands.
        // If Android supplies a confidence score, discard uncertain recognition too.
        if (confidence >= 0f && confidence < MIN_COMMAND_CONFIDENCE) {
            updateNotification("صدای نامطمئن در محیط شلوغ نادیده گرفته شد");
            return;
        }
        long now = System.currentTimeMillis();
        boolean commandAfterWake = awaitingCommand && now <= commandDeadline;
        if (awaitingCommand && now > commandDeadline) awaitingCommand = false;
        // A user-started conversation session remains active across app switches.
        // Before it starts, background speech still requires the explicit wake phrase.
        boolean foregroundConversationTurn = conversationMode && isUiVisible();
        java.util.regex.Matcher wakeMatcher = java.util.regex.Pattern
            .compile("(^|[\\s،,؛.!؟])(?:الی|ایلی|eli)(?=$|[\\s،,؛.!؟])", java.util.regex.Pattern.CASE_INSENSITIVE)
            .matcher(text);
        boolean explicitWakePhrase = false;
        if (wakeMatcher.find()) {
            int wakeAt = wakeMatcher.start() + wakeMatcher.group(1).length();
            if (wakeAt > 12) return;
            explicitWakePhrase = true;
            int wakeLength = wakeMatcher.group().trim().length();
            text = (text.substring(0, wakeAt) + " " + text.substring(wakeAt + wakeLength)).trim();
            text = text.replaceFirst("^[،,\\s]+", "").trim();
        } else if (commandAfterWake) {
            explicitWakePhrase = true;
            // Accept only the immediate command after the standalone wake phrase.
            awaitingCommand = false;
            followUpMode = false;
            text = text.trim();
        } else if (conversationMode && followUpMode) {
            // Continue a user-started session until the user explicitly stops it.
            explicitWakePhrase = true;
            text = text.trim();
        } else if (foregroundConversationTurn) {
            // The user deliberately opened the live-chat UI; accept the next natural turn.
            text = text.trim();
        } else {
            // Outside an explicitly started session, background speech still requires the wake phrase.
            return;
        }
        if (text.isEmpty()) {
            awaitingCommand = true;
            commandDeadline = System.currentTimeMillis() + 5000L;
            if (isUiVisible()) sendWake("", false);
            updateNotification("الی بیدار شد · فرمانت را بگو");
            // Avoid speaking over the microphone; listen for the command immediately.
            scheduleRestart(180);
            return;
        }
        // Every accepted turn has passed the explicit ELI wake-word gate.
        followUpMode = false;
        awaitingCommand = false;
        if (conversationMode && text.matches("(شنود را خاموش کن|شنود رو خاموش کن|گوش دادن را متوقف کن|گوش نده|دیگه گوش نده|دیگه گوش نکن|گفتگو را ببند|گفتگو رو ببند|مکالمه را تمام کن|مکالمه رو تموم کن|توقف کن)")) {
            conversationMode = false;
            followUpMode = false;
            awaitingCommand = false;
            getSharedPreferences("eli_wake_word", MODE_PRIVATE).edit()
                .putBoolean("conversation_mode_active", false).apply();
            updateNotification("نشست صوتی به درخواست تو پایان یافت");
            stopSelf();
            return;
        }
        if (conversationMode) {
            if (replyMonitoring || bargeInSignaled) {
                boolean echo = isLikelyTtsEcho(text);
                replyMonitoring = false;
                bargeInSignaled = false;
                if (echo) {
                    scheduleRestart(180);
                    return;
                }
            }
            if (isUiVisible()) {
                // Keep the full ELI command router available while its UI is alive.
                externalReplyPending = true;
                sendWake(text, true);
                followUpMode = true;

                updateNotification("گفتگوی پیوسته · نوبت جدید دریافت شد");
            } else {
                // Continue the user-started session across apps. Sensitive actions remain
                // gated by the foreground approval flow.
                if (!tryHandleBackgroundDeviceCommand(text)) answerInBackground(text);
                followUpMode = true;

            }
            return;
        }
        // In wake-word mode, background chat can answer safely without a WebView.
        // Device actions are deliberately not executed from this fallback.
        if (!isUiVisible()) {
            if (!tryHandleBackgroundDeviceCommand(text)) answerInBackground(text);
            return;
        }
        externalReplyPending = true;
        sendWake(text, true);
        updateNotification("فرمان دریافت شد · الی در حال پاسخ‌گویی است");
    }

    private boolean isUiVisible() {
        return getSharedPreferences("eli_wake_word", Context.MODE_PRIVATE)
            .getBoolean("ui_visible", true);
    }

    /**
     * Native background allowlist. Only reversible, low-risk commands are executed here.
     * Messaging, calls, payments, deletion and other sensitive actions stay in the app UI.
     */
    private boolean tryHandleBackgroundDeviceCommand(String rawCommand) {
        String command = normalizeBackgroundCommand(rawCommand);
        if (command.isEmpty()) return false;

        // Accessibility-backed interaction with the foreground app. The user must
        // explicitly enable ELI's Accessibility service in Android Settings first.
        EliAccessibilityService accessibility = EliAccessibilityService.getInstance();
        if (command.matches("(اعلان ها رو نشون بده|اعلان ها را نمایش بده|پنل اعلان ها|نوار اعلان ها)")) {
            updateNotification(accessibility != null && accessibility.performGlobalAction(android.accessibilityservice.AccessibilityService.GLOBAL_ACTION_NOTIFICATIONS)
                ? "پنل اعلان‌ها باز شد" : "بازکردن پنل اعلان‌ها ممکن نشد؛ دسترس‌پذیری را بررسی کن");
            return true;
        }
        if (command.matches("(تنظیمات سریع رو باز کن|تنظیمات سریع را باز کن|پنل تنظیمات سریع)")) {
            updateNotification(accessibility != null && accessibility.performGlobalAction(android.accessibilityservice.AccessibilityService.GLOBAL_ACTION_QUICK_SETTINGS)
                ? "تنظیمات سریع باز شد" : "بازکردن تنظیمات سریع ممکن نشد؛ دسترس‌پذیری را بررسی کن");
            return true;
        }
        if (command.matches("(قفل صفحه|گوشی رو قفل کن|صفحه رو قفل کن)")) {
            boolean ok = Build.VERSION.SDK_INT >= 28 && accessibility != null
                && accessibility.performGlobalAction(android.accessibilityservice.AccessibilityService.GLOBAL_ACTION_LOCK_SCREEN);
            updateNotification(ok ? "صفحه قفل شد" : "قفل صفحه در این نسخه اندروید یا تنظیمات دسترس‌پذیری در دسترس نیست");
            return true;
        }
        if (command.matches("(اسکرین شات بگیر|از صفحه عکس بگیر|عکس از صفحه بگیر)")) {
            boolean ok = Build.VERSION.SDK_INT >= 28 && accessibility != null
                && accessibility.performGlobalAction(android.accessibilityservice.AccessibilityService.GLOBAL_ACTION_TAKE_SCREENSHOT);
            updateNotification(ok ? "درخواست ثبت تصویر صفحه انجام شد" : "گرفتن تصویر صفحه در این نسخه اندروید یا تنظیمات دسترس‌پذیری در دسترس نیست");
            return true;
        }
        if (command.matches("(تماس ورودی رو جواب بده|تماس رو جواب بده|به تماس پاسخ بده|پاسخ تماس رو بده|جواب تماس رو بده)")) {
            updateNotification(accessibility != null && accessibility.answerIncomingCall()
                ? "دکمه پاسخ تماس انتخاب شد" : "صفحه تماس ورودی شناسایی نشد یا دکمه پاسخ در دسترس نیست");
            return true;
        }
        if (command.matches("(تماس ورودی رو رد کن|تماس رو رد کن|تماس رو قطع کن|رد تماس)")) {
            updateNotification(accessibility != null && accessibility.rejectIncomingCall()
                ? "دکمه رد تماس انتخاب شد" : "صفحه تماس ورودی شناسایی نشد یا دکمه رد در دسترس نیست");
            return true;
        }
        if (command.matches("(وضعیت گوشی رو بگو|وضعیت دستگاه رو بگو)")) {
            try {
                android.os.BatteryManager battery = (android.os.BatteryManager) getSystemService(BATTERY_SERVICE);
                int level = battery == null ? -1 : battery.getIntProperty(android.os.BatteryManager.BATTERY_PROPERTY_CAPACITY);
                PowerManager power = (PowerManager) getSystemService(POWER_SERVICE);
                updateNotification("وضعیت گوشی · باتری " + (level >= 0 ? level + "%" : "نامشخص")
                    + " · صفحه " + (power != null && power.isInteractive() ? "روشن" : "خاموش"));
            } catch (Exception error) { updateNotification("خواندن وضعیت گوشی ممکن نشد"); }
            return true;
        }

        if (command.matches("(برگرد عقب|عقب برگرد|بازگشت|صفحه قبل|برو عقب|برگرد صفحه قبل|به صفحه قبل برگرد|صفحه قبلی)")) {
            if (accessibility == null) updateNotification("برای کنترل صفحه، دسترس‌پذیری ELI را در تنظیمات اندروید فعال کن");
            else updateNotification(accessibility.performGlobalAction(android.accessibilityservice.AccessibilityService.GLOBAL_ACTION_BACK)
                ? "بازگشت انجام شد" : "بازگشت در این صفحه ممکن نشد");
            return true;
        }
        if (command.matches("(برو خانه|صفحه اصلی|صفحه خانه|برو صفحه اصلی)")) {
            if (accessibility == null) updateNotification("برای کنترل صفحه، دسترس‌پذیری ELI را در تنظیمات اندروید فعال کن");
            else updateNotification(accessibility.performGlobalAction(android.accessibilityservice.AccessibilityService.GLOBAL_ACTION_HOME)
                ? "به صفحه اصلی برگشتم" : "رفتن به صفحه اصلی ممکن نشد");
            return true;
        }
        if (command.matches("(برنامه های اخیر|برنامه‌های اخیر|نمایش برنامه های باز|برنامه های باز)")) {
            if (accessibility == null) updateNotification("برای کنترل صفحه، دسترس‌پذیری ELI را در تنظیمات اندروید فعال کن");
            else updateNotification(accessibility.performGlobalAction(android.accessibilityservice.AccessibilityService.GLOBAL_ACTION_RECENTS)
                ? "برنامه‌های اخیر نمایش داده شدند" : "نمایش برنامه‌های اخیر ممکن نشد");
            return true;
        }
        if (command.matches("(برو پایین|اسکرول پایین|صفحه رو پایین ببر|صفحه را پایین ببر)")) {
            updateNotification(accessibility != null && accessibility.scroll(true)
                ? "صفحه به پایین پیمایش شد" : "پیمایش پایین ممکن نشد؛ دسترس‌پذیری یا صفحه قابل پیمایش نیست");
            return true;
        }
        if (command.matches("(برو بالا|اسکرول بالا|صفحه رو بالا ببر|صفحه را بالا ببر)")) {
            updateNotification(accessibility != null && accessibility.scroll(false)
                ? "صفحه به بالا پیمایش شد" : "پیمایش بالا ممکن نشد؛ دسترس‌پذیری یا صفحه قابل پیمایش نیست");
            return true;
        }
        if (command.matches("(صفحه رو بخون|صفحه را بخوان|محتوای صفحه رو بخون|محتوای صفحه را بخوان|چی روی صفحه است|روی صفحه چی هست)")) {
            if (accessibility == null) {
                updateNotification("برای خواندن محتوای صفحه، دسترس‌پذیری ELI را فعال کن");
            } else {
                String screenText = accessibility.getActiveScreenContext();
                if (screenText == null || screenText.trim().isEmpty()) {
                    updateNotification("متن قابل خواندنی در صفحه پیدا نشد");
                } else if (textToSpeech != null && persianTtsReady) {
                    String spoken = screenText.substring(0, Math.min(screenText.length(), 1400));
                    lastSpokenText = spoken;
                    replyMonitoring = true;
                    bargeInSignaled = false;
                    textToSpeech.speak(spoken, TextToSpeech.QUEUE_FLUSH, null, "eli_screen_read");
                    updateNotification("محتوای قابل مشاهده صفحه را می‌خوانم؛ با صحبت‌کردن می‌توانی قطع کنی");
                } else {
                    updateNotification("صدای فارسی آماده نیست؛ متن صفحه از دسترس‌پذیری دریافت شد اما خوانده نشد");
                }
            }
            return true;
        }
        Matcher swipe = Pattern.compile("^(?:صفحه را |صفحه رو |)به (بالا|پایین|چپ|راست) بکش$").matcher(command);
        if (swipe.matches()) {
            String direction = swipe.group(1);
            String code = direction.equals("بالا") ? "up" : direction.equals("پایین") ? "down"
                : direction.equals("چپ") ? "left" : "right";
            updateNotification(accessibility != null && accessibility.swipe(code)
                ? "حرکت لمسی به " + direction + " اجرا شد" : "حرکت لمسی ممکن نشد؛ دسترس‌پذیری ELI را بررسی کن");
            return true;
        }
        Matcher profile = Pattern.compile("^(?:پروفایل|صفحه شخصی|حساب کاربری) (.+?)(?: رو| را)? (?:باز کن|برو|نشون بده)$").matcher(command);
        if (profile.matches()) {
            String target = profile.group(1).trim();
            boolean ok = accessibility != null && accessibility.openProfile(target);
            updateNotification(ok
                ? "درخواست بازکردن پروفایل «" + target + "» اجرا شد"
                : "«" + target + "» در صفحه فعلی پیدا نشد؛ ابتدا نتیجه جست‌وجوی همان شخص را باز کن");
            return true;
        }
        Matcher tap = Pattern.compile("^(?:روی|روى) (.+?) (?:بزن|کلیک کن|انتخاب کن)$").matcher(command);
        if (tap.matches()) {
            String target = tap.group(1).trim();
            if (target.matches("(?i).*(ارسال|فرستادن|پرداخت|خرید|حذف|پاک کردن|تأیید|تایید|ثبت نهایی|انتشار|send|pay|purchase|delete|confirm).*")) {
                updateNotification("این گزینه حساس است؛ برای جلوگیری از اجرای ناخواسته، برنامه ELI را باز کن و عملیات را با تأیید امن انجام بده.");
                return true;
            }
            updateNotification(accessibility != null && accessibility.clickText(target)
                ? "روی «" + target + "» زدم" : "گزینه «" + target + "» پیدا نشد یا قابل انتخاب نیست؛ دسترس‌پذیری ELI را بررسی کن");
            return true;
        }
        Matcher type = Pattern.compile("^(?:داخل|توی) (.+?) بنویس (.+)$").matcher(command);
        if (type.matches()) {
            String target = type.group(1).trim();
            String value = type.group(2).trim();
            updateNotification(accessibility != null && accessibility.setText(target, value)
                ? "متن در فیلد انتخاب‌شده وارد شد" : "فیلد متنی پیدا نشد یا قابل ویرایش نیست");
            return true;
        }

        if (command.matches("(الی )?(شنود را خاموش کن|شنود رو خاموش کن|گوش دادن را متوقف کن|گفتگو را ببند|گفتگو رو ببند)")) {
            conversationMode = false;
            followUpMode = false;
            awaitingCommand = false;
            getSharedPreferences("eli_wake_word", MODE_PRIVATE).edit()
                .putBoolean("conversation_mode_active", false).apply();
            updateNotification("شنود به درخواست تو خاموش شد");
            stopSelf();
            return true;
        }

        if (command.matches(".*(پیام بفرست|پیام ارسال کن|تماس بگیر|زنگ بزن|پرداخت کن|خرید کن|حذف کن|پاک کن|ارسال کن).*")) {
            updateNotification("برای این اقدام حساس، برنامه ELI را باز کن تا جزئیات و تأیید لازم نمایش داده شود");
            return true;
        }

        if (command.matches("(تنظیمات دسترس پذیری|تنظیمات دسترسی پذیری|دسترس پذیری الی|دسترسی پذیری الی)")) {
            try {
                Intent intent = new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS);
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(intent);
                updateNotification("تنظیمات دسترس‌پذیری باز شد؛ سرویس ELI را خودت فعال کن");
            } catch (Exception error) {
                updateNotification("بازکردن تنظیمات دسترس‌پذیری ممکن نشد");
            }
            return true;
        }

        Matcher volume = Pattern.compile("^(?:صدای گوشی|صدا)(?: رو)? (کم کن|زیاد کن|بی صدا کن|از بی صدا دربیار)$").matcher(command);
        if (volume.matches()) {
            AudioManager audio = (AudioManager) getSystemService(AUDIO_SERVICE);
            if (audio == null) {
                updateNotification("کنترل صدا روی این دستگاه در دسترس نیست");
            } else {
                String action = volume.group(1);
                int direction = action.contains("زیاد") ? AudioManager.ADJUST_RAISE
                    : action.contains("بی صدا کن") ? AudioManager.ADJUST_MUTE
                    : action.contains("در بی") ? AudioManager.ADJUST_UNMUTE : AudioManager.ADJUST_LOWER;
                audio.adjustStreamVolume(AudioManager.STREAM_MUSIC, direction, 0);
                updateNotification("فرمان تنظیم صدای رسانه اجرا شد");
            }
            return true;
        }

        Matcher speaker = Pattern.compile("^(?:بلندگو|اسپیکر)(?:ی تماس)? (?:رو )?(روشن کن|فعال کن|خاموش کن|غیرفعال کن)$").matcher(command);
        if (speaker.matches()) {
            AudioManager audio = (AudioManager) getSystemService(AUDIO_SERVICE);
            int mode = audio == null ? AudioManager.MODE_NORMAL : audio.getMode();
            if (audio == null || (mode != AudioManager.MODE_IN_CALL && mode != AudioManager.MODE_IN_COMMUNICATION)) {
                updateNotification("تماس فعالی برای تغییر بلندگو پیدا نشد؛ در تماس برنامه‌ای، دکمه بلندگو را در همان برنامه انتخاب کن");
            } else {
                boolean enabled = speaker.group(1).equals("روشن کن") || speaker.group(1).equals("فعال کن");
                try {
                    if (Build.VERSION.SDK_INT >= 31) {
                        android.media.AudioDeviceInfo device = null;
                        for (android.media.AudioDeviceInfo candidate : audio.getAvailableCommunicationDevices()) {
                            if (candidate.getType() == android.media.AudioDeviceInfo.TYPE_BUILTIN_SPEAKER) { device = candidate; break; }
                        }
                        if (device != null) audio.setCommunicationDevice(enabled ? device : null);
                        else audio.setSpeakerphoneOn(enabled);
                    } else audio.setSpeakerphoneOn(enabled);
                    updateNotification(enabled ? "بلندگوی تماس فعال شد" : "بلندگوی تماس خاموش شد");
                } catch (Exception error) { updateNotification("تغییر بلندگوی تماس انجام نشد"); }
            }
            return true;
        }
        if (command.matches("(گوشی رو سایلنت کن|گوشی را سایلنت کن|حالت سکوت|گوشی رو بی صدا کن|زنگ گوشی رو قطع کن)")) {
            AudioManager audio = (AudioManager) getSystemService(AUDIO_SERVICE);
            android.app.NotificationManager nm = (android.app.NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            if (Build.VERSION.SDK_INT >= 23 && nm != null && !nm.isNotificationPolicyAccessGranted()) {
                try {
                    Intent settings = new Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS);
                    settings.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(settings);
                    updateNotification("برای فعال‌کردن سکوت، اجازه «مزاحم نشوید» را در تنظیمات اندروید به ELI بده");
                } catch (Exception error) { updateNotification("تنظیم مجوز سکوت باز نشد"); }
            } else if (audio != null) {
                try { audio.setRingerMode(AudioManager.RINGER_MODE_SILENT); updateNotification("حالت سکوت گوشی فعال شد"); }
                catch (Exception error) { updateNotification("فعال‌کردن حالت سکوت ممکن نشد"); }
            }
            return true;
        }
        if (command.matches("(حالت عادی|سایلنت رو خاموش کن|گوشی رو از سکوت دربیار|زنگ گوشی رو روشن کن)")) {
            AudioManager audio = (AudioManager) getSystemService(AUDIO_SERVICE);
            if (audio == null) updateNotification("مدیریت حالت زنگ در دسترس نیست");
            else try { audio.setRingerMode(AudioManager.RINGER_MODE_NORMAL); updateNotification("حالت زنگ عادی فعال شد"); }
                catch (Exception error) { updateNotification("بازگرداندن حالت زنگ ممکن نشد"); }
            return true;
        }
        if (command.matches("(فقط لرزش|حالت لرزش|گوشی رو روی ویبره بذار)")) {
            AudioManager audio = (AudioManager) getSystemService(AUDIO_SERVICE);
            if (audio == null) updateNotification("مدیریت حالت زنگ در دسترس نیست");
            else try { audio.setRingerMode(AudioManager.RINGER_MODE_VIBRATE); updateNotification("حالت لرزش فعال شد"); }
                catch (Exception error) { updateNotification("فعال‌کردن حالت لرزش ممکن نشد"); }
            return true;
        }
        Matcher media = Pattern.compile("^(?:آهنگ|موسیقی)(?: رو)? (پخش کن|ادامه بده|متوقف کن|مکث کن|بعدی|قبلی)$").matcher(command);
        if (media.matches()) {
            AudioManager audio = (AudioManager) getSystemService(AUDIO_SERVICE);
            if (audio == null) {
                updateNotification("کنترل رسانه در دسترس نیست");
            } else {
                String action = media.group(1);
                int key = action.equals("بعدی") ? KeyEvent.KEYCODE_MEDIA_NEXT
                    : action.equals("قبلی") ? KeyEvent.KEYCODE_MEDIA_PREVIOUS
                    : action.contains("متوقف") || action.contains("مکث") ? KeyEvent.KEYCODE_MEDIA_PAUSE
                    : KeyEvent.KEYCODE_MEDIA_PLAY;
                audio.dispatchMediaKeyEvent(new KeyEvent(KeyEvent.ACTION_DOWN, key));
                audio.dispatchMediaKeyEvent(new KeyEvent(KeyEvent.ACTION_UP, key));
                updateNotification("فرمان کنترل رسانه اجرا شد");
            }
            return true;
        }

        Matcher setting = Pattern.compile("^(?:(?:برو داخل )?تنظیمات(?: گوشی)?\\s+)?(وای فای|بلوتوث|موقعیت مکانی|مکان|صدا|برنامه ها|باتری)(?:\\s+(?:رو|را))?(?:\\s+(?:باز کن|برو|روشن کن|خاموش کن|فعال کن|غیرفعال کن))?$").matcher(command);
        if (setting.matches()) {
            String section = setting.group(1);
            Intent intent;
            if (section.equals("وای فای")) intent = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                ? new Intent(Settings.Panel.ACTION_WIFI) : new Intent(Settings.ACTION_WIFI_SETTINGS);
            else if (section.equals("بلوتوث")) intent = new Intent(Settings.ACTION_BLUETOOTH_SETTINGS);
            else if (section.equals("موقعیت مکانی") || section.equals("مکان")) intent = new Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS);
            else if (section.equals("صدا")) intent = new Intent(Settings.ACTION_SOUND_SETTINGS);
            else if (section.equals("برنامه ها")) intent = new Intent(Settings.ACTION_APPLICATION_SETTINGS);
            else intent = new Intent(Settings.ACTION_BATTERY_SAVER_SETTINGS);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            try {
                startActivity(intent);
                updateNotification((section.equals("وای فای") || section.equals("بلوتوث"))
                    ? "پنل تنظیمات " + section + " باز شد؛ تغییر نهایی را در کنترل اندروید انجام بده"
                    : "تنظیمات " + section + " باز شد");
            } catch (Exception error) {
                updateNotification("بازکردن تنظیمات ممکن نشد");
            }
            return true;
        }

        String appName = null;
        Matcher inside = Pattern.compile("^(?:برو داخل|برو به|برو) (.+)$").matcher(command);
        Matcher open = Pattern.compile("^(?:برنامه )?(.+?) (?:رو|را) (?:باز کن|اجرا کن)$").matcher(command);
        if (inside.matches()) appName = inside.group(1).trim();
        else if (open.matches()) appName = open.group(1).trim();
        if (appName == null || appName.isEmpty()) return false;

        SharedPreferences prefs = getSharedPreferences("eli_wake_word", MODE_PRIVATE);
        if (!prefs.getBoolean("app_launch_enabled", true)) {
            updateNotification("اجازه بازکردن برنامه‌ها در تنظیمات ELI خاموش است");
            return true;
        }
        launchInstalledApp(appName);
        return true;
    }

    private String normalizeBackgroundCommand(String value) {
        String command = normalize(value).replace('\u200c', ' ').replaceAll("\\s+", " ").trim();
        command = command.replaceFirst("^(?:لطفا|لطفاً|خواهشا|خواهشاً)\\s+", "");
        command = command.replaceFirst("^(?:من\\s+)?(?:می\\s*خوام|می\\s*خواهم)\\s+(?:که\\s+)?(?:برم|بروم)\\s+(?:به\\s+|داخل\\s+|توی\\s+|تو\\s+)?", "برو داخل ");
        command = command.replaceFirst("^وارد\\s+(.+?)\\s+(?:شو|بشو)$", "برو داخل $1");
        command = command.replaceFirst("^برو\\s+(?:توی|تو)\\s+", "برو داخل ");
        command = command.replaceFirst("^(?:من\\s+)?(?:می\\s*خوام|می\\s*خواهم)\\s+(.+?)\\s+(?:رو|را)\\s+(?:باز کنم|اجرا کنم|راه بندازم)$", "برنامه $1 رو باز کن");
        command = command.replaceFirst("^(.+?)\\s+(?:رو|را)\\s+(?:اجرا کن|راه بنداز|بیار بالا)$", "برنامه $1 رو باز کن");
        command = command.replaceFirst("^برنامه\\s+(.+?)\\s+(?:را|رو)\\s+(?:اجرا کن|بیار بالا)$", "برنامه $1 رو باز کن");
        return command.replaceAll("\\s+", " ").trim();
    }

    private void launchInstalledApp(String requestedName) {
        String name = requestedName.toLowerCase(Locale.ROOT).trim()
            .replaceFirst("^برنامه\\s+", "").replaceFirst("^اپلیکیشن\\s+", "");
        boolean whatsappAlias = name.equals("واتساپ") || name.equals("واتس اپ") || name.equals("whatsapp")
            || name.equals("گوگل واتساپ") || name.equals("واتساپ گوگل");
        if (whatsappAlias) name = "واتساپ";
        String packageName = null;
        if (name.equals("واتساپ") || name.equals("واتس اپ") || name.equals("whatsapp")) packageName = "com.whatsapp";
        else if (name.equals("واتساپ بیزینس") || name.equals("whatsapp business")) packageName = "com.whatsapp.w4b";
        else if (name.equals("تلگرام") || name.equals("telegram")) packageName = "org.telegram.messenger";
        else if (name.equals("اینستاگرام") || name.equals("اینستا") || name.equals("instagram")) packageName = "com.instagram.android";
        else if (name.equals("یوتیوب") || name.equals("youtube")) packageName = "com.google.android.youtube";
        else if (name.equals("گوگل مپس") || name.equals("نقشه") || name.equals("maps")) packageName = "com.google.android.apps.maps";
        else if (name.equals("کروم") || name.equals("chrome") || name.equals("مرورگر")) packageName = "com.android.chrome";
        else if (name.equals("جیمیل") || name.equals("gmail")) packageName = "com.google.android.gm";

        Intent launch = packageName == null ? null : getPackageManager().getLaunchIntentForPackage(packageName);
        if (launch == null) {
            try {
                List<ApplicationInfo> installed = getPackageManager().getInstalledApplications(PackageManager.GET_META_DATA);
                for (ApplicationInfo info : installed) {
                    CharSequence label = getPackageManager().getApplicationLabel(info);
                    if (label != null && label.toString().toLowerCase(Locale.ROOT).contains(name)) {
                        launch = getPackageManager().getLaunchIntentForPackage(info.packageName);
                        if (launch != null) break;
                    }
                }
            } catch (Exception ignored) {}
        }
        if (launch == null) {
            updateNotification("برنامه «" + requestedName + "» نصب نیست یا پیدا نشد");
            return;
        }
        try {
            launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(launch);
            updateNotification("برنامه " + requestedName + " باز شد");
        } catch (Exception error) {
            updateNotification("بازکردن " + requestedName + " ناموفق بود");
        }
    }

    // This fallback is chat-only. Actions outside the native safe allowlist and all
    // sensitive operations stay in the foreground app, where explicit approval applies.
    private void answerInBackground(String command) {
        acknowledgementSpeaking = true;
        updateNotification("الی در حال آماده‌کردن پاسخ صوتی است");
        new Thread(() -> {
            HttpURLConnection connection = null;
            String reply;
            try {
                URL endpoint = new URL("https://eli-core.msmtalane.workers.dev/api/chat");
                connection = (HttpURLConnection) endpoint.openConnection();
                connection.setRequestMethod("POST");
                connection.setConnectTimeout(12000);
                connection.setReadTimeout(30000);
                connection.setDoOutput(true);
                connection.setRequestProperty("Content-Type", "application/json; charset=utf-8");
                connection.setRequestProperty("Accept", "application/json");
                JSONObject body = new JSONObject();
                body.put("message",
                    "این پیام در حالت مکالمه صوتی پس‌زمینه دریافت شده است. فقط پاسخ گفتگویی فارسی بده. " +
                    "هیچ فرمانی روی گوشی اجرا نکن، پیام یا محتوایی ارسال نکن، چیزی را حذف یا تغییر نده، " +
                    "و هرگز ادعا نکن عملی انجام شده است. اگر کاربر اجرای عملی می‌خواهد، توضیح بده برای " +
                    "اجرای امن آن باید برنامه ELI باز شود و تأیید لازم انجام شود.\\n\\n" +
                    "پیام کاربر: " + command);
                SharedPreferences contextPrefs = getSharedPreferences("eli_wake_word", Context.MODE_PRIVATE);
                org.json.JSONArray savedHistory;
                org.json.JSONArray savedMemories;
                try {
                    savedHistory = new org.json.JSONArray(contextPrefs.getString("conversation_history", "[]"));
                } catch (Exception ignored) {
                    savedHistory = new org.json.JSONArray();
                }
                try {
                    savedMemories = new org.json.JSONArray(contextPrefs.getString("conversation_memories", "[]"));
                } catch (Exception ignored) {
                    savedMemories = new org.json.JSONArray();
                }
                body.put("history", savedHistory);
                body.put("memories", savedMemories);
                try (OutputStream output = connection.getOutputStream()) {
                    output.write(body.toString().getBytes(StandardCharsets.UTF_8));
                }
                int statusCode = connection.getResponseCode();
                InputStream stream = statusCode >= 200 && statusCode < 300
                    ? connection.getInputStream() : connection.getErrorStream();
                StringBuilder response = new StringBuilder();
                if (stream != null) {
                    try (BufferedReader reader = new BufferedReader(new InputStreamReader(stream, StandardCharsets.UTF_8))) {
                        String line;
                        while ((line = reader.readLine()) != null) response.append(line);
                    }
                }
                JSONObject result = new JSONObject(response.toString());
                if (statusCode < 200 || statusCode >= 300) {
                    throw new IllegalStateException(result.optString("error", "پاسخ هسته دریافت نشد."));
                }
                reply = result.optString("reply", "").trim();
                if (reply.isEmpty()) throw new IllegalStateException("پاسخ خالی از هسته دریافت شد.");
            } catch (Exception error) {
                reply = "الان نتوانستم به هسته وصل شوم. اتصال اینترنت را بررسی کن و دوباره بگو.";
            } finally {
                if (connection != null) connection.disconnect();
            }
            final String spokenReply = reply;
            handler.post(() -> speakBackgroundReply(spokenReply));
        }, "ELI-background-chat").start();
    }

    // Use the same Persian cloud voice as the foreground app, rather than a
    // different device-specific Android voice in background conversations.
    private void speakBackgroundReply(String reply) {
        final String spokenText = persianSpeechOnly(reply);
        if (spokenText.isEmpty()) {
            finishBackgroundSpeech();
            return;
        }
        handler.post(() -> {
            lastSpokenText = spokenText;
            replyMonitoring = true;
            bargeInSignaled = false;
            externalReplyPending = false;
            scheduleRestart(180);
        });
        updateNotification("الی در حال آماده‌سازی پاسخ صوتی فارسی است");
        new Thread(() -> {
            ArrayList<File> files = new ArrayList<>();
            try {
                ArrayList<String> chunks = splitSpeechChunks(spokenText, 850);
                for (int i = 0; i < chunks.size(); i++) {
                    HttpURLConnection connection = null;
                    try {
                        URL endpoint = new URL("https://eli-core.msmtalane.workers.dev/api/speech");
                        connection = (HttpURLConnection) endpoint.openConnection();
                        connection.setRequestMethod("POST");
                        connection.setConnectTimeout(12000);
                        connection.setReadTimeout(45000);
                        connection.setDoOutput(true);
                        connection.setRequestProperty("Content-Type", "application/json; charset=utf-8");
                        connection.setRequestProperty("Accept", "application/json");
                        JSONObject body = new JSONObject();
                        body.put("text", chunks.get(i));
                        body.put("voice", "Kore");
                        try (OutputStream output = connection.getOutputStream()) {
                            output.write(body.toString().getBytes(StandardCharsets.UTF_8));
                        }
                        int code = connection.getResponseCode();
                        InputStream stream = code >= 200 && code < 300
                            ? connection.getInputStream() : connection.getErrorStream();
                        StringBuilder raw = new StringBuilder();
                        if (stream != null) {
                            try (BufferedReader reader = new BufferedReader(new InputStreamReader(stream, StandardCharsets.UTF_8))) {
                                String line;
                                while ((line = reader.readLine()) != null) raw.append(line);
                            }
                        }
                        JSONObject result = new JSONObject(raw.toString());
                        if (code < 200 || code >= 300) {
                            throw new IllegalStateException(result.optString("error", "تولید صدای فارسی ناموفق بود."));
                        }
                        String encoded = result.optString("audio", "");
                        if (encoded.isEmpty()) throw new IllegalStateException("فایل صوتی از هسته دریافت نشد.");
                        byte[] audio = Base64.decode(encoded, Base64.DEFAULT);
                        String mime = result.optString("mimeType", "audio/wav").toLowerCase(Locale.ROOT);
                        boolean pcm = mime.contains("l16") || mime.contains("audio/pcm");
                        if (pcm) audio = wrapPcmAsWav(audio, sampleRateFromMime(mime));
                        File file = new File(getCacheDir(), "eli-voice-" + System.currentTimeMillis() + "-" + i + (pcm ? ".wav" : ".audio"));
                        try (FileOutputStream output = new FileOutputStream(file)) { output.write(audio); }
                        files.add(file);
                    } finally {
                        if (connection != null) connection.disconnect();
                    }
                }
                handler.post(() -> {
                    backgroundAudioFiles.addAll(files);
                    playBackgroundAudio(files, 0, reply);
                });
            } catch (Exception error) {
                for (File file : files) { try { file.delete(); } catch (Exception ignored) {} }
                handler.post(() -> {
                    updateNotification("صدای ابری در دسترس نبود · صدای جایگزین گوشی");
                    speakBackgroundReplyWithSystemTts(reply);
                });
            }
        }, "ELI-background-speech").start();
    }

    private String persianSpeechOnly(String value) {
        if (value == null) return "";
        return value.replaceAll("https?://\\\\S+", " ")
            .replaceAll("\\\\b[A-Za-z][A-Za-z0-9._+/#:-]*\\\\b", " ")
            .replaceAll("[_*#~]+", " ")
            .replaceAll("\\\\s+", " ")
            .trim();
    }

    private ArrayList<String> splitSpeechChunks(String value, int maxLength) {
        ArrayList<String> chunks = new ArrayList<>();
        String remaining = value == null ? "" : value.trim();
        while (remaining.length() > maxLength) {
            int cut = remaining.lastIndexOf(' ', maxLength);
            if (cut < maxLength / 2) cut = maxLength;
            chunks.add(remaining.substring(0, cut).trim());
            remaining = remaining.substring(cut).trim();
        }
        if (!remaining.isEmpty()) chunks.add(remaining);
        return chunks;
    }

    private int sampleRateFromMime(String mime) {
        Matcher matcher = Pattern.compile("rate=(\\d+)").matcher(mime);
        if (matcher.find()) {
            try { return Integer.parseInt(matcher.group(1)); } catch (Exception ignored) {}
        }
        return 24000;
    }

    private byte[] wrapPcmAsWav(byte[] pcm, int sampleRate) throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream(44 + pcm.length);
        writeAscii(out, "RIFF");
        writeIntLittleEndian(out, 36 + pcm.length);
        writeAscii(out, "WAVE");
        writeAscii(out, "fmt ");
        writeIntLittleEndian(out, 16);
        writeShortLittleEndian(out, 1);
        writeShortLittleEndian(out, 1);
        writeIntLittleEndian(out, sampleRate);
        writeIntLittleEndian(out, sampleRate * 2);
        writeShortLittleEndian(out, 2);
        writeShortLittleEndian(out, 16);
        writeAscii(out, "data");
        writeIntLittleEndian(out, pcm.length);
        out.write(pcm);
        return out.toByteArray();
    }

    private void writeAscii(ByteArrayOutputStream out, String value) throws Exception {
        out.write(value.getBytes(StandardCharsets.US_ASCII));
    }
    private void writeIntLittleEndian(ByteArrayOutputStream out, int value) {
        out.write(value & 0xff); out.write((value >> 8) & 0xff);
        out.write((value >> 16) & 0xff); out.write((value >> 24) & 0xff);
    }
    private void writeShortLittleEndian(ByteArrayOutputStream out, int value) {
        out.write(value & 0xff); out.write((value >> 8) & 0xff);
    }

    private void playBackgroundAudio(ArrayList<File> files, int index, String originalReply) {
        if (index >= files.size()) {
            cleanupBackgroundAudio(files);
            finishBackgroundSpeech();
            return;
        }
        File file = files.get(index);
        try {
            MediaPlayer player = new MediaPlayer();
            backgroundPlayer = player;
            player.setOnCompletionListener(done -> {
                try { done.release(); } catch (Exception ignored) {}
                if (backgroundPlayer == done) backgroundPlayer = null;
                try { file.delete(); } catch (Exception ignored) {}
                playBackgroundAudio(files, index + 1, originalReply);
            });
            player.setOnErrorListener((failed, what, extra) -> {
                try { failed.release(); } catch (Exception ignored) {}
                if (backgroundPlayer == failed) backgroundPlayer = null;
                cleanupBackgroundAudio(files);
                speakBackgroundReplyWithSystemTts(originalReply);
                return true;
            });
            player.setDataSource(file.getAbsolutePath());
            player.setOnPreparedListener(MediaPlayer::start);
            player.prepareAsync();
            updateNotification("الی در حال صحبت است · گفتگوی فارسی پیوسته");
        } catch (Exception error) {
            if (backgroundPlayer != null) {
                try { backgroundPlayer.release(); } catch (Exception ignored) {}
                backgroundPlayer = null;
            }
            cleanupBackgroundAudio(files);
            speakBackgroundReplyWithSystemTts(originalReply);
        }
    }

    private void stopBackgroundPlayback() {
        if (backgroundPlayer != null) {
            try { backgroundPlayer.stop(); backgroundPlayer.release(); } catch (Exception ignored) {}
            backgroundPlayer = null;
        }
        // Barge-in must stop both streamed audio and Android's fallback/screen-reader TTS.
        if (textToSpeech != null) {
            try { textToSpeech.stop(); } catch (Exception ignored) {}
        }
        cleanupBackgroundAudio(new ArrayList<>(backgroundAudioFiles));
        acknowledgementSpeaking = false;
        replyMonitoring = false;
        externalReplyPending = false;
    }

    private void cleanupBackgroundAudio(ArrayList<File> files) {
        for (File file : files) { try { file.delete(); } catch (Exception ignored) {} }
        files.clear();
        backgroundAudioFiles.clear();
    }

    private void finishBackgroundSpeech() {
        acknowledgementSpeaking = false;
        replyMonitoring = false;
        followUpMode = true;

        updateNotification("پاسخ تمام شد · آماده شنیدن ادامه گفتگو");
        scheduleRestart(350);
    }

    private void speakBackgroundReplyWithSystemTts(String reply) {
        lastSpokenText = persianSpeechOnly(reply);
        replyMonitoring = !lastSpokenText.isEmpty();
        bargeInSignaled = false;
        externalReplyPending = false;
        scheduleRestart(180);
        if (textToSpeech == null || !persianTtsReady) {
            acknowledgementSpeaking = false;
            updateNotification("پاسخ آماده شد، اما صدای فارسی گوشی در دسترس نیست");
            scheduleRestart(500);
            return;
        }
        if (lastSpokenText.isEmpty()) {
            acknowledgementSpeaking = false;
            updateNotification("پاسخ قابل پخش فارسی نبود؛ متن پاسخ در برنامه باقی می‌ماند");
            scheduleRestart(500);
            return;
        }
        int result = textToSpeech.speak(lastSpokenText, TextToSpeech.QUEUE_FLUSH, null,
            "eli-background-fallback-" + System.currentTimeMillis());
        if (result == TextToSpeech.ERROR) {
            acknowledgementSpeaking = false;
            updateNotification("پخش پاسخ صوتی ناموفق بود");
            scheduleRestart(500);
        }
    }

    private void sendWake(String text, boolean hasCommand) {
        SharedPreferences prefs = getSharedPreferences("eli_wake_word", Context.MODE_PRIVATE);
        long id = System.currentTimeMillis();
        prefs.edit().putString("pending_text", text)
            .putBoolean("pending_has_command", hasCommand)
            .putLong("pending_id", id).apply();
        Intent event = new Intent(ACTION_WAKE);
        event.setPackage(getPackageName());
        event.putExtra("text", text);
        event.putExtra("hasCommand", hasCommand);
        event.putExtra("id", id);
        sendBroadcast(event);
    }

    private Notification buildNotification(String message) {
        Intent open = new Intent(this, MainActivity.class);
        open.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pending = PendingIntent.getActivity(this, 7105, open,
            PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0));
        Notification.Builder builder = Build.VERSION.SDK_INT >= 26
            ? new Notification.Builder(this, CHANNEL_ID)
            : new Notification.Builder(this);
        return builder.setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setContentTitle("ELI · بیدارباش صوتی")
            .setContentText(message)
            .setContentIntent(pending)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .build();
    }

    private void updateNotification(String message) {
        NotificationManager manager = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (manager != null) manager.notify(NOTIFICATION_ID, buildNotification(message));
    }

    private void vibrateMicOpened() {
        try {
            Vibrator vibrator = (Vibrator) getSystemService(VIBRATOR_SERVICE);
            if (vibrator == null || !vibrator.hasVibrator()) return;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                vibrator.vibrate(VibrationEffect.createWaveform(new long[]{0, 45, 65, 45}, -1));
            } else {
                vibrator.vibrate(new long[]{0, 45, 65, 45}, -1);
            }
        } catch (Exception ignored) {}
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel channel = new NotificationChannel(CHANNEL_ID, "ELI voice wake-up (silent)", NotificationManager.IMPORTANCE_LOW);
            channel.setDescription("اعلان بی‌صدای دائمی هنگام فعال‌بودن شنود فرمان بیدارباش الی");
            // Recognition start/stop can be frequent; never play a notification tone for these updates.
            channel.setSound(null, null);
            channel.enableVibration(false);
            channel.setShowBadge(false);
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager != null) manager.createNotificationChannel(channel);
        }
    }

    @Override
    public void onDestroy() {
        handler.removeCallbacksAndMessages(null);
        if (recognizer != null) {
            try { recognizer.cancel(); recognizer.destroy(); } catch (Exception ignored) {}
            recognizer = null;
        }
        stopVoskRecognizer();
        if (backgroundPlayer != null) {
            try { backgroundPlayer.stop(); backgroundPlayer.release(); } catch (Exception ignored) {}
            backgroundPlayer = null;
        }
        cleanupBackgroundAudio(new ArrayList<>(backgroundAudioFiles));
        if (textToSpeech != null) {
            try { textToSpeech.stop(); textToSpeech.shutdown(); } catch (Exception ignored) {}
            textToSpeech = null;
        }
        listening = false;
        if (wakeLock != null && wakeLock.isHeld()) {
            try { wakeLock.release(); } catch (Exception ignored) {}
        }
        wakeLock = null;
        sendBroadcast(new Intent(ACTION_STOPPED).setPackage(getPackageName()));
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }
}
