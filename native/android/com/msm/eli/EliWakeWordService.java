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
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;

import org.json.JSONObject;
import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Locale;

public class EliWakeWordService extends Service {
    public static final String ACTION_WAKE = "com.msm.eli.WAKE_WORD";
    public static final String ACTION_PAUSE_FOR_REPLY = "com.msm.eli.PAUSE_FOR_REPLY";
    public static final String ACTION_RESUME_AFTER_REPLY = "com.msm.eli.RESUME_AFTER_REPLY";
    private static final String CHANNEL_ID = "eli_wake_listener";
    private static final int NOTIFICATION_ID = 7104;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private SpeechRecognizer recognizer;
    private boolean listening = false;
    private boolean awaitingCommand = false;
    private long commandDeadline = 0L;
    // After an in-app answer, briefly accept the next user turn without requiring
    // the wake word again. The session returns to wake-word mode after 30 seconds.
    private boolean followUpMode = false;
    private long followUpDeadline = 0L;
    private boolean localRecognition = false;
    private boolean directMode = false;
    // Persistent voice session: accept natural follow-up turns until the user closes voice.
    private boolean sessionMode = false;
    private boolean acknowledgementSpeaking = false;
    private boolean externalReplyPending = false;
    private TextToSpeech textToSpeech;
    private PowerManager.WakeLock wakeLock;
    private boolean persianTtsReady = false;
    // Avoid a tight retry loop when Android's speech provider is offline or busy.
    private int consecutiveRecognitionErrors = 0;

    private final Runnable restartTask = new Runnable() {
        @Override public void run() { startRecognition(); }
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
                            followUpMode = true;
                            followUpDeadline = System.currentTimeMillis() + 30000L;
                            scheduleRestart(350);
                        });
                    }
                    @Override public void onError(String utteranceId) {
                        handler.post(() -> {
                            acknowledgementSpeaking = false;
                            followUpMode = true;
                            followUpDeadline = System.currentTimeMillis() + 30000L;
                            scheduleRestart(350);
                        });
                    }
                });
            }
        });
        createRecognizer();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent == null ? null : intent.getAction();
        if (ACTION_PAUSE_FOR_REPLY.equals(action)) {
            externalReplyPending = true;
            followUpMode = false;
            handler.removeCallbacks(restartTask);
            if (recognizer != null) {
                try { recognizer.cancel(); } catch (Exception ignored) {}
            }
            listening = false;
            updateNotification("الی در حال پاسخ‌گویی است · میکروفون موقتاً مکث کرد");
            return START_STICKY;
        }
        if (ACTION_RESUME_AFTER_REPLY.equals(action)) {
            externalReplyPending = false;
            followUpMode = true;
            followUpDeadline = System.currentTimeMillis() + 30000L;
            scheduleRestart(450);
            updateNotification("پاسخ تمام شد · شنود دوباره فعال می‌شود");
            return START_STICKY;
        }
        directMode = intent != null && intent.getBooleanExtra("direct_mode", false);
        SharedPreferences sessionPrefs = getSharedPreferences("eli_wake_word", Context.MODE_PRIVATE);
        if (intent != null) {
            sessionMode = !directMode && intent.getBooleanExtra("session_mode", false);
            sessionPrefs.edit().putBoolean("session_mode", sessionMode).apply();
        } else {
            sessionMode = !directMode && sessionPrefs.getBoolean("session_mode", false);
        }
        if (recognizer == null) createRecognizer();
        updateNotification(sessionMode
            ? "مکالمه صوتی پیوسته فعال است · برای بستن بگو «ویس را ببند»"
            : "بیدارباش صوتی فعال است");
        startRecognition();
        return START_STICKY;
    }

    private void createRecognizer() {
        if (!SpeechRecognizer.isRecognitionAvailable(this)) {
            updateNotification("سرویس تشخیص گفتار روی این گوشی در دسترس نیست");
            stopSelf();
            return;
        }
        if (Build.VERSION.SDK_INT >= 31 && SpeechRecognizer.isOnDeviceRecognitionAvailable(this)) {
            recognizer = SpeechRecognizer.createOnDeviceSpeechRecognizer(this);
            localRecognition = true;
        } else {
            recognizer = SpeechRecognizer.createSpeechRecognizer(this);
            localRecognition = false;
        }
        recognizer.setRecognitionListener(new RecognitionListener() {
            @Override public void onReadyForSpeech(android.os.Bundle params) { listening = true; }
            @Override public void onBeginningOfSpeech() {}
            @Override public void onRmsChanged(float rmsdB) {}
            @Override public void onBufferReceived(byte[] buffer) {}
            @Override public void onEndOfSpeech() { listening = false; }
            @Override public void onError(int error) {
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
                listening = false;
                consecutiveRecognitionErrors = 0;
                ArrayList<String> matches = results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                if (matches != null && !matches.isEmpty()) handleTranscript(matches.get(0));
                else if (directMode) stopSelf();
                if (!directMode && !acknowledgementSpeaking && !externalReplyPending) scheduleRestart(650);
            }
            @Override public void onPartialResults(android.os.Bundle partialResults) {}
            @Override public void onEvent(int eventType, android.os.Bundle params) {}
        });
        updateNotification(sessionMode
            ? "مکالمه صوتی پیوسته فعال است · برای بستن بگو «ویس را ببند»"
            : (localRecognition
                ? "بیدارباش صوتی آماده است · بگو «الی»"
                : "بیدارباش صوتی فعال است · تشخیص فارسی ممکن است به سرویس گفتار گوشی وابسته باشد"));
    }

    private void resetRecognizer() {
        handler.removeCallbacks(restartTask);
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
        if (recognizer == null || listening || externalReplyPending) return;
        try {
            Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "fa-IR");
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, "fa-IR");
            intent.putExtra(RecognizerIntent.EXTRA_ONLY_RETURN_LANGUAGE_PREFERENCE, false);
            intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3);
            intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, false);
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

    private void handleTranscript(String raw) {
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
        long now = System.currentTimeMillis();

        // In a user-started voice session, every utterance is a turn; no wake word,
        // repeated button press, or spoken activation acknowledgement is required.
        if (sessionMode) {
            if (isVoiceStopCommand(text)) {
                getSharedPreferences("eli_wake_word", Context.MODE_PRIVATE).edit()
                    .putBoolean("session_mode", false).apply();
                updateNotification("نشست صوتی بسته شد");
                stopSelf();
                return;
            }
            if (text.equals("الی") || text.equals("ایلی") || text.equals("eli")) return;
            followUpMode = false;
            if (isUiVisible()) {
                externalReplyPending = true;
                sendWake(text, true);
                updateNotification("فرمان دریافت شد · الی در حال پاسخ‌گویی است");
            } else {
                answerInBackground(text);
            }
            return;
        }

        // Voice-chat style follow-up: after Eli finishes a reply, accept the next
        // sentence directly for 30 seconds. No repeated "Eli" prefix is needed.
        if (followUpMode && now <= followUpDeadline) {
            followUpMode = false;
            if (isUiVisible()) {
                externalReplyPending = true;
                sendWake(text, true);
                updateNotification("ادامه گفتگوی صوتی · فرمان دریافت شد");
            } else {
                answerInBackground(text);
            }
            return;
        }
        if (followUpMode && now > followUpDeadline) followUpMode = false;

        if (awaitingCommand && now <= commandDeadline) {
            awaitingCommand = false;
            if (isUiVisible()) {
                externalReplyPending = true;
                sendWake(text, true);
                updateNotification("فرمان دریافت شد · الی در حال پاسخ‌گویی است");
            } else {
                answerInBackground(text);
            }
            return;
        }
        awaitingCommand = false;
        int wakeAt = text.indexOf("الی");
        int wakeLength = 3;
        if (wakeAt < 0) {
            wakeAt = text.indexOf("ایلی");
            wakeLength = 4;
        }
        if (wakeAt < 0) {
            wakeAt = text.indexOf("eli");
            wakeLength = 3;
        }
        if (wakeAt < 0) return;

        String command = (text.substring(0, wakeAt) + " " + text.substring(wakeAt + wakeLength)).trim();
        command = command.replaceFirst("^[،,\\s]+", "").trim();
        if (command.isEmpty()) {
            awaitingCommand = true;
            commandDeadline = now + 9000L;
            if (isUiVisible()) sendWake("", false);
            updateNotification("الی بیدار شد · فرمانت را بگو");
            // No spoken activation chime: the session stays quiet until a real reply is needed.
        } else if (isUiVisible()) {
            externalReplyPending = true;
            sendWake(command, true);
            updateNotification("فرمان دریافت شد · الی در حال پاسخ‌گویی است");
        } else {
            answerInBackground(command);
        }
    }

    private boolean isVoiceStopCommand(String text) {
        return text.equals("ویس را ببند") || text.equals("ویس رو ببند")
            || text.equals("مکالمه صوتی را ببند") || text.equals("مکالمه صوتی رو ببند")
            || text.equals("شنود را خاموش کن") || text.equals("گوش دادن را خاموش کن")
            || text.equals("دیگر گوش نده") || text.equals("دیگه گوش نده");
    }

    private boolean isUiVisible() {
        return getSharedPreferences("eli_wake_word", Context.MODE_PRIVATE)
            .getBoolean("ui_visible", true);
    }

    // Background voice replies are conversational only. Device actions and sensitive
    // operations remain in the foreground app, where the normal approval flow applies.
    private void answerInBackground(String command) {
        acknowledgementSpeaking = true;
        updateNotification("الی در حال آماده‌کردن پاسخ صوتی است");
        new Thread(() -> {
            HttpURLConnection connection = null;
            String reply;
            SharedPreferences contextPrefs = getSharedPreferences("eli_wake_word", Context.MODE_PRIVATE);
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
                    "اجرای امن آن باید برنامه ELI باز شود و تأیید لازم انجام شود.\\n\\nپیام کاربر: " + command);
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
                reply = buildOfflineReply(command, contextPrefs);
            } finally {
                if (connection != null) connection.disconnect();
            }
            final String spokenReply = reply;
            handler.post(() -> speakBackgroundReply(spokenReply));
        }, "ELI-background-chat").start();
    }

    // A deterministic fallback keeps local memory useful when the cloud is unreachable.
    // It is not presented as an offline language model and never runs device actions.
    private String buildOfflineReply(String command, SharedPreferences prefs) {
        String q = normalize(command);
        if (q.contains("چی از من یادت") || q.contains("حافظه ات چیه")
            || q.contains("چه چیزهایی یادت") || q.contains("چی یادت") || q.contains("منو میشناسی")) {
            try {
                org.json.JSONArray memories = new org.json.JSONArray(prefs.getString("conversation_memories", "[]"));
                if (memories.length() == 0) return "اینترنت قطع است و هنوز یادداشت ذخیره‌شده‌ای برای بازیابی در دسترسم نیست.";
                StringBuilder out = new StringBuilder("این موارد را از حافظه محلی دارم: ");
                int count = Math.min(memories.length(), 8);
                for (int i = 0; i < count; i++) {
                    String item = String.valueOf(memories.opt(i));
                    if (item != null && !item.trim().isEmpty()) {
                        if (out.length() > 38) out.append("؛ ");
                        out.append(item.trim());
                    }
                }
                return out.toString();
            } catch (Exception ignored) {
                return "حافظه محلی در حال حاضر قابل خواندن نیست؛ اطلاعات قبلی را حذف نکرده‌ام.";
            }
        }
        if (q.contains("ساعت چنده") || q.equals("ساعت") || q.contains("ساعت الان")) {
            return "ساعت محلی گوشی " + new java.text.SimpleDateFormat("HH:mm", new Locale("fa", "IR")).format(new java.util.Date()) + " است.";
        }
        if (q.contains("امروز چندمه") || q.contains("تاریخ امروز")) {
            return "تاریخ ثبت‌شده روی گوشی " + new java.text.SimpleDateFormat("yyyy/MM/dd", new Locale("fa", "IR")).format(new java.util.Date()) + " است.";
        }
        if (q.contains("آفلاین") || q.contains("اینترنت قطع")) {
            return "حالت آفلاین فعال است. می‌توانم بعضی یادداشت‌های ذخیره‌شده و اطلاعات محلی را بازیابی کنم؛ پاسخ هوشمند ابری، جست‌وجوی زنده و اجرای فرمان‌های دستگاه در پس‌زمینه در این حالت آماده نیست.";
        }
        return "اینترنت در دسترس نیست. حافظه محلی و نشست صوتی حفظ شده‌اند، اما برای این درخواست هنوز پاسخ آفلاین قابل اتکایی ندارم. هیچ فرمانی روی گوشی اجرا نشده است.";
    }

    private void speakBackgroundReply(String reply) {
        if (textToSpeech == null || !persianTtsReady) {
            acknowledgementSpeaking = false;
            updateNotification("پاسخ آماده شد، اما صدای فارسی گوشی در دسترس نیست");
            scheduleRestart(500);
            return;
        }
        updateNotification("الی در حال پاسخ‌گویی صوتی است");
        int result = textToSpeech.speak(reply, TextToSpeech.QUEUE_FLUSH, null,
            "eli-background-" + System.currentTimeMillis());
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

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel channel = new NotificationChannel(CHANNEL_ID, "ELI voice wake-up", NotificationManager.IMPORTANCE_LOW);
            channel.setDescription("اعلان دائمی هنگام فعال‌بودن شنود فرمان بیدارباش الی");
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
        if (textToSpeech != null) {
            try { textToSpeech.stop(); textToSpeech.shutdown(); } catch (Exception ignored) {}
            textToSpeech = null;
        }
        listening = false;
        if (wakeLock != null && wakeLock.isHeld()) {
            try { wakeLock.release(); } catch (Exception ignored) {}
        }
        wakeLock = null;
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }
}
