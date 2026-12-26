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

    public String readVisibleText() {
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return "";
        StringBuilder output = new StringBuilder();
        collectVisibleText(root, output, 0);
        return output.toString().trim();
    }

    private void collectVisibleText(AccessibilityNodeInfo node, StringBuilder output, int depth) {
        if (node == null || node.isPassword() || depth > 16 || output.length() >= 10000) return;
        CharSequence text = node.getText();
        CharSequence description = node.getContentDescription();
        appendVisibleValue(output, text);
        appendVisibleValue(output, description);
        for (int i = 0; i < node.getChildCount() && output.length() < 10000; i++) {
            collectVisibleText(node.getChild(i), output, depth + 1);
        }
    }

    private void appendVisibleValue(StringBuilder output, CharSequence value) {
        if (value == null) return;
        String clean = value.toString().replaceAll("\\s+", " ").trim();
        if (clean.isEmpty() || clean.length() > 1000) return;
        String existing = output.toString();
        if (existing.contains(clean)) return;
        if (output.length() > 0) output.append("\\n");
        output.append(clean);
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

    public boolean scroll(boolean down) {
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return false;
        return root.performAction(down ? AccessibilityNodeInfo.ACTION_SCROLL_FORWARD : AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD);
    }
}
