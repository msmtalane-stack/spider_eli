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
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;

import java.util.ArrayList;
import java.util.Locale;

public class EliWakeWordService extends Service {
    public static final String ACTION_WAKE = "com.msm.eli.WAKE_WORD";
    private static final String CHANNEL_ID = "eli_wake_listener";
    private static final int NOTIFICATION_ID = 7104;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private SpeechRecognizer recognizer;
    private boolean listening = false;
    private boolean awaitingCommand = false;
    private long commandDeadline = 0L;
    private boolean localRecognition = false;
    private boolean directMode = false;
    private boolean conversationMode = false;
    private boolean acknowledgementSpeaking = false;
    private TextToSpeech textToSpeech;
    private boolean persianTtsReady = false;

    private final Runnable restartTask = new Runnable() {
        @Override public void run() { startRecognition(); }
    };

    @Override
    public void onCreate() {
        super.onCreate();
        createNotificationChannel();
        startForeground(NOTIFICATION_ID, buildNotification("در انتظار شنیدن «الی»"));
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
                            scheduleRestart(350);
                        });
                    }
                    @Override public void onError(String utteranceId) {
                        handler.post(() -> {
                            acknowledgementSpeaking = false;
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
        if (intent != null) {
            if (intent.hasExtra("conversation_mode")) {
                conversationMode = intent.getBooleanExtra("conversation_mode", false);
                getSharedPreferences("eli_wake_word", MODE_PRIVATE).edit().putBoolean("conversation_mode", conversationMode).apply();
            }
            directMode = intent.getBooleanExtra("direct_mode", false) && !conversationMode;
        }
        if (recognizer == null) createRecognizer();
        if (intent != null && intent.getBooleanExtra("resume_listening", false)) {
            handler.removeCallbacks(restartTask);
            startRecognition();
        } else {
            startRecognition();
        }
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
                    scheduleRestart(error == SpeechRecognizer.ERROR_RECOGNIZER_BUSY ? 1400 : 500);
                }
            }
            @Override public void onResults(android.os.Bundle results) {
                listening = false;
                ArrayList<String> matches = results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                if (matches != null && !matches.isEmpty()) handleTranscript(matches.get(0));
                else if (directMode) stopSelf();
                if (!directMode && !conversationMode && !acknowledgementSpeaking) scheduleRestart(350);
            }
            @Override public void onPartialResults(android.os.Bundle partialResults) {}
            @Override public void onEvent(int eventType, android.os.Bundle params) {}
        });
        updateNotification(localRecognition
            ? "شنود محلی فعال است · بگو «الی»"
            : "شنود فعال است · تشخیص گفتار ممکن است به سرویس آنلاین گوشی وابسته باشد");
    }

    private void startRecognition() {
        if (recognizer == null || listening) return;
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
        if (conversationMode) {
            sendWake(text, true);
            updateNotification("جلسه مکالمه فعال است · الی پاسخ می‌دهد");
            return;
        }
        long now = System.currentTimeMillis();

        if (awaitingCommand && now <= commandDeadline) {
            awaitingCommand = false;
            sendWake(text, true);
            updateNotification("فرمان دریافت شد · دوباره بگو «الی»");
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
            sendWake("", false);
            updateNotification("الی بیدار شد · فرمانت را بگو");
            if (persianTtsReady && textToSpeech != null) {
                acknowledgementSpeaking = true;
                int speechResult = textToSpeech.speak("جانم؟", TextToSpeech.QUEUE_FLUSH, null, "eli-wake-ack");
                if (speechResult == TextToSpeech.ERROR) {
                    acknowledgementSpeaking = false;
                    scheduleRestart(350);
                }
            }
        } else {
            sendWake(command, true);
            updateNotification("فرمان دریافت شد · دوباره بگو «الی»");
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
        if (conversationMode) return;
        try {
            Intent launch = new Intent(this, MainActivity.class);
            launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            startActivity(launch);
        } catch (Exception ignored) {}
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
        getSharedPreferences("eli_wake_word", MODE_PRIVATE).edit().putBoolean("conversation_mode", false).apply();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }
}
