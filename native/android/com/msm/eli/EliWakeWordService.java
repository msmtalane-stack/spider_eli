package com.msm.eli;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.media.MediaPlayer;
import android.util.Base64;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;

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
import java.util.List;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public class EliWakeWordService extends Service {
    public static final String ACTION_WAKE = "com.msm.eli.WAKE_WORD";
    public static final String ACTION_PAUSE_FOR_REPLY = "com.msm.eli.PAUSE_FOR_REPLY";
    public static final String ACTION_RESUME_AFTER_REPLY = "com.msm.eli.RESUME_AFTER_REPLY";
    public static final String ACTION_MONITOR_REPLY = "com.msm.eli.MONITOR_REPLY";
    public static final String ACTION_BARGE_IN = "com.msm.eli.BARGE_IN";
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
                            replyMonitoring = false;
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
        conversationMode = intent != null
            ? intent.getBooleanExtra("conversation_mode", false)
            : sessionPrefs.getBoolean("conversation_mode_active", false);
        followUpMode = false;
        if (recognizer == null) createRecognizer();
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
            @Override public void onPartialResults(android.os.Bundle partialResults) {
                if (!conversationMode || !replyMonitoring || bargeInSignaled) return;
                ArrayList<String> partial = partialResults.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                if (partial == null || partial.isEmpty()) return;
                String heard = normalize(partial.get(0));
                boolean shortInterruption = heard.matches("(نه|بس کن|صبر کن|ساکت شو|قطع کن)");
                if ((!shortInterruption && heard.length() < 8) || isLikelyTtsEcho(heard)) return;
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
            intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
            // A short thinking pause must not terminate the user's sentence.
            intent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 1900);
            intent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 1200);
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
                externalReplyPending = true;
                sendWake(text, true);
                updateNotification("گفتگوی پیوسته · نوبت جدید دریافت شد");
            } else {
                answerInBackground(text);
            }
            return;
        }
        long now = System.currentTimeMillis();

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
            if (persianTtsReady && textToSpeech != null) {
                acknowledgementSpeaking = true;
                int speechResult = textToSpeech.speak("جانم؟", TextToSpeech.QUEUE_FLUSH, null, "eli-wake-ack");
                if (speechResult == TextToSpeech.ERROR) {
                    acknowledgementSpeaking = false;
                    scheduleRestart(350);
                }
            }
        } else if (isUiVisible()) {
            externalReplyPending = true;
            sendWake(command, true);
            updateNotification("فرمان دریافت شد · الی در حال پاسخ‌گویی است");
        } else {
            answerInBackground(command);
        }
    }

    private boolean isUiVisible() {
        return getSharedPreferences("eli_wake_word", Context.MODE_PRIVATE)
            .getBoolean("ui_visible", true);
    }

    // Execute safe, explicitly requested device commands natively so they keep working
    // when the WebView is paused or the ELI screen is not visible.
    private boolean executeBackgroundDeviceCommand(String raw) {
        String command = normalize(raw);
        EliAccessibilityService access = EliAccessibilityService.getInstance();

        if (command.matches(".*(برگرد|بازگشت|برگرد عقب)$")) {
            boolean ok = access != null && access.goBack();
            updateNotification(ok ? "به صفحه قبل برگشتم" : "بازگشت انجام نشد · دسترس‌پذیری ELI را فعال کن");
            return true;
        }
        if (command.matches(".*(برو خانه|صفحه اصلی|هوم)$")) {
            boolean ok = access != null && access.goHome();
            updateNotification(ok ? "به صفحه اصلی برگشتم" : "رفتن به خانه انجام نشد · دسترس‌پذیری ELI را فعال کن");
            return true;
        }

        // A user-requested, bounded snapshot; editable and password contents are omitted.
        if (command.matches(".*(صفحه رو بخون|صفحه را بخوان|روی صفحه چی هست|محتوای صفحه رو بگو|وضعیت صفحه رو بگو)$")) {
            if (access == null) {
                updateNotification("برای خواندن صفحه، دسترس‌پذیری ELI را فعال کن");
            } else {
                JSONObject snapshot = access.getActiveWindowSummary();
                getSharedPreferences("eli_wake_word", MODE_PRIVATE).edit()
                    .putString("last_accessibility_snapshot", snapshot.toString())
                    .putLong("last_accessibility_snapshot_at", System.currentTimeMillis()).apply();
                updateNotification(summarizeSnapshot(snapshot));
            }
            return true;
        }

        Matcher namedField = Pattern.compile("^(?:در|توی)\\s*(?:کادر|فیلد)\\s+(.+?)\\s+(?:بنویس|وارد کن)\\s+(.+)$").matcher(command);
        if (namedField.matches()) {
            String field = namedField.group(1).trim();
            String value = namedField.group(2).trim();
            boolean ok = access != null && access.setText(field, value);
            updateNotification(ok ? "متن در فیلد انتخاب‌شده نوشته شد · ارسال انجام نشد"
                : "فیلد موردنظر پیدا نشد یا قابل ویرایش نیست");
            return true;
        }

        Matcher click = Pattern.compile("^(?:روی|روى)\\s*(.+?)\\s+(?:رو|را)?\\s*(?:بزن|لمس کن|انتخاب کن)$").matcher(command);
        if (click.matches()) {
            String target = click.group(1).trim();
            if (isSensitiveControlLabel(target)) {
                updateNotification("این دکمه حساس است · برای ادامه تأیید صریح داخل ELI لازم است");
                return true;
            }
            boolean ok = access != null && access.clickTarget(target);
            updateNotification(ok ? "کنترل «" + target + "» انتخاب شد"
                : "کنترل پیدا نشد یا قابل لمس نیست");
            return true;
        }

        if (command.matches(".*(پایین برو|اسکرول پایین|صفحه رو پایین ببر)$")
            || command.matches(".*(بالا برو|اسکرول بالا|صفحه رو بالا ببر)$")) {
            boolean down = !command.matches(".*(بالا برو|اسکرول بالا|صفحه رو بالا ببر)$");
            boolean ok = access != null && access.scroll(down, "");
            updateNotification(ok ? (down ? "صفحه پایین رفت" : "صفحه بالا رفت")
                : "ناحیه قابل پیمایش پیدا نشد");
            return true;
        }

        Matcher type = Pattern.compile("^(?:الی\\s*)?(?:(?:در کادر(?: پیام)?|در|توی)\\s*(?:تلگرام|واتساپ|اینستاگرام|پیام)?\\s*)?(?:بنویس|تایپ کن|وارد کن)\\s+(.+)$").matcher(command);
        if (type.matches()) {
            String value = type.group(1).trim();
            boolean ok = access != null && access.typeIntoFocusedField(value);
            if (ok) updateNotification("متن در کادر فعال نوشته شد · برای ارسال، خودت تأیید کن");
            else {
                getSharedPreferences("eli_wake_word", MODE_PRIVATE).edit().putString("pending_text_to_type", value).apply();
                updateNotification(access == null ? "برای تایپ در برنامه‌ها، دسترس‌پذیری ELI را فعال کن" : "کادر متن را لمس کن تا متن وارد شود");
            }
            return true;
        }

        Matcher open = Pattern.compile("^(?:الی\\s*)?(?:برنامه\\s+)?(.+?)(?:\\s+(?:را|رو))?\\s+(?:باز کن|اجرا کن)$").matcher(command);
        if (open.matches()) {
            String app = open.group(1).trim();
            String pkg = packageForSpokenApp(app);
            if (pkg == null) {
                updateNotification("برنامه پیدا نشد یا نام آن مبهم است");
                return true;
            }
            try {
                Intent launch = getPackageManager().getLaunchIntentForPackage(pkg);
                if (launch == null) {
                    updateNotification("این برنامه نصب نیست یا اجازه اجرا ندارد");
                    return true;
                }
                launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED);
                startActivity(launch);
                updateNotification("برنامه باز شد · فرمان بعدی را بگو");
            } catch (Exception error) {
                updateNotification("بازکردن برنامه ناموفق بود");
            }
            return true;
        }
        return false;
    }

    private boolean isSensitiveControlLabel(String target) {
        String value = normalize(target);
        return value.matches(".*(ارسال|فرستادن|تماس|زنگ|خرید|پرداخت|حذف|پاک کردن|تأیید|تایید|ثبت نهایی|انتشار|اشتراک گذاری|خروج از حساب).*");
    }

    private String summarizeSnapshot(JSONObject snapshot) {
        if (snapshot == null || !snapshot.optBoolean("available", false)) return "صفحه فعال قابل‌خواندن نیست";
        org.json.JSONArray nodes = snapshot.optJSONArray("nodes");
        if (nodes == null || nodes.length() == 0) return "صفحه باز است اما متن قابل‌دسترسی ندارد";
        StringBuilder summary = new StringBuilder("محتوای قابل‌دسترسی صفحه: ");
        int added = 0;
        for (int i = 0; i < nodes.length() && added < 4; i++) {
            JSONObject node = nodes.optJSONObject(i);
            if (node == null) continue;
            String label = node.optString("text", "");
            if (label.isEmpty()) label = node.optString("description", "");
            if (label.isEmpty() || label.length() > 90) continue;
            if (added > 0) summary.append("، ");
            summary.append(label);
            added++;
        }
        return added == 0 ? "صفحه باز است؛ متن قابل‌خواندن پیدا نشد" : summary.toString();
    }

    /** Resolve the user's spoken app name against installed launcher labels, not a fixed app list. */
    private String packageForSpokenApp(String app) {
        String name = normalize(app).replaceAll("[،,.!?؟]", "").trim();
        if (name.equals("کروم")) name = "chrome";
        if (name.equals("مرورگر")) name = "browser";
        if (name.equals("واتس اپ")) name = "واتساپ";
        if (name.equals("ایکس")) name = "x";
        String known = null;
        if (name.equals("تلگرام")) known = "org.telegram.messenger";
        else if (name.equals("واتساپ")) known = "com.whatsapp";
        else if (name.equals("اینستاگرام")) known = "com.instagram.android";
        else if (name.equals("کروم") || name.equals("chrome")) known = "com.android.chrome";
        else if (name.equals("یوتیوب")) known = "com.google.android.youtube";
        else if (name.equals("اسپاتیفای")) known = "com.spotify.music";
        else if (name.equals("جیمیل")) known = "com.google.android.gm";
        if (known != null && getPackageManager().getLaunchIntentForPackage(known) != null) return known;

        PackageManager pm = getPackageManager();
        List<ApplicationInfo> installed;
        try {
            installed = pm.getInstalledApplications(PackageManager.GET_META_DATA);
        } catch (Exception error) {
            return null;
        }
        String exactPackage = null;
        String exactLabel = null;
        ArrayList<String> partialMatches = new ArrayList<>();
        for (ApplicationInfo info : installed) {
            if (info == null || info.packageName == null || pm.getLaunchIntentForPackage(info.packageName) == null) continue;
            String label;
            try { label = normalize(pm.getApplicationLabel(info).toString()); }
            catch (Exception ignored) { label = ""; }
            String packageName = normalize(info.packageName);
            if (name.equals(label) || name.equals(packageName)) {
                if (exactPackage != null && !exactPackage.equals(info.packageName)) return null;
                exactPackage = info.packageName;
                exactLabel = label;
            } else if (label.contains(name) || name.contains(label) || packageName.contains(name)) {
                if (!label.isEmpty() && !partialMatches.contains(info.packageName)) partialMatches.add(info.packageName);
            }
        }
        if (exactPackage != null) return exactPackage;
        return partialMatches.size() == 1 ? partialMatches.get(0) : null;
    }

    private boolean explicitlyRequestsSpokenReply(String command) {
        String value = normalize(command);
        return value.matches(".*(با صدا جواب بده|جواب صوتی بده|بلند جواب بده|حرف بزن|صحبت کن|جوابم رو بده|پاسخ بده|توضیح بده).*");
    }

    /** Persist background commands in a bounded FIFO until the foreground app reviews them. */
    private void enqueueBackgroundCommand(String command) {
        SharedPreferences prefs = getSharedPreferences("eli_wake_word", Context.MODE_PRIVATE);
        org.json.JSONArray queue;
        try { queue = new org.json.JSONArray(prefs.getString("pending_command_queue", "[]")); }
        catch (Exception ignored) { queue = new org.json.JSONArray(); }
        try {
            // Keep the newest 20 commands; never silently overwrite the entire queue.
            while (queue.length() >= 20) {
                org.json.JSONArray trimmed = new org.json.JSONArray();
                for (int i = 1; i < queue.length(); i++) trimmed.put(queue.getJSONObject(i));
                queue = trimmed;
            }
            org.json.JSONObject item = new org.json.JSONObject();
            item.put("id", System.currentTimeMillis() + "-" + java.util.UUID.randomUUID().toString());
            item.put("text", command == null ? "" : command.trim().substring(0, Math.min(2000, command.trim().length())));
            item.put("receivedAt", System.currentTimeMillis());
            queue.put(item);
            prefs.edit().putString("pending_command_queue", queue.toString()).apply();
            updateNotification("فرمان در صف امن ذخیره شد · با بازکردن ELI بررسی می‌شود");
        } catch (Exception ignored) {
            updateNotification("ذخیره فرمان ناموفق بود · برنامه ELI را باز کن");
        }
    }

    // Background voice replies are conversational only. Device actions and sensitive
    // operations remain in the foreground app, where the normal approval flow applies.
    private void answerInBackground(String command) {
        if (executeBackgroundDeviceCommand(command)) {
            acknowledgementSpeaking = false;
            scheduleRestart(500);
            return;
        }
        // Default is silent execution. Only conversational requests explicitly asking
        // for an answer may use the cloud chat/speech path while ELI is backgrounded.
        if (!explicitlyRequestsSpokenReply(command)) {
            enqueueBackgroundCommand(command);
            getSharedPreferences("eli_wake_word", MODE_PRIVATE).edit()
                .putLong("last_silent_command_at", System.currentTimeMillis()).apply();
            acknowledgementSpeaking = false;
            scheduleRestart(500);
            return;
        }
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
                    "اجرای امن آن باید برنامه ELI باز شود و تأیید لازم انجام شود.\\n\\nپیام کاربر: " + command);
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
        cleanupBackgroundAudio(new ArrayList<>(backgroundAudioFiles));
        acknowledgementSpeaking = false;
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
        followUpDeadline = System.currentTimeMillis() + 30000L;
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
        int result = textToSpeech.speak(reply, TextToSpeech.QUEUE_FLUSH, null,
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
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }
}
