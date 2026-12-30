package com.msm.eli;

import android.Manifest;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.util.Base64;
import android.app.NotificationManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.PendingIntent;
import java.io.InputStream;
import java.io.ByteArrayOutputStream;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.speech.SpeechRecognizer;
import android.content.SharedPreferences;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.getcapacitor.PermissionState;

import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

@CapacitorPlugin(
    name = "EliWakeWord",
    permissions = {
        @Permission(alias = "microphone", strings = { Manifest.permission.RECORD_AUDIO }),
        @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS })
    }
)
public class EliWakeWordPlugin extends Plugin {
    private BroadcastReceiver wakeReceiver;

    @Override
    public void load() {
        super.load();
        wakeReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                if (intent == null) return;
                String action = intent.getAction();
                JSObject data = new JSObject();
                data.put("text", intent.getStringExtra("text") == null ? "" : intent.getStringExtra("text"));
                if (EliWakeWordService.ACTION_BARGE_IN.equals(action)) {
                    notifyListeners("bargeIn", data);
                    return;
                }
                if (!EliWakeWordService.ACTION_WAKE.equals(action)) return;
                data.put("hasCommand", intent.getBooleanExtra("hasCommand", false));
                data.put("id", intent.getLongExtra("id", 0L));
                notifyListeners("wake", data);
            }
        };
        IntentFilter filter = new IntentFilter(EliWakeWordService.ACTION_WAKE);
        filter.addAction(EliWakeWordService.ACTION_BARGE_IN);
        if (Build.VERSION.SDK_INT >= 33) {
            getContext().registerReceiver(wakeReceiver, filter, Context.RECEIVER_NOT_EXPORTED);
        } else {
            getContext().registerReceiver(wakeReceiver, filter);
        }
    }

    private volatile boolean persianModelInstallRunning = false;

    @PluginMethod
    public void installPersianModel(PluginCall call) {
        if (EliVoskModelManager.isInstalled(getContext())) {
            JSObject ready = new JSObject();
            ready.put("installed", true);
            ready.put("message", "مدل آفلاین فارسی از قبل نصب است.");
            call.resolve(ready);
            return;
        }
        synchronized (this) {
            if (persianModelInstallRunning) {
                call.reject("دریافت مدل فارسی در حال انجام است؛ کمی صبر کن.");
                return;
            }
            persianModelInstallRunning = true;
        }
        final Context appContext = getContext().getApplicationContext();
        final Handler mainHandler = new Handler(Looper.getMainLooper());
        new Thread(() -> {
            try {
                EliVoskModelManager.install(appContext, percent -> {
                    JSObject progress = new JSObject();
                    progress.put("percent", percent);
                    mainHandler.post(() -> notifyListeners("persianModelProgress", progress));
                });
                JSObject result = new JSObject();
                result.put("installed", EliVoskModelManager.isInstalled(appContext));
                result.put("message", "موتور تشخیص پیوسته فارسی نصب شد؛ برای فعال‌شدن آن، شنود الی را یک بار خاموش و روشن کن.");
                mainHandler.post(() -> call.resolve(result));
            } catch (Exception error) {
                String message = error.getMessage() == null ? "نصب مدل فارسی ناموفق بود." : error.getMessage();
                mainHandler.post(() -> call.reject(message, error));
            } finally {
                persianModelInstallRunning = false;
            }
        }, "ELI-Persian-Model-Install").start();
    }

    @PluginMethod
    public void setAppLaunchEnabled(PluginCall call) {
        boolean enabled = call.getBoolean("enabled", true);
        getContext().getSharedPreferences("eli_wake_word", Context.MODE_PRIVATE)
            .edit().putBoolean("app_launch_enabled", enabled).apply();
        JSObject result = new JSObject();
        result.put("enabled", enabled);
        call.resolve(result);
    }

    @PluginMethod
    public void start(PluginCall call) {
        if (getPermissionState("microphone") != PermissionState.GRANTED) {
            requestPermissionForAlias("microphone", call, "microphonePermissionCallback");
            return;
        }
        continueAfterMicrophone(call);
    }

    @PluginMethod
    public void listenOnce(PluginCall call) {
        if (getPermissionState("microphone") != PermissionState.GRANTED) {
            requestPermissionForAlias("microphone", call, "oneShotMicrophonePermissionCallback");
            return;
        }
        continueAfterMicrophoneOneShot(call);
    }

    @PluginMethod
    public void listenConversation(PluginCall call) {
        if (getPermissionState("microphone") != PermissionState.GRANTED) {
            requestPermissionForAlias("microphone", call, "conversationMicrophonePermissionCallback");
            return;
        }
        continueAfterMicrophoneConversation(call);
    }

    @PermissionCallback
    private void conversationMicrophonePermissionCallback(PluginCall call) {
        if (getPermissionState("microphone") != PermissionState.GRANTED) {
            call.reject("برای گفتگوی پیوسته، مجوز میکروفون لازم است.");
            return;
        }
        continueAfterMicrophoneConversation(call);
    }

    private void continueAfterMicrophoneConversation(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED) {
            requestPermissionForAlias("notifications", call, "conversationNotificationPermissionCallback");
            return;
        }
        startService(call, false, true);
    }

    @PermissionCallback
    private void conversationNotificationPermissionCallback(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED) {
            call.reject("برای نمایش شفاف فعالیت میکروفون، مجوز اعلان لازم است.");
            return;
        }
        startService(call, false, true);
    }

    @PermissionCallback
    private void oneShotMicrophonePermissionCallback(PluginCall call) {
        if (getPermissionState("microphone") != PermissionState.GRANTED) {
            call.reject("برای دریافت صدای فرمان، مجوز میکروفون لازم است.");
            return;
        }
        continueAfterMicrophoneOneShot(call);
    }

    private void continueAfterMicrophoneOneShot(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED) {
            requestPermissionForAlias("notifications", call, "oneShotNotificationPermissionCallback");
            return;
        }
        startService(call, true);
    }

    @PermissionCallback
    private void oneShotNotificationPermissionCallback(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED) {
            call.reject("برای نمایش شفاف فعالیت میکروفون، مجوز اعلان لازم است.");
            return;
        }
        startService(call, true);
    }

    @PermissionCallback
    private void microphonePermissionCallback(PluginCall call) {
        if (getPermissionState("microphone") != PermissionState.GRANTED) {
            call.reject("برای بیدارباش الی باید مجوز میکروفون را فعال کنی.");
            return;
        }
        continueAfterMicrophone(call);
    }

    private void continueAfterMicrophone(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED) {
            requestPermissionForAlias("notifications", call, "notificationPermissionCallback");
            return;
        }
        startService(call);
    }

    @PermissionCallback
    private void notificationPermissionCallback(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED) {
            call.reject("برای شفافیت شنود، اجازه اعلان دائمی ELI لازم است.");
            return;
        }
        startService(call);
    }

    private void startService(PluginCall call) { startService(call, false, false); }

    private void startService(PluginCall call, boolean oneShot) { startService(call, oneShot, false); }

    private void startService(PluginCall call, boolean oneShot, boolean conversationMode) {
        try {
            if (!EliVoskModelManager.isInstalled(getContext())
                    && !SpeechRecognizer.isRecognitionAvailable(getContext())) {
                throw new IllegalStateException("موتور گفتار گوشی در دسترس نیست و مدل آفلاین فارسی هم نصب نشده است.");
            }
            Intent intent = new Intent(getContext(), EliWakeWordService.class);
            intent.putExtra("direct_mode", oneShot);
            intent.putExtra("conversation_mode", conversationMode);
            getContext().getSharedPreferences("eli_wake_word", Context.MODE_PRIVATE)
                .edit().putBoolean("conversation_mode_active", conversationMode).apply();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                getContext().startForegroundService(intent);
            } else {
                getContext().startService(intent);
            }
            JSObject result = new JSObject();
            result.put("active", true);
            result.put("message", "سرویس بیدارباش الی شروع شد.");
            call.resolve(result);
        } catch (Exception error) {
            call.reject("شروع سرویس بیدارباش ممکن نشد: " + error.getMessage(), error);
        }
    }

    /**
     * stopService() is asynchronous: returning from it does not mean SpeechRecognizer
     * or Vosk has released AudioRecord. Wait for the service's onDestroy signal before
     * allowing WebView/AudioRecord to claim the microphone.
     */
    private boolean stopWakeServiceAndWait(Context context, long timeoutMs) throws InterruptedException {
        if (!isWakeServiceRunning()) {
            context.stopService(new Intent(context, EliWakeWordService.class));
            return true;
        }
        CountDownLatch stopped = new CountDownLatch(1);
        BroadcastReceiver receiver = new BroadcastReceiver() {
            @Override public void onReceive(Context ignored, Intent intent) {
                if (intent != null && EliWakeWordService.ACTION_STOPPED.equals(intent.getAction())) {
                    stopped.countDown();
                }
            }
        };
        IntentFilter filter = new IntentFilter(EliWakeWordService.ACTION_STOPPED);
        boolean registered = false;
        try {
            if (Build.VERSION.SDK_INT >= 33) context.registerReceiver(receiver, filter, Context.RECEIVER_NOT_EXPORTED);
            else context.registerReceiver(receiver, filter);
            registered = true;
            boolean requested = context.stopService(new Intent(context, EliWakeWordService.class));
            if (!requested) return true;
            return stopped.await(timeoutMs, TimeUnit.MILLISECONDS);
        } finally {
            if (registered) {
                try { context.unregisterReceiver(receiver); } catch (Exception ignored) {}
            }
        }
    }

    @PluginMethod
    public void stop(PluginCall call) {
        Context appContext = getContext().getApplicationContext();
        appContext.getSharedPreferences("eli_wake_word", Context.MODE_PRIVATE)
            .edit().putBoolean("conversation_mode_active", false).apply();
        new Thread(() -> {
            try {
                boolean released = stopWakeServiceAndWait(appContext, 3500L);
                if (!released) {
                    call.reject("سرویس شنود هنوز میکروفون را آزاد نکرده است؛ دوباره تلاش کن.");
                    return;
                }
                JSObject result = new JSObject();
                result.put("active", false);
                result.put("microphoneReleased", true);
                new Handler(Looper.getMainLooper()).post(() -> call.resolve(result));
            } catch (InterruptedException error) {
                Thread.currentThread().interrupt();
                new Handler(Looper.getMainLooper()).post(() -> call.reject("انتظار برای آزادشدن میکروفون قطع شد.", error));
            }
        }, "ELI-Stop-Wake-Service").start();
    }

    @PluginMethod
    public void captureOwnerVoiceAudio(PluginCall call) {
        if (getPermissionState("microphone") != PermissionState.GRANTED) {
            requestPermissionForAlias("microphone", call, "ownerVoiceCapturePermissionCallback");
            return;
        }
        beginOwnerVoiceCapture(call);
    }

    @PermissionCallback
    private void ownerVoiceCapturePermissionCallback(PluginCall call) {
        if (getPermissionState("microphone") != PermissionState.GRANTED) {
            call.reject("برای ثبت صدای مالک، مجوز میکروفون لازم است.");
            return;
        }
        beginOwnerVoiceCapture(call);
    }

    private void beginOwnerVoiceCapture(PluginCall call) {
        final Context appContext = getContext().getApplicationContext();
        final SharedPreferences prefs = appContext.getSharedPreferences("eli_wake_word", Context.MODE_PRIVATE);
        final boolean wasActive = isWakeServiceRunning();
        final boolean wasConversation = prefs.getBoolean("conversation_mode_active", false);
        final int durationMs = Math.max(2500, Math.min(7000, call.getInt("durationMs", 4200)));
        new Thread(() -> {
            AudioRecord recorder = null;
            BroadcastReceiver stoppedReceiver = null;
            boolean receiverRegistered = false;
            try {
                if (wasActive) {
                    CountDownLatch stopped = new CountDownLatch(1);
                    stoppedReceiver = new BroadcastReceiver() {
                        @Override public void onReceive(Context context, Intent intent) { stopped.countDown(); }
                    };
                    IntentFilter filter = new IntentFilter(EliWakeWordService.ACTION_STOPPED);
                    if (Build.VERSION.SDK_INT >= 33) appContext.registerReceiver(stoppedReceiver, filter, Context.RECEIVER_NOT_EXPORTED);
                    else appContext.registerReceiver(stoppedReceiver, filter);
                    receiverRegistered = true;
                    appContext.stopService(new Intent(appContext, EliWakeWordService.class));
                    if (!stopped.await(4, TimeUnit.SECONDS))
                        throw new IllegalStateException("سرویس شنود پس‌زمینه به‌موقع میکروفون را آزاد نکرد.");
                }
                final int sampleRate = 16000;
                final int minBuffer = AudioRecord.getMinBufferSize(sampleRate,
                    AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT);
                if (minBuffer <= 0) throw new IllegalStateException("میکروفون اندروید آماده ضبط نیست.");
                recorder = new AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION,
                    sampleRate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT,
                    Math.max(minBuffer, 8192));
                if (recorder.getState() != AudioRecord.STATE_INITIALIZED)
                    throw new IllegalStateException("راه‌اندازی ضبط‌کننده بومی اندروید ناموفق بود.");
                recorder.startRecording();
                ByteArrayOutputStream pcm = new ByteArrayOutputStream(sampleRate * durationMs / 500);
                byte[] buffer = new byte[4096];
                long deadline = System.currentTimeMillis() + durationMs;
                while (System.currentTimeMillis() < deadline) {
                    int read = recorder.read(buffer, 0, buffer.length);
                    if (read > 0) pcm.write(buffer, 0, read);
                    else if (read < 0) throw new IllegalStateException("خواندن صدای میکروفون ناموفق بود: " + read);
                }
                byte[] audio = pcm.toByteArray();
                if (audio.length < sampleRate * 2) throw new IllegalStateException("صدای کافی از میکروفون دریافت نشد.");
                JSObject result = new JSObject();
                result.put("pcmBase64", Base64.encodeToString(audio, Base64.NO_WRAP));
                result.put("sampleRate", sampleRate);
                result.put("durationMs", durationMs);
                call.resolve(result);
            } catch (Exception error) {
                call.reject("ضبط بومی صدای مالک ناموفق بود: " +
                    (error.getMessage() == null ? "خطای میکروفون" : error.getMessage()), error);
            } finally {
                if (recorder != null) {
                    try { if (recorder.getRecordingState() == AudioRecord.RECORDSTATE_RECORDING) recorder.stop(); } catch (Exception ignored) {}
                    try { recorder.release(); } catch (Exception ignored) {}
                }
                if (receiverRegistered && stoppedReceiver != null) {
                    try { appContext.unregisterReceiver(stoppedReceiver); } catch (Exception ignored) {}
                }
                if (wasActive) {
                    try {
                        Intent resume = new Intent(appContext, EliWakeWordService.class);
                        resume.putExtra("direct_mode", false);
                        resume.putExtra("conversation_mode", wasConversation);
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) appContext.startForegroundService(resume);
                        else appContext.startService(resume);
                    } catch (Exception restartError) {
                        android.util.Log.e("ELI", "Could not resume wake service after owner voice capture", restartError);
                    }
                }
            }
        }, "ELI-Owner-Voice-Capture").start();
    }

    private boolean isWakeServiceRunning() {
        try {
            android.app.ActivityManager manager = (android.app.ActivityManager) getContext().getSystemService(Context.ACTIVITY_SERVICE);
            if (manager == null) return false;
            for (android.app.ActivityManager.RunningServiceInfo info : manager.getRunningServices(Integer.MAX_VALUE)) {
                if (EliWakeWordService.class.getName().equals(info.service.getClassName())) return true;
            }
        } catch (Exception ignored) {}
        return false;
    }

    @PluginMethod
    public void consumePendingWake(PluginCall call) {
        SharedPreferences prefs = getContext().getSharedPreferences("eli_wake_word", Context.MODE_PRIVATE);
        String text = prefs.getString("pending_text", "");
        boolean hasCommand = prefs.getBoolean("pending_has_command", false);
        long id = prefs.getLong("pending_id", 0L);
        prefs.edit().remove("pending_text").remove("pending_has_command").remove("pending_id").apply();
        JSObject result = new JSObject();
        result.put("text", text);
        result.put("hasCommand", hasCommand);
        result.put("id", id);
        call.resolve(result);
    }

    @PluginMethod
    public void setConversationContext(PluginCall call) {
        try {
            org.json.JSONArray sourceHistory = call.getData().optJSONArray("history");
            org.json.JSONArray sourceMemories = call.getData().optJSONArray("memories");
            org.json.JSONArray safeHistory = new org.json.JSONArray();
            org.json.JSONArray safeMemories = new org.json.JSONArray();

            if (sourceHistory != null) {
                int start = Math.max(0, sourceHistory.length() - 12);
                for (int i = start; i < sourceHistory.length(); i++) {
                    org.json.JSONObject item = sourceHistory.optJSONObject(i);
                    if (item == null) continue;
                    String role = item.optString("role", "");
                    String content = item.optString("content", "").trim();
                    if (!(role.equals("user") || role.equals("assistant")) || content.isEmpty()) continue;
                    org.json.JSONObject safeItem = new org.json.JSONObject();
                    safeItem.put("role", role);
                    safeItem.put("content", content.substring(0, Math.min(content.length(), 1200)));
                    safeHistory.put(safeItem);
                }
            }
            if (sourceMemories != null) {
                int start = Math.max(0, sourceMemories.length() - 12);
                for (int i = start; i < sourceMemories.length(); i++) {
                    String memory = sourceMemories.optString(i, "").trim();
                    if (!memory.isEmpty()) safeMemories.put(memory.substring(0, Math.min(memory.length(), 500)));
                }
            }
            SharedPreferences prefs = getContext().getSharedPreferences("eli_wake_word", Context.MODE_PRIVATE);
            prefs.edit()
                .putString("conversation_history", safeHistory.toString())
                .putString("conversation_memories", safeMemories.toString())
                .apply();
            JSObject result = new JSObject();
            result.put("saved", true);
            result.put("historyCount", safeHistory.length());
            result.put("memoryCount", safeMemories.length());
            call.resolve(result);
        } catch (Exception error) {
            call.reject("ذخیره زمینه مکالمه صوتی ناموفق بود: " + error.getMessage(), error);
        }
    }

    @PluginMethod
    public void monitorReply(PluginCall call) {
        try {
            Intent intent = new Intent(getContext(), EliWakeWordService.class);
            intent.setAction(EliWakeWordService.ACTION_MONITOR_REPLY);
            intent.putExtra("spoken_text", call.getString("text", ""));
            getContext().startService(intent);
            JSObject result = new JSObject();
            result.put("monitoring", true);
            call.resolve(result);
        } catch (Exception error) {
            call.reject("فعال‌سازی شنود برای قطع‌کردن پاسخ ممکن نشد: " + error.getMessage(), error);
        }
    }

    @PluginMethod
    public void pauseForReply(PluginCall call) {
        try {
            Intent intent = new Intent(getContext(), EliWakeWordService.class);
            intent.setAction(EliWakeWordService.ACTION_PAUSE_FOR_REPLY);
            getContext().startService(intent);
            JSObject result = new JSObject();
            result.put("paused", true);
            call.resolve(result);
        } catch (Exception error) {
            call.reject("مکث میکروفون هنگام پاسخ ممکن نشد: " + error.getMessage(), error);
        }
    }

    @PluginMethod
    public void resumeAfterReply(PluginCall call) {
        try {
            Intent intent = new Intent(getContext(), EliWakeWordService.class);
            intent.setAction(EliWakeWordService.ACTION_RESUME_AFTER_REPLY);
            getContext().startService(intent);
            JSObject result = new JSObject();
            result.put("resumed", true);
            call.resolve(result);
        } catch (Exception error) {
            call.reject("فعال‌سازی دوباره شنود ممکن نشد: " + error.getMessage(), error);
        }
    }

    @PluginMethod
    public void setVoiceQuotaState(PluginCall call) {
        boolean available = call.getBoolean("available", false);
        scheduleQuotaProbe(getContext(), !available);
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED) {
            requestPermissionForAlias("notifications", call, "voiceQuotaNotificationPermissionCallback");
            return;
        }
        postVoiceQuotaState(call);
    }

    @PermissionCallback
    private void voiceQuotaNotificationPermissionCallback(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED) {
            JSObject result = new JSObject();
            result.put("posted", false);
            result.put("reason", "notification_permission_denied");
            call.resolve(result);
            return;
        }
        postVoiceQuotaState(call);
    }

    private static final String QUOTA_PROBE_WORK = "eli_voice_quota_probe";

    private static void scheduleQuotaProbe(Context context, boolean enabled) {
        if (!enabled) {
            WorkManager.getInstance(context).cancelUniqueWork(QUOTA_PROBE_WORK);
            return;
        }
        Constraints constraints = new Constraints.Builder()
            .setRequiredNetworkType(NetworkType.CONNECTED)
            .build();
        PeriodicWorkRequest request = new PeriodicWorkRequest.Builder(
            QuotaProbeWorker.class, 15, java.util.concurrent.TimeUnit.MINUTES)
            .setConstraints(constraints)
            .build();
        WorkManager.getInstance(context).enqueueUniquePeriodicWork(
            QUOTA_PROBE_WORK, ExistingPeriodicWorkPolicy.KEEP, request);
    }

    /**
     * Runs only while ELI has recorded a blocked speech quota. A tiny Persian
     * TTS probe is sent no more often than WorkManager's 15-minute periodic
     * minimum. A successful response proves speech is available again.
     */
    public static class QuotaProbeWorker extends Worker {
        public QuotaProbeWorker(Context context, WorkerParameters params) {
            super(context, params);
        }

        @Override
        public Result doWork() {
            HttpURLConnection connection = null;
            try {
                URL url = new URL("https://eli-core.msmtalane.workers.dev/api/speech");
                connection = (HttpURLConnection) url.openConnection();
                connection.setRequestMethod("POST");
                connection.setConnectTimeout(12000);
                connection.setReadTimeout(35000);
                connection.setDoOutput(true);
                connection.setRequestProperty("Content-Type", "application/json; charset=utf-8");
                org.json.JSONObject probe = new org.json.JSONObject();
                probe.put("text", "آزمایش");
                probe.put("voice", "Kore");
                byte[] body = probe.toString().getBytes(StandardCharsets.UTF_8);
                connection.setFixedLengthStreamingMode(body.length);
                try (OutputStream output = connection.getOutputStream()) {
                    output.write(body);
                }
                int status = connection.getResponseCode();
                if (status == HttpURLConnection.HTTP_OK) {
                    String responseText;
                    try (InputStream input = connection.getInputStream();
                         ByteArrayOutputStream responseBuffer = new ByteArrayOutputStream()) {
                        byte[] chunk = new byte[4096];
                        int count;
                        while ((count = input.read(chunk)) != -1) responseBuffer.write(chunk, 0, count);
                        responseText = responseBuffer.toString("UTF-8");
                    }
                    org.json.JSONObject responseJson = new org.json.JSONObject(responseText);
                    if (!responseJson.has("audio") || responseJson.optString("audio").isEmpty()) return Result.success();
                    getApplicationContext().getSharedPreferences("eli_wake_word", Context.MODE_PRIVATE)
                        .edit().putBoolean("quota_recovered_signal", true).apply();
                    postQuotaRestoredNotification(getApplicationContext());
                    WorkManager.getInstance(getApplicationContext()).cancelUniqueWork(QUOTA_PROBE_WORK);
                }
                // A denied quota probe is not retried immediately; the periodic
                // schedule will check again after the next 15-minute window.
                return Result.success();
            } catch (Exception error) {
                // Avoid WorkManager's short retry backoff on network failures.
                // The next periodic window will retry, preventing rapid endpoint calls
                // while connectivity is unstable.
                return Result.success();
            } finally {
                if (connection != null) connection.disconnect();
            }
        }

        private static void postQuotaRestoredNotification(Context context) {
            try {
                if (Build.VERSION.SDK_INT >= 33 &&
                    context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED) return;
                final String channelId = "eli_voice_quota";
                NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
                if (manager == null) return;
                if (Build.VERSION.SDK_INT >= 26) {
                    NotificationChannel channel = new NotificationChannel(
                        channelId, "ELI voice availability", NotificationManager.IMPORTANCE_DEFAULT);
                    channel.setDescription("اعلان بازگشت پاسخ صوتی فارسی ELI");
                    manager.createNotificationChannel(channel);
                }
                Intent open = new Intent(context, MainActivity.class);
                open.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
                PendingIntent pending = PendingIntent.getActivity(context, 7110, open,
                    PendingIntent.FLAG_UPDATE_CURRENT |
                    (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0));
                Notification.Builder builder = Build.VERSION.SDK_INT >= 26
                    ? new Notification.Builder(context, channelId)
                    : new Notification.Builder(context);
                String message = "سهمیه دوباره در دسترس است؛ پاسخ صوتی فارسی ELI آماده استفاده است.";
                Notification notification = builder
                    .setSmallIcon(android.R.drawable.ic_btn_speak_now)
                    .setContentTitle("ELI · صدای فارسی دوباره فعال شد")
                    .setContentText(message)
                    .setContentIntent(pending)
                    .setAutoCancel(true)
                    .build();
                manager.notify(7111, notification);
            } catch (Exception ignored) {}
        }
    }

    private void postVoiceQuotaState(PluginCall call) {
        boolean available = call.getBoolean("available", false);
        if (available) getContext().getSharedPreferences("eli_wake_word", Context.MODE_PRIVATE)
            .edit().putBoolean("quota_recovered_signal", false).apply();
        if (call.getBoolean("silent", false)) {
            JSObject result = new JSObject();
            result.put("posted", false);
            result.put("available", available);
            call.resolve(result);
            return;
        }
        try {
            final String channelId = "eli_voice_quota";
            if (Build.VERSION.SDK_INT >= 26) {
                NotificationManager manager = getContext().getSystemService(NotificationManager.class);
                if (manager != null) {
                    android.app.NotificationChannel channel = new android.app.NotificationChannel(
                        channelId, "ELI voice availability", NotificationManager.IMPORTANCE_DEFAULT);
                    channel.setDescription("اعلان پایان سهمیه و بازگشت پاسخ صوتی فارسی ELI");
                    manager.createNotificationChannel(channel);
                }
            }
            Intent open = new Intent(getContext(), MainActivity.class);
            open.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            android.app.PendingIntent pending = android.app.PendingIntent.getActivity(getContext(), 7110, open,
                android.app.PendingIntent.FLAG_UPDATE_CURRENT |
                (Build.VERSION.SDK_INT >= 23 ? android.app.PendingIntent.FLAG_IMMUTABLE : 0));
            android.app.Notification.Builder builder = Build.VERSION.SDK_INT >= 26
                ? new android.app.Notification.Builder(getContext(), channelId)
                : new android.app.Notification.Builder(getContext());
            String title = available ? "ELI · صدای فارسی دوباره فعال شد" : "ELI · سهمیه صدای فارسی تمام شد";
            String message = available
                ? "سرویس پاسخ صوتی دوباره در دسترس است."
                : "پاسخ‌های ELI فعلاً متنی هستند؛ پس از بازگشت سهمیه، صدا دوباره فعال می‌شود.";
            android.app.Notification notification = builder
                .setSmallIcon(android.R.drawable.ic_btn_speak_now)
                .setContentTitle(title)
                .setContentText(message)
                .setStyle(new android.app.Notification.BigTextStyle().bigText(message))
                .setContentIntent(pending)
                .setAutoCancel(true)
                .setOnlyAlertOnce(true)
                .build();
            NotificationManager manager = (NotificationManager) getContext().getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager != null) manager.notify(7111, notification);
            JSObject result = new JSObject();
            result.put("posted", manager != null);
            result.put("available", available);
            call.resolve(result);
        } catch (Exception error) {
            call.reject("ارسال اعلان وضعیت صدای ELI ناموفق بود: " + error.getMessage(), error);
        }
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        boolean active = false;
        try {
            android.app.ActivityManager manager = (android.app.ActivityManager) getContext().getSystemService(Context.ACTIVITY_SERVICE);
            for (android.app.ActivityManager.RunningServiceInfo info : manager.getRunningServices(Integer.MAX_VALUE)) {
                if (EliWakeWordService.class.getName().equals(info.service.getClassName())) {
                    active = true;
                    break;
                }
            }
        } catch (Exception ignored) {}
        JSObject result = new JSObject();
        result.put("active", active);
        result.put("persianModelInstalled", EliVoskModelManager.isInstalled(getContext()));
        android.content.SharedPreferences prefs = getContext().getSharedPreferences("eli_wake_word", Context.MODE_PRIVATE);
        boolean quotaRecovered = prefs.getBoolean("quota_recovered_signal", false);
        result.put("quotaRecovered", quotaRecovered);
        if (quotaRecovered) prefs.edit().putBoolean("quota_recovered_signal", false).apply();
        result.put("conversationMode", getContext()
            .getSharedPreferences("eli_wake_word", Context.MODE_PRIVATE)
            .getBoolean("conversation_mode_active", false));
        call.resolve(result);
    }

    @Override
    protected void handleOnDestroy() {
        if (wakeReceiver != null) {
            try { getContext().unregisterReceiver(wakeReceiver); } catch (Exception ignored) {}
            wakeReceiver = null;
        }
        super.handleOnDestroy();
    }
}
