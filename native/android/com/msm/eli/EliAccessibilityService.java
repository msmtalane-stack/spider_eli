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
    @Override public void onAccessibilityEvent(AccessibilityEvent event) {}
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

    public boolean scroll(boolean down) {
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return false;
        return root.performAction(down ? AccessibilityNodeInfo.ACTION_SCROLL_FORWARD : AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD);
    }

    public String readVisibleText() {
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return "";
        StringBuilder text = new StringBuilder();
        appendVisibleText(root, text, 0);
        String value = text.toString().trim();
        return value.length() > 4000 ? value.substring(0, 4000) : value;
    }

    private void appendVisibleText(AccessibilityNodeInfo node, StringBuilder out, int depth) {
        if (node == null || depth > 40 || out.length() >= 4000) return;
        if (node.isPassword()) return;
        CharSequence label = node.getText();
        if (label == null || label.length() == 0) label = node.getContentDescription();
        if (label != null && label.length() > 0) {
            String value = label.toString().trim();
            if (!value.isEmpty() && !out.toString().contains(value)) {
                if (out.length() > 0) out.append("\\n");
                out.append(value);
            }
        }
        for (int i = 0; i < node.getChildCount() && out.length() < 4000; i++) {
            appendVisibleText(node.getChild(i), out, depth + 1);
        }
    }
}
