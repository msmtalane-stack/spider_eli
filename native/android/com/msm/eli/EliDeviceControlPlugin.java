package com.msm.eli;

import android.Manifest;
import android.provider.AlarmClock;
import android.os.BatteryManager;
import android.os.PowerManager;
import android.net.wifi.WifiManager;
import android.bluetooth.BluetoothAdapter;
import android.location.LocationManager;
import com.getcapacitor.JSArray;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import java.util.List;
import java.util.ArrayList;
import android.media.AudioManager;
import android.media.session.MediaSessionManager;
import android.os.Build;
import android.provider.Settings;
import android.provider.ContactsContract;
import android.database.Cursor;
import android.content.ActivityNotFoundException;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.annotation.ActivityCallback;
import android.provider.Settings.SettingNotFoundException;
import android.view.KeyEvent;
import android.net.Uri;
import android.provider.Settings.System;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.getcapacitor.PermissionState;

@CapacitorPlugin(name = "EliDeviceControl", permissions = {
    @Permission(alias = "camera", strings = { Manifest.permission.CAMERA }),
    @Permission(alias = "microphone", strings = { Manifest.permission.RECORD_AUDIO }),
    @Permission(alias = "location", strings = { Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.ACCESS_FINE_LOCATION }),
    @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS }),
    @Permission(alias = "bluetoothConnect", strings = { Manifest.permission.BLUETOOTH_CONNECT }),
    @Permission(alias = "callPhone", strings = { Manifest.permission.CALL_PHONE }),
    @Permission(alias = "sendSms", strings = { Manifest.permission.SEND_SMS })
})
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

    @PluginMethod public void openApp(PluginCall call) {
        String requested = call.getString("name", "").trim();
        String name = normalizeAppName(requested);
        if (name.isEmpty()) { call.reject("نام برنامه را مشخص کن."); return; }
        String pkg = null;
        if (name.equals("موسیقی") || name.equals("آهنگ") || name.equals("music")) pkg = "com.google.android.music";
        else if (name.equals("یوتیوب موزیک") || name.equals("youtube music")) pkg = "com.google.android.apps.youtube.music";
        else if (name.equals("اسپاتیفای") || name.equals("spotify")) pkg = "com.spotify.music";
        else if (name.equals("تلگرام") || name.equals("telegram")) pkg = "org.telegram.messenger";
        else if (name.equals("واتساپ") || name.equals("واتس اپ") || name.equals("whatsapp")) pkg = "com.whatsapp";
        else if (name.equals("واتساپ بیزینس") || name.equals("whatsapp business")) pkg = "com.whatsapp.w4b";
        else if (name.equals("اینستاگرام") || name.equals("اینستا") || name.equals("instagram")) pkg = "com.instagram.android";
        else if (name.equals("یوتیوب") || name.equals("youtube")) pkg = "com.google.android.youtube";
        else if (name.equals("گوگل مپس") || name.equals("نقشه") || name.equals("google maps") || name.equals("maps")) pkg = "com.google.android.apps.maps";
        else if (name.equals("کروم") || name.equals("مرورگر") || name.equals("chrome") || name.equals("browser")) pkg = "com.android.chrome";
        else if (name.equals("جیمیل") || name.equals("gmail")) pkg = "com.google.android.gm";
        else if (name.equals("فیسبوک") || name.equals("facebook")) pkg = "com.facebook.katana";
        else if (name.equals("تیک تاک") || name.equals("tiktok")) pkg = "com.zhiliaoapp.musically";
        PackageManager pm = getContext().getPackageManager();
        Intent launchIntent = pkg == null ? null : pm.getLaunchIntentForPackage(pkg);
        String resolvedLabel = null;
        if (launchIntent != null) {
            try { resolvedLabel = pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0)).toString(); }
            catch (Exception ignored) { resolvedLabel = requested; }
        }
        if (launchIntent == null) {
            Intent query = new Intent(Intent.ACTION_MAIN, null);
            query.addCategory(Intent.CATEGORY_LAUNCHER);
            List<android.content.pm.ResolveInfo> matches = pm.queryIntentActivities(query, 0);
            List<android.content.pm.ResolveInfo> exact = new java.util.ArrayList<>();
            List<android.content.pm.ResolveInfo> partial = new java.util.ArrayList<>();
            for (android.content.pm.ResolveInfo info : matches) {
                if (info.activityInfo == null) continue;
                CharSequence label = info.loadLabel(pm);
                String candidate = normalizeAppName(label == null ? "" : label.toString());
                if (candidate.equals(name)) exact.add(info);
                else if (candidate.startsWith(name) || name.startsWith(candidate) || candidate.contains(name)) partial.add(info);
            }
            List<android.content.pm.ResolveInfo> selected = exact.size() == 1 ? exact : exact.isEmpty() && partial.size() == 1 ? partial : null;
            if (selected == null && (!exact.isEmpty() || partial.size() > 1)) {
                List<android.content.pm.ResolveInfo> choices = exact.isEmpty() ? partial : exact;
                StringBuilder labels = new StringBuilder();
                for (int n = 0; n < Math.min(choices.size(), 5); n++) {
                    if (labels.length() > 0) labels.append("، ");
                    labels.append(choices.get(n).loadLabel(pm));
                }
                call.reject("چند برنامه با این نام پیدا شد: " + labels + ". نام دقیق برنامه را بگو.");
                return;
            }
            if (selected != null) {
                android.content.pm.ResolveInfo match = selected.get(0);
                pkg = match.activityInfo.packageName;
                resolvedLabel = match.loadLabel(pm).toString();
                launchIntent = new Intent(Intent.ACTION_MAIN);
                launchIntent.addCategory(Intent.CATEGORY_LAUNCHER);
                launchIntent.setClassName(pkg, match.activityInfo.name);
            }
        }
        if (launchIntent == null && (name.equals("موسیقی") || name.equals("آهنگ") || name.equals("music"))) {
            launchIntent = new Intent(Intent.ACTION_MAIN);
            launchIntent.addCategory(Intent.CATEGORY_APP_MUSIC);
        }
        if (launchIntent == null) {
            call.reject("برنامه‌ای با نام «" + requested + "» در فهرست برنامه‌های قابل اجرا پیدا نشد.");
            return;
        }
        try {
            launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(launchIntent);
            JSObject out = new JSObject();
            out.put("opened", true);
            out.put("packageName", pkg == null ? "" : pkg);
            out.put("appName", resolvedLabel == null ? requested : resolvedLabel);
            call.resolve(out);
        } catch (Exception e) { call.reject("بازکردن برنامه انجام نشد: " + e.getMessage(), e); }
    }

    private String normalizeAppName(String value) {
        return value == null ? "" : value.toLowerCase(java.util.Locale.ROOT)
            .replace("ي", "ی").replace("ى", "ی").replace("ك", "ک")
            .replace("‌", " ").replace("ـ", "").replaceAll("\\s+", " ")
            .replaceFirst("^(برنامه|اپلیکیشن)\\s+", "").trim();
    }

    @PluginMethod public void adjustVolume(PluginCall call) {
        String direction = call.getString("direction", "down");
        String streamName = call.getString("stream", "music");
        AudioManager audio = (AudioManager) getContext().getSystemService(android.content.Context.AUDIO_SERVICE);
        if (audio == null) { call.reject("کنترل صدا در دسترس نیست."); return; }
        int stream = streamName.equals("ring") ? AudioManager.STREAM_RING
            : streamName.equals("notification") ? AudioManager.STREAM_NOTIFICATION
            : streamName.equals("alarm") ? AudioManager.STREAM_ALARM
            : streamName.equals("voice") ? AudioManager.STREAM_VOICE_CALL
            : AudioManager.STREAM_MUSIC;
        int adjust = direction.equals("up") ? AudioManager.ADJUST_RAISE
            : direction.equals("mute") ? AudioManager.ADJUST_MUTE
            : direction.equals("unmute") ? AudioManager.ADJUST_UNMUTE
            : AudioManager.ADJUST_LOWER;
        try {
            audio.adjustStreamVolume(stream, adjust, AudioManager.FLAG_SHOW_UI);
            JSObject out = new JSObject();
            out.put("success", true);
            out.put("stream", streamName);
            out.put("volume", audio.getStreamVolume(stream));
            out.put("maxVolume", audio.getStreamMaxVolume(stream));
            call.resolve(out);
        } catch (Exception e) { call.reject("تغییر صدای انتخاب‌شده انجام نشد: " + e.getMessage(), e); }
    }

    @PluginMethod public void setCallSpeakerphone(PluginCall call) {
        boolean enabled = call.getBoolean("enabled", true);
        AudioManager audio = (AudioManager) getContext().getSystemService(android.content.Context.AUDIO_SERVICE);
        if (audio == null) { call.reject("مدیریت مسیر صدای تماس در دسترس نیست."); return; }
        int mode = audio.getMode();
        if (mode != AudioManager.MODE_IN_CALL && mode != AudioManager.MODE_IN_COMMUNICATION) {
            call.reject("تماس فعالی برای تغییر بلندگوی تماس پیدا نشد. اگر تماس در تلگرام یا واتساپ است، کنترل بلندگو باید از رابط همان برنامه انجام شود.");
            return;
        }
        try {
            if (Build.VERSION.SDK_INT >= 31) {
                android.media.AudioDeviceInfo speaker = null;
                for (android.media.AudioDeviceInfo device : audio.getAvailableCommunicationDevices()) {
                    if (device.getType() == android.media.AudioDeviceInfo.TYPE_BUILTIN_SPEAKER) { speaker = device; break; }
                }
                if (speaker != null) audio.setCommunicationDevice(enabled ? speaker : null);
                else audio.setSpeakerphoneOn(enabled);
            } else {
                audio.setSpeakerphoneOn(enabled);
            }
            JSObject out = new JSObject();
            out.put("success", true);
            out.put("speakerphone", enabled);
            call.resolve(out);
        } catch (Exception e) { call.reject("تغییر بلندگوی تماس انجام نشد: " + e.getMessage(), e); }
    }

    @PluginMethod public void setRingerMode(PluginCall call) {
        String requested = call.getString("mode", "normal");
        AudioManager audio = (AudioManager) getContext().getSystemService(android.content.Context.AUDIO_SERVICE);
        android.app.NotificationManager notifications = (android.app.NotificationManager) getContext().getSystemService(android.content.Context.NOTIFICATION_SERVICE);
        if (audio == null) { call.reject("مدیریت حالت زنگ در دسترس نیست."); return; }
        int mode = requested.equals("silent") ? AudioManager.RINGER_MODE_SILENT
            : requested.equals("vibrate") ? AudioManager.RINGER_MODE_VIBRATE : AudioManager.RINGER_MODE_NORMAL;
        if (mode == AudioManager.RINGER_MODE_SILENT && Build.VERSION.SDK_INT >= 23
            && notifications != null && !notifications.isNotificationPolicyAccessGranted()) {
            launch(call, new Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS));
            return;
        }
        try {
            audio.setRingerMode(mode);
            JSObject out = new JSObject();
            out.put("success", true);
            out.put("mode", mode == AudioManager.RINGER_MODE_SILENT ? "silent" : mode == AudioManager.RINGER_MODE_VIBRATE ? "vibrate" : "normal");
            call.resolve(out);
        } catch (Exception e) { call.reject("تغییر حالت زنگ انجام نشد: " + e.getMessage(), e); }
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


    @PluginMethod public void pickContact(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_PICK);
        intent.setDataAndType(ContactsContract.CommonDataKinds.Phone.CONTENT_URI, ContactsContract.CommonDataKinds.Phone.CONTENT_TYPE);
        startActivityForResult(call, intent, "handlePickedContact");
    }

    @ActivityCallback
    private void handlePickedContact(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != android.app.Activity.RESULT_OK || result.getData() == null || result.getData().getData() == null) {
            call.reject("انتخاب مخاطب لغو شد."); return;
        }
        Cursor cursor = null;
        try {
            cursor = getContext().getContentResolver().query(result.getData().getData(),
                new String[]{ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME, ContactsContract.CommonDataKinds.Phone.NUMBER},
                null, null, null);
            if (cursor == null || !cursor.moveToFirst()) { call.reject("اطلاعات مخاطب خوانده نشد."); return; }
            JSObject out = new JSObject();
            out.put("name", cursor.getString(0));
            out.put("number", cursor.getString(1));
            call.resolve(out);
        } catch (Exception e) { call.reject("خواندن مخاطب انتخاب‌شده ناموفق بود: " + e.getMessage(), e); }
        finally { if (cursor != null) cursor.close(); }
    }

    @PluginMethod public void placeCall(PluginCall call) {
        String number = call.getString("number", "").replaceAll("[^+0-9]", "");
        if (!number.matches("\\+?[0-9]{7,15}")) { call.reject("شماره تلفن معتبر نیست."); return; }
        if (getPermissionState("callPhone") != PermissionState.GRANTED) {
            requestPermissionForAlias("callPhone", call, "placeCallPermissionCallback");
            return;
        }
        placeCallWithGrantedPermission(call, number);
    }

    @PermissionCallback
    private void placeCallPermissionCallback(PluginCall call) {
        if (call == null) return;
        String number = call.getString("number", "").replaceAll("[^+0-9]", "");
        if (getPermissionState("callPhone") != PermissionState.GRANTED) {
            call.reject("مجوز تماس صادر نشد؛ هیچ تماسی برقرار نشد.");
            return;
        }
        placeCallWithGrantedPermission(call, number);
    }

    private void placeCallWithGrantedPermission(PluginCall call, String number) {
        try {
            Intent intent = new Intent(Intent.ACTION_CALL, Uri.parse("tel:" + Uri.encode(number)));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            JSObject out = new JSObject();
            out.put("success", true);
            out.put("callRequested", true);
            out.put("number", number);
            call.resolve(out);
        } catch (SecurityException error) {
            call.reject("اندروید اجازه برقراری تماس مستقیم را نداد؛ تماس برقرار نشد.", error);
        } catch (Exception error) {
            call.reject("شروع تماس ممکن نشد: " + error.getMessage(), error);
        }
    }

    @PluginMethod public void dialNumber(PluginCall call) {
        String number = call.getString("number", "").replaceAll("[^+0-9]", "");
        if (!number.matches("\\+?[0-9]{7,15}")) { call.reject("شماره تلفن معتبر نیست."); return; }
        launch(call, new Intent(Intent.ACTION_DIAL, Uri.parse("tel:" + Uri.encode(number))));
    }

    @PluginMethod public void sendSms(PluginCall call) {
        String number = call.getString("number", "").replaceAll("[^+0-9]", "");
        String body = call.getString("body", "");
        if (!number.matches("\\+?[0-9]{7,15}") || body.trim().isEmpty() || body.length() > 1600) {
            call.reject("شماره یا متن پیام معتبر نیست؛ متن باید بین ۱ تا ۱۶۰۰ نویسه باشد.");
            return;
        }
        if (getPermissionState("sendSms") != PermissionState.GRANTED) {
            requestPermissionForAlias("sendSms", call, "sendSmsPermissionCallback");
            return;
        }
        sendSmsWithGrantedPermission(call, number, body);
    }

    @PermissionCallback
    private void sendSmsPermissionCallback(PluginCall call) {
        if (call == null) return;
        String number = call.getString("number", "").replaceAll("[^+0-9]", "");
        String body = call.getString("body", "");
        if (getPermissionState("sendSms") != PermissionState.GRANTED) {
            openSmsComposerFallback(call, number, body);
            return;
        }
        sendSmsWithGrantedPermission(call, number, body);
    }

    private void openSmsComposerFallback(PluginCall call, String number, String body) {
        try {
            Intent intent = new Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:" + Uri.encode(number)));
            intent.putExtra("sms_body", body);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            JSObject out = new JSObject();
            out.put("success", false);
            out.put("composerOpened", true);
            out.put("needsUserAction", true);
            out.put("message", "مجوز ارسال مستقیم صادر نشد؛ صفحه پیامک باز شد. برای ارسال نهایی، دکمه ارسال را بزن.");
            call.resolve(out);
        } catch (Exception error) {
            call.reject("مجوز ارسال پیامک صادر نشد و بازکردن صفحه پیامک هم ناموفق بود.", error);
        }
    }

    private void sendSmsWithGrantedPermission(PluginCall call, String number, String body) {
        try {
            android.telephony.SmsManager manager = android.telephony.SmsManager.getDefault();
            if (manager == null) { call.reject("سرویس پیامک در دسترس نیست."); return; }
            ArrayList<String> parts = manager.divideMessage(body);
            if (parts.size() > 10) { call.reject("پیام بیش از حد طولانی است؛ آن را کوتاه‌تر کن."); return; }
            if (parts.size() == 1) manager.sendTextMessage(number, null, body, null, null);
            else manager.sendMultipartTextMessage(number, null, parts, null, null);
            JSObject out = new JSObject();
            out.put("success", true);
            out.put("sentToSmsManager", true);
            out.put("number", number);
            out.put("parts", parts.size());
            out.put("deliveryConfirmed", false);
            call.resolve(out);
        } catch (SecurityException error) {
            openSmsComposerFallback(call, number, body);
        } catch (Exception error) {
            call.reject("ارسال پیامک انجام نشد: " + error.getMessage(), error);
        }
    }

    @PluginMethod public void composeSms(PluginCall call) {
        String number = call.getString("number", "").replaceAll("[^+0-9]", "");
        String body = call.getString("body", "");
        if (!number.matches("\\+?[0-9]{7,15}") || body.trim().isEmpty()) { call.reject("شماره یا متن پیام معتبر نیست."); return; }
        Intent intent = new Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:" + Uri.encode(number)));
        intent.putExtra("sms_body", body);
        launch(call, intent);
    }

    @PluginMethod public void openFilePicker(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("*/*");
        startActivityForResult(call, intent, "handlePickedFile");
    }

    @ActivityCallback
    private void handlePickedFile(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != android.app.Activity.RESULT_OK || result.getData() == null || result.getData().getData() == null) {
            call.reject("انتخاب فایل لغو شد."); return;
        }
        Uri uri = result.getData().getData();
        String name = "فایل انتخاب‌شده";
        Cursor cursor = null;
        try {
            cursor = getContext().getContentResolver().query(uri, new String[]{android.provider.OpenableColumns.DISPLAY_NAME}, null, null, null);
            if (cursor != null && cursor.moveToFirst()) name = cursor.getString(0);
        } catch (Exception ignored) {} finally { if (cursor != null) cursor.close(); }
        JSObject out = new JSObject();
        out.put("uri", uri.toString());
        out.put("name", name);
        out.put("mimeType", getContext().getContentResolver().getType(uri));
        out.put("readGranted", true);
        call.resolve(out);
    }

    @PluginMethod public void openSelectedFile(PluginCall call) {
        String raw = call.getString("uri", "");
        String mime = call.getString("mimeType", "*/*");
        Uri uri = Uri.parse(raw);
        if (!"content".equals(uri.getScheme())) { call.reject("نشانی فایل انتخاب‌شده معتبر نیست."); return; }
        Intent intent = new Intent(Intent.ACTION_VIEW);
        intent.setDataAndType(uri, mime == null || mime.trim().isEmpty() ? "*/*" : mime);
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        launch(call, intent);
    }

    @PluginMethod public void openNotificationAccessSettings(PluginCall call) {
        Intent intent = new Intent("android.settings.ACTION_NOTIFICATION_LISTENER_SETTINGS");
        launch(call, intent);
    }

    @PluginMethod public void getRecentNotifications(PluginCall call) {
        try {
            String raw = getContext().getSharedPreferences("eli_notification_store", android.content.Context.MODE_PRIVATE)
                .getString("items", "[]");
            org.json.JSONArray items = new org.json.JSONArray(raw);
            JSObject out = new JSObject(); out.put("items", items); call.resolve(out);
        } catch (Exception e) { call.reject("خواندن اعلان‌ها ناموفق بود: " + e.getMessage(), e); }
    }

    @PluginMethod public void clearRecentNotifications(PluginCall call) {
        getContext().getSharedPreferences("eli_notification_store", android.content.Context.MODE_PRIVATE)
            .edit().putString("items", "[]").apply();
        JSObject out = new JSObject(); out.put("cleared", true); call.resolve(out);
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

    @PluginMethod public void shareText(PluginCall call) {
        String title = call.getString("title", "اشتراک‌گذاری موقعیت");
        String text = call.getString("text", "");
        if (text.trim().isEmpty()) { call.reject("متن اشتراک‌گذاری خالی است."); return; }
        try {
            Intent send = new Intent(Intent.ACTION_SEND);
            send.setType("text/plain");
            send.putExtra(Intent.EXTRA_SUBJECT, title);
            send.putExtra(Intent.EXTRA_TEXT, text);
            Intent chooser = Intent.createChooser(send, title);
            chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(chooser);
            JSObject out = new JSObject(); out.put("opened", true); call.resolve(out);
        } catch (Exception e) {
            call.reject("بازکردن پنجره امن اشتراک‌گذاری ناموفق بود: " + e.getMessage(), e);
        }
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

    @PluginMethod public void requestRuntimePermission(PluginCall call) {
        String alias = call.getString("alias", "").trim();
        boolean supported = alias.equals("camera") || alias.equals("microphone") ||
            alias.equals("location") || alias.equals("notifications") || alias.equals("bluetoothConnect") || alias.equals("callPhone") || alias.equals("sendSms");
        if (!supported) { call.reject("نوع مجوز درخواست‌شده پشتیبانی نمی‌شود."); return; }
        if (alias.equals("notifications") && Build.VERSION.SDK_INT < 33) {
            JSObject out = new JSObject(); out.put("alias", alias); out.put("granted", true);
            out.put("state", "granted"); out.put("runtimePromptRequired", false); call.resolve(out); return;
        }
        if (alias.equals("bluetoothConnect") && Build.VERSION.SDK_INT < 31) {
            JSObject out = new JSObject(); out.put("alias", alias); out.put("granted", true);
            out.put("state", "granted"); out.put("runtimePromptRequired", false); call.resolve(out); return;
        }
        if (getPermissionState(alias) == PermissionState.GRANTED) {
            JSObject out = new JSObject(); out.put("alias", alias); out.put("granted", true);
            out.put("state", "granted"); out.put("runtimePromptRequired", false); call.resolve(out); return;
        }
        requestPermissionForAlias(alias, call, "runtimePermissionCallback");
    }

    @PermissionCallback
    private void runtimePermissionCallback(PluginCall call) {
        if (call == null) return;
        String alias = call.getString("alias", "");
        PermissionState permissionState = getPermissionState(alias);
        boolean granted = permissionState == PermissionState.GRANTED;
        JSObject out = new JSObject();
        out.put("alias", alias);
        out.put("granted", granted);
        out.put("state", permissionState == null ? "unknown" : permissionState.toString().toLowerCase(java.util.Locale.ROOT));
        out.put("runtimePromptRequired", true);
        call.resolve(out);
    }

    @PluginMethod public void getDeviceStatus(PluginCall call) {
        JSObject out = new JSObject();
        try {
            BatteryManager battery = (BatteryManager) getContext().getSystemService(android.content.Context.BATTERY_SERVICE);
            out.put("batteryPercent", battery == null ? -1 : battery.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY));
            PowerManager power = (PowerManager) getContext().getSystemService(android.content.Context.POWER_SERVICE);
            out.put("screenInteractive", power != null && power.isInteractive());
            try { out.put("brightnessPercent", Math.round(Settings.System.getInt(getContext().getContentResolver(), Settings.System.SCREEN_BRIGHTNESS, 128) * 100f / 255f)); } catch (Exception ignored) { out.put("brightnessPercent", -1); }
            out.put("ignoringBatteryOptimizations", power != null && Build.VERSION.SDK_INT >= 23 && power.isIgnoringBatteryOptimizations(getContext().getPackageName()));
            WifiManager wifi = (WifiManager) getContext().getApplicationContext().getSystemService(android.content.Context.WIFI_SERVICE);
            out.put("wifiState", wifi == null ? "unknown" : wifi.getWifiState());
            String bluetooth = "unknown";
            try {
                BluetoothAdapter adapter = BluetoothAdapter.getDefaultAdapter();
                if (adapter == null) bluetooth = "unsupported";
                else if (Build.VERSION.SDK_INT >= 31 && getContext().checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) != PackageManager.PERMISSION_GRANTED) bluetooth = "permission_required";
                else bluetooth = adapter.isEnabled() ? "on" : "off";
            } catch (SecurityException ignored) { bluetooth = "permission_required"; }
            out.put("bluetooth", bluetooth);
            out.put("microphonePermission", getContext().checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED);
            out.put("cameraPermission", getContext().checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED);
            boolean fineLocationGranted = getContext().checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
            boolean coarseLocationGranted = getContext().checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
            out.put("fineLocationPermission", fineLocationGranted);
            out.put("coarseLocationPermission", coarseLocationGranted);
            out.put("locationPermission", fineLocationGranted || coarseLocationGranted);
            out.put("notificationPermission", Build.VERSION.SDK_INT < 33 || getContext().checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED);
            android.app.NotificationManager notifications = (android.app.NotificationManager) getContext().getSystemService(android.content.Context.NOTIFICATION_SERVICE);
            out.put("notificationsEnabled", notifications == null || Build.VERSION.SDK_INT < 24 || notifications.areNotificationsEnabled());
            out.put("writeSettingsAllowed", Settings.System.canWrite(getContext()));
            out.put("accessibilityEnabled", EliAccessibilityService.getInstance() != null);
            try {
                LocationManager location = (LocationManager) getContext().getSystemService(android.content.Context.LOCATION_SERVICE);
                out.put("gpsEnabled", location != null && location.isProviderEnabled(LocationManager.GPS_PROVIDER));
            } catch (Exception ignored) { out.put("gpsEnabled", false); }
            call.resolve(out);
        } catch (Exception e) { call.reject("خواندن وضعیت گوشی ممکن نشد: " + e.getMessage(), e); }
    }

    @PluginMethod public void listLaunchableApps(PluginCall call) {
        try {
            Intent query = new Intent(Intent.ACTION_MAIN, null);
            query.addCategory(Intent.CATEGORY_LAUNCHER);
            List<android.content.pm.ResolveInfo> matches = getContext().getPackageManager().queryIntentActivities(query, 0);
            JSArray apps = new JSArray();
            java.util.HashSet<String> seen = new java.util.HashSet<>();
            for (android.content.pm.ResolveInfo info : matches) {
                if (info.activityInfo == null || !seen.add(info.activityInfo.packageName)) continue;
                JSObject app = new JSObject();
                app.put("name", info.loadLabel(getContext().getPackageManager()).toString());
                app.put("packageName", info.activityInfo.packageName);
                apps.put(app);
            }
            JSObject out = new JSObject(); out.put("apps", apps); call.resolve(out);
        } catch (Exception e) { call.reject("فهرست برنامه‌های قابل اجرا دریافت نشد: " + e.getMessage(), e); }
    }

    @PluginMethod public void openAppDetails(PluginCall call) {
        String packageName = call.getString("packageName", "").trim();
        if (packageName.isEmpty() || packageName.contains(" ")) { call.reject("شناسه برنامه معتبر نیست."); return; }
        launch(call, new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + packageName)));
    }

    @PluginMethod public void openNotificationSettings(PluginCall call) {
        Intent intent;
        if (Build.VERSION.SDK_INT >= 26) {
            intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
            intent.putExtra(Settings.EXTRA_APP_PACKAGE, getContext().getPackageName());
        } else {
            intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getContext().getPackageName()));
        }
        launch(call, intent);
    }

    @PluginMethod public void requestBatteryOptimizationExemption(PluginCall call) {
        if (Build.VERSION.SDK_INT < 23) {
            JSObject out = new JSObject(); out.put("alreadyAllowed", true); call.resolve(out); return;
        }
        PowerManager power = (PowerManager) getContext().getSystemService(android.content.Context.POWER_SERVICE);
        if (power != null && power.isIgnoringBatteryOptimizations(getContext().getPackageName())) {
            JSObject out = new JSObject(); out.put("alreadyAllowed", true); call.resolve(out); return;
        }
        launch(call, new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getContext().getPackageName())));
    }

    @PluginMethod public void openAccessibilitySettings(PluginCall call) {
        launch(call, new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS));
    }

    @PluginMethod public void captureActiveScreen(PluginCall call) {
        if (Build.VERSION.SDK_INT < 30) { call.reject("گرفتن تصویر صفحه به اندروید ۱۱ یا بالاتر نیاز دارد."); return; }
        EliAccessibilityService service = EliAccessibilityService.getInstance();
        if (service == null) { call.reject("سرویس دسترس‌پذیری ELI فعال نیست."); return; }
        service.captureScreenJpeg((base64, error) -> {
            if (error != null || base64 == null) { call.reject(error == null ? "گرفتن تصویر صفحه ناموفق بود." : error); return; }
            JSObject out = new JSObject();
            out.put("mimeType", "image/jpeg");
            out.put("base64", base64);
            out.put("packageName", service.getActivePackageName());
            call.resolve(out);
        });
    }

    @PluginMethod public void getActiveScreen(PluginCall call) {
        EliAccessibilityService service = EliAccessibilityService.getInstance();
        if (service == null) { call.reject("سرویس دسترس‌پذیری ELI فعال نیست."); return; }
        JSObject out = new JSObject();
        out.put("text", service.getActiveScreenContext());
        out.put("packageName", service.getActivePackageName());
        JSArray elements = new JSArray();
        for (android.os.Bundle item : service.getInteractiveElements()) {
            JSObject element = new JSObject();
            for (String key : item.keySet()) {
                Object value = item.get(key);
                if (value instanceof String) element.put(key, (String) value);
                else if (value instanceof Boolean) element.put(key, (Boolean) value);
                else if (value instanceof Integer) element.put(key, (Integer) value);
                else if (value instanceof Float) element.put(key, (Float) value);
                else if (value instanceof Double) element.put(key, (Double) value);
            }
            elements.put(element);
        }
        out.put("elements", elements);
        call.resolve(out);
    }

    @PluginMethod public void accessibilityCommand(PluginCall call) {
        EliAccessibilityService service = EliAccessibilityService.getInstance();
        if (service == null) { call.reject("ابتدا سرویس دسترس‌پذیری ELI را در تنظیمات اندروید فعال کن."); return; }
        String action = call.getString("action", "");
        boolean ok = false;
        if (action.equals("tapAt")) ok = service.tapAt((float) call.getDouble("x", -1d).doubleValue(), (float) call.getDouble("y", -1d).doubleValue());
        else if (action.equals("back")) ok = service.performGlobalAction(android.accessibilityservice.AccessibilityService.GLOBAL_ACTION_BACK);
        else if (action.equals("home")) ok = service.performGlobalAction(android.accessibilityservice.AccessibilityService.GLOBAL_ACTION_HOME);
        else if (action.equals("recents")) ok = service.performGlobalAction(android.accessibilityservice.AccessibilityService.GLOBAL_ACTION_RECENTS);
        else if (action.equals("clickText")) ok = service.clickText(call.getString("text", ""));
        else if (action.equals("clickElement")) ok = service.clickElementPath(call.getString("path", ""));
        else if (action.equals("setTextElement")) ok = service.setTextElementPath(call.getString("path", ""), call.getString("value", ""));
        else if (action.equals("setProgressElement")) ok = service.setProgressElementPath(call.getString("path", ""), call.getDouble("progress", 0d).floatValue());
        else if (action.equals("setCheckedElement")) ok = service.setCheckedElementPath(call.getString("path", ""), call.getBoolean("checked", false));
        else if (action.equals("answerCall")) ok = service.answerIncomingCall();
        else if (action.equals("rejectCall")) ok = service.rejectIncomingCall();
        else if (action.equals("openProfile")) {
            service.openProfileVerified(call.getString("text", ""), verified -> {
                JSObject out = new JSObject();
                out.put("success", verified);
                out.put("verified", verified);
                if (!verified) out.put("message", "صفحه پروفایل بازشدن خود را تأیید نکرد؛ فرمان موفق گزارش نشد.");
                call.resolve(out);
            });
            return;
        }
        else if (action.equals("setText")) ok = service.setText(call.getString("text", ""), call.getString("value", ""));
        else if (action.equals("scrollDown")) ok = service.scroll(true);
        else if (action.equals("scrollUp")) ok = service.scroll(false);
        else if (action.equals("swipeUp")) ok = service.swipe("up");
        else if (action.equals("swipeDown")) ok = service.swipe("down");
        else if (action.equals("swipeLeft")) ok = service.swipe("left");
        else if (action.equals("swipeRight")) ok = service.swipe("right");
        else if (action.equals("notifications")) ok = service.performGlobalAction(android.accessibilityservice.AccessibilityService.GLOBAL_ACTION_NOTIFICATIONS);
        else if (action.equals("quickSettings")) ok = service.performGlobalAction(android.accessibilityservice.AccessibilityService.GLOBAL_ACTION_QUICK_SETTINGS);
        else if (action.equals("lockScreen")) ok = Build.VERSION.SDK_INT >= 28 && service.performGlobalAction(android.accessibilityservice.AccessibilityService.GLOBAL_ACTION_LOCK_SCREEN);
        else if (action.equals("screenshot")) ok = Build.VERSION.SDK_INT >= 28 && service.performGlobalAction(android.accessibilityservice.AccessibilityService.GLOBAL_ACTION_TAKE_SCREENSHOT);
        JSObject out = new JSObject(); out.put("success", ok); call.resolve(out);
    }
}
