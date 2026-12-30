package com.msm.eli;

import android.accessibilityservice.AccessibilityService;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import android.os.Bundle;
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
        List<AccessibilityNodeInfo> nodes = root.findAccessibilityNodeInfosByText(text);
        if (nodes == null) return false;
        for (AccessibilityNodeInfo node : nodes) {
            AccessibilityNodeInfo current = node;
            while (current != null) {
                if (current.isClickable() && current.isEnabled()) return current.performAction(AccessibilityNodeInfo.ACTION_CLICK);
                current = current.getParent();
            }
        }
        return false;
    }

    public boolean setText(String target, String value) {
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null || target == null) return false;
        List<AccessibilityNodeInfo> nodes = root.findAccessibilityNodeInfosByText(target);
        if (nodes == null) return false;
        for (AccessibilityNodeInfo node : nodes) {
            if (node.isEditable() && node.isEnabled()) {
                Bundle args = new Bundle(); args.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, value == null ? "" : value);
                return node.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args);
            }
        }
        return false;
    }

    public boolean tap(float x, float y, long durationMs) {
        if (android.os.Build.VERSION.SDK_INT < 24) return false;
        android.util.DisplayMetrics metrics = getResources().getDisplayMetrics();
        if (x < 0 || y < 0 || x >= metrics.widthPixels || y >= metrics.heightPixels) return false;
        Path path = new Path(); path.moveTo(x, y);
        GestureDescription.StrokeDescription stroke =
            new GestureDescription.StrokeDescription(path, 0, Math.max(80, Math.min(durationMs, 1200)));
        return dispatchGesture(new GestureDescription.Builder().addStroke(stroke).build(), null, null);
    }

    public boolean clickFocused() {
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return false;
        AccessibilityNodeInfo focused = root.findFocus(AccessibilityNodeInfo.FOCUS_ACCESSIBILITY);
        if (focused == null) focused = root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT);
        if (focused == null) return false;
        AccessibilityNodeInfo current = focused;
        while (current != null) {
            if (current.isClickable() && current.isEnabled())
                return current.performAction(AccessibilityNodeInfo.ACTION_CLICK);
            current = current.getParent();
        }
        return false;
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
