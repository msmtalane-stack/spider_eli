package com.msm.eli;

import android.accessibilityservice.AccessibilityService;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.graphics.Rect;
import android.graphics.Path;
import android.accessibilityservice.GestureDescription;
import java.util.List;

public class EliAccessibilityService extends AccessibilityService {
    private static EliAccessibilityService instance;
    public static EliAccessibilityService getInstance() { return instance; }
    @Override public void onServiceConnected() { super.onServiceConnected(); instance = this; }
    @Override public void onAccessibilityEvent(AccessibilityEvent event) {}
    @Override public void onInterrupt() {}
    @Override public void onDestroy() { if (instance == this) instance = null; super.onDestroy(); }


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

    /** Opens a visible person's profile from a result/chat row without guessing coordinates. */
    public boolean openProfile(String target) {
        if (target == null || target.trim().isEmpty()) return false;
        final String wanted = target.trim();
        if (!clickText(wanted)) return false;
        new Handler(Looper.getMainLooper()).postDelayed(() -> {
            String context = getActiveScreenContext().toLowerCase(java.util.Locale.ROOT);
            boolean profileDetails = context.contains("نام کاربری") || context.contains("شماره تلفن")
                || context.contains("اطلاعات کاربر") || context.contains("shared media")
                || context.contains("username") || context.contains("phone") || context.contains("bio");
            if (!profileDetails && context.contains(wanted.toLowerCase(java.util.Locale.ROOT))) {
                // In Telegram-like apps the first tap opens the conversation and the
                // second tap on its exact header opens the person's profile.
                clickText(wanted);
            }
        }, 650L);
        return true;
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
        return root.performAction(down ? AccessibilityNodeInfo.ACTION_SCROLL_FORWARD : AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD);
    }
}
