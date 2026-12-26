package com.msm.eli;

import android.Manifest;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.Build;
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
                if (intent == null || !EliWakeWordService.ACTION_WAKE.equals(intent.getAction())) return;
                JSObject data = new JSObject();
                data.put("text", intent.getStringExtra("text") == null ? "" : intent.getStringExtra("text"));
                data.put("hasCommand", intent.getBooleanExtra("hasCommand", false));
                data.put("id", intent.getLongExtra("id", 0L));
                notifyListeners("wake", data);
            }
        };
        IntentFilter filter = new IntentFilter(EliWakeWordService.ACTION_WAKE);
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
    public void startConversation(PluginCall call) {
        if (getPermissionState("microphone") != PermissionState.GRANTED) {
            requestPermissionForAlias("microphone", call, "conversationMicrophonePermissionCallback");
            return;
        }
        continueAfterConversation(call);
    }

    @PermissionCallback
    private void conversationMicrophonePermissionCallback(PluginCall call) {
        if (getPermissionState("microphone") != PermissionState.GRANTED) {
            call.reject("برای مکالمه پیوسته، مجوز میکروفون لازم است.");
            return;
        }
        continueAfterConversation(call);
    }

    private void continueAfterConversation(PluginCall call) {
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

    @PluginMethod
    public void resumeConversation(PluginCall call) {
        try {
            Intent intent = new Intent(getContext(), EliWakeWordService.class);
            intent.putExtra("conversation_mode", true);
            intent.putExtra("resume_listening", true);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) getContext().startForegroundService(intent);
            else getContext().startService(intent);
            JSObject result = new JSObject();
            result.put("active", true);
            result.put("conversationMode", true);
            call.resolve(result);
        } catch (Exception error) {
            call.reject("ادامه مکالمه صوتی ممکن نشد: " + error.getMessage(), error);
        }
    }

    @PluginMethod
    public void listenOnce(PluginCall call) {
        if (getPermissionState("microphone") != PermissionState.GRANTED) {
            requestPermissionForAlias("microphone", call, "oneShotMicrophonePermissionCallback");
            return;
        }
        continueAfterMicrophoneOneShot(call);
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
            Intent intent = new Intent(getContext(), EliWakeWordService.class);
            intent.putExtra("direct_mode", oneShot);
            intent.putExtra("conversation_mode", conversationMode);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                getContext().startForegroundService(intent);
            } else {
                getContext().startService(intent);
            }
            JSObject result = new JSObject();
            result.put("active", true);
            result.put("conversationMode", conversationMode);
            result.put("message", conversationMode ? "جلسه مکالمه پیوسته شروع شد." : "سرویس بیدارباش الی شروع شد.");
            call.resolve(result);
        } catch (Exception error) {
            call.reject("شروع سرویس بیدارباش ممکن نشد: " + error.getMessage(), error);
        }
    }

    @PluginMethod
    public void stop(PluginCall call) {
        getContext().stopService(new Intent(getContext(), EliWakeWordService.class));
        getContext().getSharedPreferences("eli_wake_word", Context.MODE_PRIVATE).edit().putBoolean("conversation_mode", false).apply();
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
        prefs.edit().remove("pending_text").remove("pending_has_command").apply();
        JSObject result = new JSObject();
        result.put("text", text);
        result.put("hasCommand", hasCommand);
        result.put("id", id);
        call.resolve(result);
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
        result.put("conversationMode", getContext().getSharedPreferences("eli_wake_word", Context.MODE_PRIVATE).getBoolean("conversation_mode", false));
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
