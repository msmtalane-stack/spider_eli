package com.msm.eli;

import android.provider.AlarmClock;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import java.util.List;
import android.media.AudioManager;
import android.media.session.MediaSessionManager;
import android.os.Build;
import android.provider.Settings;
import android.provider.ContactsContract;
import android.provider.Settings.SettingNotFoundException;
import android.view.KeyEvent;
import android.net.Uri;
import android.provider.Settings.System;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "EliDeviceControl")
public class EliDeviceControlPlugin extends Plugin {
    private void launch(PluginCall call, Intent intent) {
        try {
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            JSObject out = new JSObject(); out.put("opened", true); call.resolve(out);
        } catch (Exception e) { call.reject("درخواست به اندروید ارسال نشد: " + e.getMessage(), e); }
    }

    @PluginMethod public void openSettings(PluginCall call) {
        String section = call.getString("section", "general");
        Intent i;
        switch (section) {
            case "display": i = new Intent(Settings.ACTION_DISPLAY_SETTINGS); break;
            case "sound": i = new Intent(Settings.ACTION_SOUND_SETTINGS); break;
            case "wifi": i = new Intent(Settings.ACTION_WIFI_SETTINGS); break;
            case "bluetooth": i = new Intent(Settings.ACTION_BLUETOOTH_SETTINGS); break;
            case "apps": i = new Intent(Settings.ACTION_APPLICATION_SETTINGS); break;
            case "location": i = new Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS); break;
            case "battery": i = new Intent(Settings.ACTION_BATTERY_SAVER_SETTINGS); break;
            default: i = new Intent(Settings.ACTION_SETTINGS);
        }
        launch(call, i);
    }

    @PluginMethod public void listLaunchableApps(PluginCall call) {
        try {
            Intent query = new Intent(Intent.ACTION_MAIN);
            query.addCategory(Intent.CATEGORY_LAUNCHER);
            List<android.content.pm.ResolveInfo> matches = getContext().getPackageManager()
                .queryIntentActivities(query, 0);
            java.util.Map<String, String> unique = new java.util.TreeMap<>(String.CASE_INSENSITIVE_ORDER);
            for (android.content.pm.ResolveInfo info : matches) {
                if (info.activityInfo == null) continue;
                String pkg = info.activityInfo.packageName;
                CharSequence label = info.loadLabel(getContext().getPackageManager());
                if (pkg != null && label != null) unique.put(label.toString(), pkg);
            }
            com.getcapacitor.JSArray apps = new com.getcapacitor.JSArray();
            for (java.util.Map.Entry<String, String> entry : unique.entrySet()) {
                JSObject item = new JSObject();
                item.put("name", entry.getKey());
                item.put("packageName", entry.getValue());
                apps.put(item);
            }
            JSObject result = new JSObject();
            result.put("apps", apps);
            result.put("count", apps.length());
            call.resolve(result);
        } catch (Exception e) {
            call.reject("فهرست برنامه‌های قابل اجرا دریافت نشد: " + e.getMessage(), e);
        }
    }

    @PluginMethod public void openApp(PluginCall call) {
        String name = call.getString("name", "").toLowerCase();
        String pkg = name;
        if (name.equals("موسیقی") || name.equals("آهنگ") || name.equals("music")) pkg = "com.google.android.music";
        else if (name.equals("یوتیوب موزیک")) pkg = "com.google.android.apps.youtube.music";
        else if (name.equals("اسپاتیفای")) pkg = "com.spotify.music";
        else if (name.equals("تلگرام")) pkg = "org.telegram.messenger";
        else if (name.equals("واتساپ")) pkg = "com.whatsapp";
        else if (name.equals("اینستاگرام")) pkg = "com.instagram.android";
        else if (name.equals("کروم") || name.equals("مرورگر")) pkg = "com.android.chrome";
        PackageManager pm = getContext().getPackageManager();
        Intent i = getContext().getPackageManager().getLaunchIntentForPackage(pkg);
        if (i == null && !(name.equals("موسیقی") || name.equals("آهنگ") || name.equals("music"))) {
            try {
                List<ApplicationInfo> installed = pm.getInstalledApplications(PackageManager.GET_META_DATA);
                for (ApplicationInfo info : installed) {
                    CharSequence label = pm.getApplicationLabel(info);
                    if (label != null && label.toString().toLowerCase().contains(name)) {
                        Intent candidate = pm.getLaunchIntentForPackage(info.packageName);
                        if (candidate != null) { i = candidate; break; }
                    }
                }
            } catch (Exception ignored) {}
        }
        if (i == null && (name.equals("موسیقی") || name.equals("آهنگ") || name.equals("music"))) {
            i = new Intent(Intent.ACTION_MAIN); i.addCategory(Intent.CATEGORY_APP_MUSIC);
        }
        if (i == null) { call.reject("برنامه نصب‌شده‌ای با این نام پیدا نشد؛ نام برنامه را دقیق‌تر بگو."); return; }
        launch(call, i);
    }

    @PluginMethod public void adjustVolume(PluginCall call) {
        String direction = call.getString("direction", "down");
        AudioManager audio = (AudioManager) getContext().getSystemService(android.content.Context.AUDIO_SERVICE);
        if (audio == null) { call.reject("کنترل صدا در دسترس نیست."); return; }
        int adjust = direction.equals("up") ? AudioManager.ADJUST_RAISE : direction.equals("mute") ? AudioManager.ADJUST_MUTE : direction.equals("unmute") ? AudioManager.ADJUST_UNMUTE : AudioManager.ADJUST_LOWER;
        audio.adjustStreamVolume(AudioManager.STREAM_MUSIC, adjust, AudioManager.FLAG_SHOW_UI);
        JSObject out = new JSObject(); out.put("success", true); call.resolve(out);
    }

    @PluginMethod public void media(PluginCall call) {
        String action = call.getString("action", "play");
        int key = action.equals("pause") ? KeyEvent.KEYCODE_MEDIA_PAUSE :
            action.equals("next") ? KeyEvent.KEYCODE_MEDIA_NEXT :
            action.equals("previous") ? KeyEvent.KEYCODE_MEDIA_PREVIOUS : KeyEvent.KEYCODE_MEDIA_PLAY;
        AudioManager audio = (AudioManager) getContext().getSystemService(android.content.Context.AUDIO_SERVICE);
        if (audio == null) { call.reject("کنترل پخش رسانه در دسترس نیست."); return; }
        audio.dispatchMediaKeyEvent(new KeyEvent(KeyEvent.ACTION_DOWN, key));
        audio.dispatchMediaKeyEvent(new KeyEvent(KeyEvent.ACTION_UP, key));
        JSObject out = new JSObject(); out.put("success", true); call.resolve(out);
    }

    @PluginMethod public void setBrightness(PluginCall call) {
        int percent = call.getInt("percent", 50);
        percent = Math.max(1, Math.min(100, percent));
        if (!Settings.System.canWrite(getContext())) {
            Intent i = new Intent(Settings.ACTION_MANAGE_WRITE_SETTINGS, Uri.parse("package:" + getContext().getPackageName()));
            launch(call, i); return;
        }
        try {
            Settings.System.putInt(getContext().getContentResolver(), Settings.System.SCREEN_BRIGHTNESS, Math.round(percent * 255f / 100f));
            JSObject out = new JSObject(); out.put("success", true); out.put("percent", percent); call.resolve(out);
        } catch (Exception e) { call.reject("تغییر روشنایی انجام نشد: " + e.getMessage(), e); }
    }

    @PluginMethod public void createContact(PluginCall call) {
        Intent i = new Intent(Intent.ACTION_INSERT);
        i.setType(ContactsContract.Contacts.CONTENT_TYPE);
        i.putExtra(ContactsContract.Intents.Insert.NAME, call.getString("name", ""));
        i.putExtra(ContactsContract.Intents.Insert.PHONE, call.getString("phone", ""));
        String email = call.getString("email", "");
        if (!email.isEmpty()) i.putExtra(ContactsContract.Intents.Insert.EMAIL, email);
        launch(call, i);
    }

    @PluginMethod public void createReminder(PluginCall call) {
        String title = call.getString("title", "یادآور ELI");
        int hour = call.getInt("hour", 8), minute = call.getInt("minute", 0);
        Intent i = new Intent(AlarmClock.ACTION_SET_ALARM);
        i.putExtra(AlarmClock.EXTRA_MESSAGE, title);
        i.putExtra(AlarmClock.EXTRA_HOUR, hour);
        i.putExtra(AlarmClock.EXTRA_MINUTES, minute);
        i.putExtra(AlarmClock.EXTRA_SKIP_UI, false);
        launch(call, i);
    }

    @PluginMethod public void openUrl(PluginCall call) {
        String raw = call.getString("url", "");
        try {
            Uri uri = Uri.parse(raw);
            String scheme = uri.getScheme();
            if (uri.getHost() == null || scheme == null || !(scheme.equals("https") || scheme.equals("http"))) {
                call.reject("فقط نشانی معتبر وب با http یا https مجاز است."); return;
            }
            launch(call, new Intent(Intent.ACTION_VIEW, uri));
        } catch (Exception e) { call.reject("بازکردن نشانی وب ناموفق بود: " + e.getMessage(), e); }
    }

    @PluginMethod public void openAccessibilitySettings(PluginCall call) {
        launch(call, new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS));
    }

    @PluginMethod public void accessibilityCommand(PluginCall call) {
        EliAccessibilityService service = EliAccessibilityService.getInstance();
        if (service == null) { call.reject("ابتدا سرویس دسترس‌پذیری ELI را در تنظیمات اندروید فعال کن."); return; }
        String action = call.getString("action", "");
        boolean ok = false;
        if (action.equals("back")) ok = service.performGlobalAction(android.accessibilityservice.AccessibilityService.GLOBAL_ACTION_BACK);
        else if (action.equals("home")) ok = service.performGlobalAction(android.accessibilityservice.AccessibilityService.GLOBAL_ACTION_HOME);
        else if (action.equals("recents")) ok = service.performGlobalAction(android.accessibilityservice.AccessibilityService.GLOBAL_ACTION_RECENTS);
        else if (action.equals("clickText")) ok = service.clickText(call.getString("text", ""));
        else if (action.equals("setText")) ok = service.setText(call.getString("text", ""), call.getString("value", ""));
        else if (action.equals("scrollDown")) ok = service.scroll(true);
        else if (action.equals("scrollUp")) ok = service.scroll(false);
        String visibleText = action.equals("readText") ? service.readVisibleText() : "";
        if (action.equals("readText")) ok = !visibleText.isEmpty();
        if (!action.equals("back") && !action.equals("home") && !action.equals("recents")
            && !action.equals("clickText") && !action.equals("setText")
            && !action.equals("scrollDown") && !action.equals("scrollUp")
            && !action.equals("readText")) {
            call.reject("فرمان دسترس‌پذیری شناخته نشد: " + action); return;
        }
        if (!ok) {
            call.reject(action.equals("readText")
                ? "متن قابل‌خواندن در صفحه فعال پیدا نشد."
                : "انجام فرمان ممکن نشد؛ عنصر یا ناحیه قابل تعامل پیدا نشد.");
            return;
        }
        JSObject out = new JSObject(); out.put("success", true);
        if (action.equals("readText")) out.put("text", visibleText);
        call.resolve(out);
    }
}
