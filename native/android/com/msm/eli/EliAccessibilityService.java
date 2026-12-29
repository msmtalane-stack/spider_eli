package com.msm.eli;

import android.accessibilityservice.AccessibilityService;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import android.os.Bundle;
import java.util.List;

public class EliAccessibilityService extends AccessibilityService {
    private static EliAccessibilityService instance;
    public static EliAccessibilityService getInstance() { return instance; }
    @Override public void onServiceConnected() { super.onServiceConnected(); instance = this; }
    @Override public void onAccessibilityEvent(AccessibilityEvent event) {
        if (event == null) return;
        // Never type automatically on app launch: only consume text after a fresh
        // explicit "type" command and only when an editable field is focused.
        String pending = getSharedPreferences("eli_wake_word", MODE_PRIVATE).getString("pending_text_to_type", "");
        if (pending == null || pending.trim().isEmpty()) return;
        if (event.getEventType() != AccessibilityEvent.TYPE_VIEW_FOCUSED
            && event.getEventType() != AccessibilityEvent.TYPE_WINDOW_CONTENT_CHANGED) return;
        if (typeIntoFocusedField(pending)) {
            getSharedPreferences("eli_wake_word", MODE_PRIVATE).edit().remove("pending_text_to_type").apply();
        }
    }
    @Override public void onInterrupt() {}
    @Override public void onDestroy() { if (instance == this) instance = null; super.onDestroy(); }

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


    public boolean typeIntoFocusedField(String value) {
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return false;
        AccessibilityNodeInfo focused = root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT);
        if (focused == null || !focused.isEditable() || !focused.isEnabled()) return false;
        Bundle args = new Bundle();
        args.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, value == null ? "" : value);
        return focused.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args);
    }

    public boolean scroll(boolean down) {
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return false;
        return root.performAction(down ? AccessibilityNodeInfo.ACTION_SCROLL_FORWARD : AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD);
    }
}
