package com.msm.eli;

import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import android.app.Notification;
import android.os.Bundle;
import android.content.SharedPreferences;
import org.json.JSONArray;
import org.json.JSONObject;

public class EliNotificationListener extends NotificationListenerService {
    private static final String STORE = "eli_notification_store";
    private static final String KEY = "items";
    private static final int MAX_ITEMS = 30;

    @Override public void onNotificationPosted(StatusBarNotification sbn) {
        if (sbn == null || sbn.getNotification() == null) return;
        try {
            Bundle extras = sbn.getNotification().extras;
            if (extras == null) return;
            CharSequence titleValue = extras.getCharSequence(Notification.EXTRA_TITLE);
            CharSequence textValue = extras.getCharSequence(Notification.EXTRA_BIG_TEXT);
            if (textValue == null) textValue = extras.getCharSequence(Notification.EXTRA_TEXT);
            String title = titleValue == null ? "" : titleValue.toString().trim();
            String body = textValue == null ? "" : textValue.toString().trim();
            if (title.isEmpty() && body.isEmpty()) return;
            JSONObject item = new JSONObject();
            item.put("packageName", sbn.getPackageName() == null ? "" : sbn.getPackageName());
            item.put("title", title.substring(0, Math.min(180, title.length())));
            item.put("text", body.substring(0, Math.min(600, body.length())));
            item.put("postedAt", sbn.getPostTime());
            SharedPreferences prefs = getSharedPreferences(STORE, MODE_PRIVATE);
            JSONArray old = new JSONArray(prefs.getString(KEY, "[]"));
            JSONArray next = new JSONArray();
            int start = Math.max(0, old.length() - (MAX_ITEMS - 1));
            for (int i = start; i < old.length(); i++) next.put(old.getJSONObject(i));
            next.put(item);
            prefs.edit().putString(KEY, next.toString()).apply();
        } catch (Exception ignored) {
            // Notification capture is best-effort; never interrupt the source app.
        }
    }
}