package com.msm.eli;

import android.accessibilityservice.AccessibilityService;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.graphics.Rect;
import android.graphics.Path;
import android.graphics.Bitmap;
import android.hardware.HardwareBuffer;
import java.io.ByteArrayOutputStream;
import java.util.concurrent.Executor;
import java.util.concurrent.Executors;
import android.accessibilityservice.GestureDescription;
import java.util.List;

public class EliAccessibilityService extends AccessibilityService {
    private static EliAccessibilityService instance;
    private static final Executor SCREENSHOT_EXECUTOR = Executors.newSingleThreadExecutor();
    public static EliAccessibilityService getInstance() { return instance; }
    @Override public void onServiceConnected() { super.onServiceConnected(); instance = this; }
    @Override public void onAccessibilityEvent(AccessibilityEvent event) {}
    @Override public void onInterrupt() {}
    @Override public void onDestroy() { if (instance == this) instance = null; super.onDestroy(); }


    public interface ScreenshotCallback { void onComplete(String base64, String error); }
    public void captureScreenJpeg(ScreenshotCallback callback) {
        if (android.os.Build.VERSION.SDK_INT < 30) { callback.onComplete(null, "برای دریافت تصویر صفحه، اندروید ۱۱ یا بالاتر لازم است."); return; }
        takeScreenshot(android.view.Display.DEFAULT_DISPLAY, SCREENSHOT_EXECUTOR, new TakeScreenshotCallback() {
            @Override public void onSuccess(ScreenshotResult result) {
                Bitmap bitmap = null;
                HardwareBuffer buffer = null;
                try {
                    buffer = result.getHardwareBuffer();
                    if (buffer == null) { callback.onComplete(null, "تصویر صفحه در دسترس نیست."); return; }
                    bitmap = Bitmap.wrapHardwareBuffer(buffer, result.getColorSpace());
                    if (bitmap == null) { callback.onComplete(null, "تبدیل تصویر صفحه ناموفق بود."); return; }
                    Bitmap copy = bitmap.copy(Bitmap.Config.ARGB_8888, false);
                    ByteArrayOutputStream output = new ByteArrayOutputStream();
                    copy.compress(Bitmap.CompressFormat.JPEG, 72, output);
                    callback.onComplete(android.util.Base64.encodeToString(output.toByteArray(), android.util.Base64.NO_WRAP), null);
                    copy.recycle();
                } catch (Exception error) { callback.onComplete(null, error.getMessage()); }
                finally { if (bitmap != null) bitmap.recycle(); if (buffer != null) buffer.close(); }
            }
            @Override public void onFailure(int errorCode) { callback.onComplete(null, "اندروید گرفتن تصویر صفحه را نپذیرفت؛ کد " + errorCode); }
        });
    }

    public String getActiveScreenContext() {
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return "";
        StringBuilder out = new StringBuilder();
        collectVisibleText(root, out, 0);
        return out.toString();
    }

    private void collectVisibleText(AccessibilityNodeInfo node, StringBuilder out, int depth) {
        if (node == null || depth > 18 || out.length() > 7000) return;
        CharSequence text = node.getText();
        CharSequence description = node.getContentDescription();
        String value = text != null ? text.toString().trim() : "";
        if (!value.isEmpty() && out.indexOf(value) < 0) out.append(value).append(" | ");
        String desc = description != null ? description.toString().trim() : "";
        if (!desc.isEmpty() && out.indexOf(desc) < 0) out.append(desc).append(" | ");
        for (int i = 0; i < node.getChildCount(); i++) {
            AccessibilityNodeInfo child = node.getChild(i);
            if (child != null) collectVisibleText(child, out, depth + 1);
        }
    }

    public java.util.List<android.os.Bundle> getInteractiveElements() {
        java.util.List<android.os.Bundle> result = new java.util.ArrayList<>();
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return result;
        collectInteractive(root, result, 0, "0");
        return result;
    }

    private void collectInteractive(AccessibilityNodeInfo node, java.util.List<android.os.Bundle> out, int depth, String path) {
        if (node == null || depth > 24 || out.size() >= 180) return;
        CharSequence text = node.getText();
        CharSequence desc = node.getContentDescription();
        boolean useful = node.isClickable() || node.isEditable() || node.isCheckable() || node.isScrollable() || node.getRangeInfo() != null;
        String label = text == null ? "" : text.toString().trim();
        String description = desc == null ? "" : desc.toString().trim();
        if (useful || !label.isEmpty() || !description.isEmpty()) {
            Rect bounds = new Rect();
            node.getBoundsInScreen(bounds);
            android.os.Bundle item = new android.os.Bundle();
            item.putString("path", path);
            item.putString("text", label);
            item.putString("description", description);
            CharSequence hint = android.os.Build.VERSION.SDK_INT >= 26 ? node.getHintText() : null;
            item.putString("hintText", hint == null ? "" : hint.toString());
            String viewId = node.getViewIdResourceName();
            item.putString("viewId", viewId == null ? "" : viewId);
            item.putString("className", node.getClassName() == null ? "" : node.getClassName().toString());
            item.putBoolean("clickable", node.isClickable());
            item.putBoolean("editable", node.isEditable());
            item.putBoolean("checkable", node.isCheckable());
            item.putBoolean("checked", node.isChecked());
            item.putBoolean("scrollable", node.isScrollable());
            item.putBoolean("enabled", node.isEnabled());
            AccessibilityNodeInfo.RangeInfo range = node.getRangeInfo();
            if (range != null) {
                item.putFloat("rangeMin", range.getMin());
                item.putFloat("rangeMax", range.getMax());
                item.putFloat("rangeCurrent", range.getCurrent());
            }
            item.putInt("left", bounds.left);
            item.putInt("top", bounds.top);
            item.putInt("right", bounds.right);
            item.putInt("bottom", bounds.bottom);
            out.add(item);
        }
        for (int i = 0; i < node.getChildCount(); i++) {
            AccessibilityNodeInfo child = node.getChild(i);
            if (child != null) collectInteractive(child, out, depth + 1, path + "." + i);
        }
    }

    public boolean clickElementPath(String path) {
        if (path == null || !path.matches("0(?:\\\\.[0-9]+){0,24}")) return false;
        String[] parts = path.split("\\\\.");
        AccessibilityNodeInfo node = getRootInActiveWindow();
        if (node == null) return false;
        for (int i = 1; i < parts.length; i++) {
            int index;
            try { index = Integer.parseInt(parts[i]); } catch (NumberFormatException e) { return false; }
            if (index < 0 || index >= node.getChildCount()) return false;
            node = node.getChild(index);
            if (node == null) return false;
        }
        if (!node.isEnabled()) return false;
        if (node.isClickable()) return node.performAction(AccessibilityNodeInfo.ACTION_CLICK);
        return clickNearestEnabledAncestor(node);
    }

    public boolean setProgressElementPath(String path, float progress) {
        AccessibilityNodeInfo node = resolvePath(path);
        if (node == null || !node.isEnabled()) return false;
        AccessibilityNodeInfo.RangeInfo range = node.getRangeInfo();
        if (range == null) return false;
        float value = range.getMin() + (Math.max(0f, Math.min(100f, progress)) / 100f) * (range.getMax() - range.getMin());
        Bundle args = new Bundle();
        args.putFloat(AccessibilityNodeInfo.ACTION_ARGUMENT_PROGRESS_VALUE, value);
        return node.performAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_SET_PROGRESS.getId(), args);
    }

    public boolean setCheckedElementPath(String path, boolean desired) {
        AccessibilityNodeInfo node = resolvePath(path);
        if (node == null || !node.isEnabled() || !node.isCheckable()) return false;
        if (node.isChecked() == desired) return true;
        if (!node.isClickable()) return false;
        return node.performAction(AccessibilityNodeInfo.ACTION_CLICK);
    }

    private AccessibilityNodeInfo resolvePath(String path) {
        if (path == null || !path.matches("0(?:\\\\.[0-9]+){0,24}")) return null;
        String[] parts = path.split("\\\\.");
        AccessibilityNodeInfo node = getRootInActiveWindow();
        if (node == null) return null;
        for (int i = 1; i < parts.length; i++) {
            int index;
            try { index = Integer.parseInt(parts[i]); } catch (NumberFormatException e) { return null; }
            if (index < 0 || index >= node.getChildCount()) return null;
            node = node.getChild(index);
            if (node == null) return null;
        }
        return node;
    }

    public boolean setTextElementPath(String path, String value) {
        if (path == null || !path.matches("0(?:\\\\.[0-9]+){0,24}")) return false;
        String[] parts = path.split("\\\\.");
        AccessibilityNodeInfo node = getRootInActiveWindow();
        if (node == null) return false;
        for (int i = 1; i < parts.length; i++) {
            int index;
            try { index = Integer.parseInt(parts[i]); } catch (NumberFormatException e) { return false; }
            if (index < 0 || index >= node.getChildCount()) return false;
            node = node.getChild(index);
            if (node == null) return false;
        }
        if (!node.isEditable() || !node.isEnabled()) return false;
        Bundle args = new Bundle();
        args.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, value == null ? "" : value);
        return node.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args);
    }

    public String getActivePackageName() {
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null || root.getPackageName() == null) return "";
        return root.getPackageName().toString();
    }

    public boolean clickFirstAvailable(String... labels) {
        for (String label : labels) {
            if (clickText(label)) return true;
        }
        return false;
    }

    public boolean clickText(String text) {
        if (text == null || text.trim().isEmpty()) return false;
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return false;
        List<AccessibilityNodeInfo> nodes = root.findAccessibilityNodeInfosByText(text.trim());
        if (nodes == null || nodes.isEmpty()) return false;
        List<AccessibilityNodeInfo> exact = new java.util.ArrayList<>();
        for (AccessibilityNodeInfo node : nodes) {
            if (node == null) continue;
            CharSequence label = node.getText();
            CharSequence description = node.getContentDescription();
            String wanted = text.trim();
            if ((label != null && wanted.equalsIgnoreCase(label.toString().trim())) ||
                (description != null && wanted.equalsIgnoreCase(description.toString().trim()))) {
                exact.add(node);
            }
        }
        if (exact.size() == 1) return clickNearestEnabledAncestor(exact.get(0));
        if (exact.size() > 1 || nodes.size() != 1) return false;
        return clickNearestEnabledAncestor(nodes.get(0));
    }

    public interface ProfileCallback { void onComplete(boolean verified); }

    /** Opens a visible person's profile and reports success only after the profile surface is observed. */
    public void openProfileVerified(String target, ProfileCallback callback) {
        if (target == null || target.trim().isEmpty()) { callback.onComplete(false); return; }
        final String wanted = target.trim();
        if (!clickText(wanted)) { callback.onComplete(false); return; }
        Handler handler = new Handler(Looper.getMainLooper());
        handler.postDelayed(() -> {
            if (isProfileSurface()) { callback.onComplete(true); return; }
            String context = getActiveScreenContext().toLowerCase(java.util.Locale.ROOT);
            if (!context.contains(wanted.toLowerCase(java.util.Locale.ROOT)) || !clickText(wanted)) {
                callback.onComplete(false);
                return;
            }
            // In Telegram-like apps, the first tap opens the conversation and the
            // second tap on its visible header opens the profile.
            handler.postDelayed(() -> callback.onComplete(isProfileSurface()), 750L);
        }, 650L);
    }

    private boolean isProfileSurface() {
        String context = getActiveScreenContext().toLowerCase(java.util.Locale.ROOT);
        String[] strongMarkers = {
            "نام کاربری", "شماره تلفن", "اطلاعات کاربر", "اطلاعات تماس",
            "username", "phone number", "shared media", "last seen", "bio", "about"
        };
        for (String marker : strongMarkers) if (context.contains(marker)) return true;
        return false;
    }

    /** Compatibility entry point; callers needing a verified result should use openProfileVerified. */
    public boolean openProfile(String target) {
        return target != null && !target.trim().isEmpty() && clickText(target.trim());
    }

    private boolean isIncomingCallUi() {
        String pkg = getActivePackageName();
        return pkg.equals("com.android.incallui") || pkg.equals("com.android.phone")
            || pkg.equals("com.google.android.dialer") || pkg.equals("com.miui.incallui")
            || pkg.startsWith("com.samsung.android.incallui");
    }

    public boolean answerIncomingCall() {
        if (!isIncomingCallUi()) return false;
        return clickFirstAvailable("پاسخ", "پاسخ دادن", "جواب", "قبول", "Answer", "Accept");
    }

    public boolean rejectIncomingCall() {
        if (!isIncomingCallUi()) return false;
        return clickFirstAvailable("رد", "رد تماس", "رد کردن", "قطع", "Decline", "Reject");
    }

    private boolean clickNearestEnabledAncestor(AccessibilityNodeInfo node) {
        AccessibilityNodeInfo current = node;
        int depth = 0;
        while (current != null && depth++ < 12) {
            if (current.isClickable() && current.isEnabled()) {
                return current.performAction(AccessibilityNodeInfo.ACTION_CLICK);
            }
            current = current.getParent();
        }
        return false;
    }

    public boolean setText(String target, String value) {
        if (target == null || target.trim().isEmpty()) return false;
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return false;
        List<AccessibilityNodeInfo> nodes = root.findAccessibilityNodeInfosByText(target.trim());
        if (nodes == null || nodes.isEmpty()) return false;
        List<AccessibilityNodeInfo> editable = new java.util.ArrayList<>();
        for (AccessibilityNodeInfo node : nodes) {
            if (node != null && node.isEditable() && node.isEnabled()) editable.add(node);
        }
        // Never type into the first of several matching fields; ambiguity must stop the action.
        if (editable.size() != 1) return false;
        Bundle args = new Bundle();
        args.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, value == null ? "" : value);
        return editable.get(0).performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args);
    }

    public boolean tapAt(float x, float y) {
        if (android.os.Build.VERSION.SDK_INT < 24) return false;
        android.util.DisplayMetrics metrics = getResources().getDisplayMetrics();
        if (x < 0 || y < 0 || x >= metrics.widthPixels || y >= metrics.heightPixels) return false;
        Path path = new Path(); path.moveTo(x, y);
        GestureDescription.StrokeDescription stroke = new GestureDescription.StrokeDescription(path, 0, 80);
        return dispatchGesture(new GestureDescription.Builder().addStroke(stroke).build(), null, null);
    }

    public boolean swipe(String direction) {
        if (android.os.Build.VERSION.SDK_INT < 24) return false;
        Path path = new Path();
        android.util.DisplayMetrics metrics = getResources().getDisplayMetrics();
        float x = metrics.widthPixels / 2f, y = metrics.heightPixels / 2f;
        float dx = Math.min(metrics.widthPixels * 0.32f, 420f);
        float dy = Math.min(metrics.heightPixels * 0.28f, 620f);
        if ("up".equals(direction)) { path.moveTo(x, y + dy); path.lineTo(x, y - dy); }
        else if ("down".equals(direction)) { path.moveTo(x, y - dy); path.lineTo(x, y + dy); }
        else if ("left".equals(direction)) { path.moveTo(x + dx, y); path.lineTo(x - dx, y); }
        else if ("right".equals(direction)) { path.moveTo(x - dx, y); path.lineTo(x + dx, y); }
        else return false;
        GestureDescription.StrokeDescription stroke =
            new GestureDescription.StrokeDescription(path, 0, 350);
        return dispatchGesture(new GestureDescription.Builder().addStroke(stroke).build(), null, null);
    }

    public boolean scroll(boolean down) {
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return false;
        java.util.List<AccessibilityNodeInfo> candidates = new java.util.ArrayList<>();
        collectScrollableNodes(root, candidates, 0);
        // Prefer the largest visible scroll container (feed, chat, or list).
        java.util.Collections.sort(candidates, (a, b) -> Integer.compare(visibleArea(b), visibleArea(a)));
        int action = down ? AccessibilityNodeInfo.AccessibilityAction.ACTION_SCROLL_FORWARD.getId()
                          : AccessibilityNodeInfo.AccessibilityAction.ACTION_SCROLL_BACKWARD.getId();
        for (AccessibilityNodeInfo node : candidates) {
            if (node.isEnabled() && node.performAction(action)) return true;
        }
        // Custom feeds sometimes expose no accessibility scroll action.
        return swipe(down ? "up" : "down");
    }

    private void collectScrollableNodes(AccessibilityNodeInfo node, java.util.List<AccessibilityNodeInfo> out, int depth) {
        if (node == null || depth > 24 || out.size() >= 120) return;
        if (node.isVisibleToUser() && node.isScrollable()) out.add(node);
        for (int i = 0; i < node.getChildCount(); i++) {
            AccessibilityNodeInfo child = node.getChild(i);
            if (child != null) collectScrollableNodes(child, out, depth + 1);
        }
    }

    private int visibleArea(AccessibilityNodeInfo node) {
        Rect bounds = new Rect();
        node.getBoundsInScreen(bounds);
        return Math.max(0, bounds.width()) * Math.max(0, bounds.height());
    }
}
