package com.msm.eli;

import android.Manifest;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.Build;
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
            if (!SpeechRecognizer.isRecognitionAvailable(getContext())) {
                throw new IllegalStateException("سرویس تشخیص گفتار فارسی روی این گوشی در دسترس نیست.");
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

    @PluginMethod
    public void stop(PluginCall call) {
        getContext().getSharedPreferences("eli_wake_word", Context.MODE_PRIVATE)
            .edit().putBoolean("conversation_mode_active", false).apply();
        getContext().stopService(new Intent(getContext(), EliWakeWordService.class));
        JSObject result = new JSObject();
        result.put("active", false);
        call.resolve(result);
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

    private org.json.JSONArray readPendingCommandQueue(SharedPreferences prefs) {
        try { return new org.json.JSONArray(prefs.getString("pending_command_queue", "[]")); }
        catch (Exception ignored) { return new org.json.JSONArray(); }
    }

    private JSObject pendingCommandResult(org.json.JSONArray queue) throws org.json.JSONException {
        JSObject result = new JSObject();
        if (queue.length() == 0) {
            result.put("available", false);
            result.put("remaining", 0);
            return result;
        }
        org.json.JSONObject item = queue.getJSONObject(0);
        result.put("available", true);
        result.put("id", item.optString("id", ""));
        result.put("text", item.optString("text", ""));
        result.put("receivedAt", item.optLong("receivedAt", 0L));
        result.put("remaining", queue.length());
        return result;
    }

    /** Read the head without deleting it; the caller acknowledges only after processing. */
    @PluginMethod
    public void peekPendingCommand(PluginCall call) {
        try {
            SharedPreferences prefs = getContext().getSharedPreferences("eli_wake_word", Context.MODE_PRIVATE);
            call.resolve(pendingCommandResult(readPendingCommandQueue(prefs)));
        } catch (Exception error) {
            call.reject("خواندن فرمان ذخیره‌شده ناموفق بود: " + error.getMessage(), error);
        }
    }

    /** Remove only the exact head item that the foreground app has finished processing. */
    @PluginMethod
    public void ackPendingCommand(PluginCall call) {
        String expectedId = call.getString("id", "");
        if (expectedId == null || expectedId.trim().isEmpty()) {
            call.reject("شناسه فرمان برای تأیید دریافت معتبر نیست.");
            return;
        }
        try {
            SharedPreferences prefs = getContext().getSharedPreferences("eli_wake_word", Context.MODE_PRIVATE);
            org.json.JSONArray queue = readPendingCommandQueue(prefs);
            if (queue.length() == 0 || !expectedId.equals(queue.getJSONObject(0).optString("id", ""))) {
                call.reject("فرمان صف تغییر کرده است؛ برای جلوگیری از حذف اشتباه، دوباره بررسی کن.");
                return;
            }
            org.json.JSONArray remaining = new org.json.JSONArray();
            for (int i = 1; i < queue.length(); i++) remaining.put(queue.getJSONObject(i));
            prefs.edit().putString("pending_command_queue", remaining.toString()).commit();
            JSObject result = new JSObject();
            result.put("acknowledged", true);
            result.put("remaining", remaining.length());
            call.resolve(result);
        } catch (Exception error) {
            call.reject("ثبت دریافت فرمان ناموفق بود: " + error.getMessage(), error);
        }
    }

    /** Backward-compatible destructive read for older clients. New clients use peek + ack. */
    @PluginMethod
    public void consumePendingCommand(PluginCall call) {
        try {
            SharedPreferences prefs = getContext().getSharedPreferences("eli_wake_word", Context.MODE_PRIVATE);
            org.json.JSONArray queue = readPendingCommandQueue(prefs);
            JSObject result = pendingCommandResult(queue);
            if (queue.length() > 0) {
                org.json.JSONArray remaining = new org.json.JSONArray();
                for (int i = 1; i < queue.length(); i++) remaining.put(queue.getJSONObject(i));
                prefs.edit().putString("pending_command_queue", remaining.toString()).commit();
            }
            call.resolve(result);
        } catch (Exception error) {
            call.reject("خواندن فرمان ذخیره‌شده ناموفق بود: " + error.getMessage(), error);
        }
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
