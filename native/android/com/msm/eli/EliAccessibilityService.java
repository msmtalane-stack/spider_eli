package com.msm.eli;

import android.accessibilityservice.AccessibilityService;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import android.os.Bundle;
import android.graphics.Rect;
import org.json.JSONArray;
import org.json.JSONObject;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * User-invoked accessibility bridge for inspecting and operating the active app.
 * It never submits forms or activates destructive controls on its own.
 */
public class EliAccessibilityService extends AccessibilityService {
    private static final int MAX_SNAPSHOT_NODES = 180;
    private static EliAccessibilityService instance;

    public static EliAccessibilityService getInstance() { return instance; }

    @Override public void onServiceConnected() {
        super.onServiceConnected();
        instance = this;
    }

    @Override public void onAccessibilityEvent(AccessibilityEvent event) {
        if (event == null) return;
        // Pending text exists only after an explicit user voice command.
        // Wait for a real focused/content-changed event and never press Send.
        String pending = getSharedPreferences("eli_wake_word", MODE_PRIVATE)
            .getString("pending_text_to_type", "");
        if (pending == null || pending.trim().isEmpty()) return;
        if (event.getEventType() != AccessibilityEvent.TYPE_VIEW_FOCUSED
            && event.getEventType() != AccessibilityEvent.TYPE_WINDOW_CONTENT_CHANGED) return;
        if (typeIntoFocusedField(pending)) {
            getSharedPreferences("eli_wake_word", MODE_PRIVATE).edit()
                .remove("pending_text_to_type").apply();
        }
    }

    @Override public void onInterrupt() {}
    @Override public void onDestroy() {
        if (instance == this) instance = null;
        super.onDestroy();
    }

    private static String clean(String value) {
        return value == null ? "" : value.toLowerCase(Locale.ROOT)
            .replace('ي', 'ی').replace('ك', 'ک').trim();
    }

    private boolean matches(AccessibilityNodeInfo node, String target) {
        if (node == null || target == null || target.trim().isEmpty()) return false;
        String q = clean(target);
        CharSequence text = node.getText();
        CharSequence desc = node.getContentDescription();
        String viewId = node.getViewIdResourceName();
        return (text != null && clean(text.toString()).contains(q))
            || (desc != null && clean(desc.toString()).contains(q))
            || (viewId != null && clean(viewId).contains(q));
    }

    private AccessibilityNodeInfo findNode(AccessibilityNodeInfo node, String target, boolean editableOnly) {
        if (node == null) return null;
        if ((!editableOnly || node.isEditable()) && node.isEnabled() && matches(node, target)) return node;
        for (int i = 0; i < node.getChildCount(); i++) {
            AccessibilityNodeInfo found = findNode(node.getChild(i), target, editableOnly);
            if (found != null) return found;
        }
        return null;
    }

    private boolean clickNodeOrParent(AccessibilityNodeInfo node) {
        AccessibilityNodeInfo current = node;
        for (int depth = 0; current != null && depth < 12; depth++) {
            if (current.isClickable() && current.isEnabled()) {
                return current.performAction(AccessibilityNodeInfo.ACTION_CLICK);
            }
            current = current.getParent();
        }
        return false;
    }

    /** Click a visible control by its spoken label, text, content description or view id. */
    public boolean clickTarget(String target) {
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return false;
        AccessibilityNodeInfo node = findNode(root, target, false);
        return node != null && clickNodeOrParent(node);
    }

    /** Legacy alias retained for existing callers. */
    public boolean clickText(String text) { return clickTarget(text); }

    /** Set text only in an explicitly named editable field. This never submits it. */
    public boolean setText(String target, String value) {
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return false;
        AccessibilityNodeInfo node = findNode(root, target, true);
        return setNodeText(node, value);
    }

    private boolean setNodeText(AccessibilityNodeInfo node, String value) {
        if (node == null || !node.isEditable() || !node.isEnabled()) return false;
        Bundle args = new Bundle();
        args.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE,
            value == null ? "" : value);
        return node.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args);
    }

    public boolean typeIntoFocusedField(String value) {
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return false;
        AccessibilityNodeInfo focused = root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT);
        return setNodeText(focused, value);
    }

    /** Find a scrollable descendant, preferring the first visible scroll container. */
    private AccessibilityNodeInfo findScrollableDescendant(AccessibilityNodeInfo node, int depth) {
        if (node == null || depth > 18) return null;
        if (node.isScrollable() && node.isEnabled()) return node;
        for (int i = 0; i < node.getChildCount(); i++) {
            AccessibilityNodeInfo found = findScrollableDescendant(node.getChild(i), depth + 1);
            if (found != null) return found;
        }
        return null;
    }

    /** Scroll a named region, its nearest scrollable ancestor, or a scrollable descendant. */
    public boolean scroll(boolean down, String target) {
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return false;
        int action = down ? AccessibilityNodeInfo.ACTION_SCROLL_FORWARD
            : AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD;
        boolean namedTarget = target != null && !target.trim().isEmpty();
        AccessibilityNodeInfo node = namedTarget ? findNode(root, target, false) : root;
        if (node == null) return false;

        AccessibilityNodeInfo current = node;
        for (int depth = 0; current != null && depth < 18; depth++) {
            if (current.isScrollable() && current.isEnabled() && current.performAction(action)) return true;
            current = current.getParent();
        }

        AccessibilityNodeInfo scrollable = findScrollableDescendant(node, 0);
        if (scrollable != null && scrollable.performAction(action)) return true;
        if (node != root) {
            scrollable = findScrollableDescendant(root, 0);
            if (scrollable != null && scrollable.performAction(action)) return true;
        }
        return root.performAction(action);
    }

    public boolean scroll(boolean down) { return scroll(down, ""); }

    public boolean goBack() { return performGlobalAction(GLOBAL_ACTION_BACK); }
    public boolean goHome() { return performGlobalAction(GLOBAL_ACTION_HOME); }

    /**
     * Return a bounded, on-demand description of the current UI.
     * Password and editable-field contents are deliberately omitted.
     */
    public JSONObject getActiveWindowSummary() {
        JSONObject result = new JSONObject();
        AccessibilityNodeInfo root = getRootInActiveWindow();
        try {
            result.put("available", root != null);
            if (root == null) return result;
            result.put("packageName", root.getPackageName() == null ? "" : root.getPackageName().toString());
            JSONArray nodes = new JSONArray();
            int[] count = new int[] { 0 };
            appendNodeSummary(root, nodes, count, 0);
            result.put("nodes", nodes);
            result.put("truncated", count[0] >= MAX_SNAPSHOT_NODES);
            result.put("nodeCount", count[0]);
        } catch (Exception ignored) {}
        return result;
    }

    private void appendNodeSummary(AccessibilityNodeInfo node, JSONArray output, int[] count, int depth) {
        if (node == null || count[0] >= MAX_SNAPSHOT_NODES || depth > 18) return;
        count[0]++;
        try {
            JSONObject item = new JSONObject();
            CharSequence text = node.getText();
            CharSequence description = node.getContentDescription();
            item.put("text", node.isPassword() || node.isEditable() || text == null ? "" : text.toString());
            item.put("description", description == null ? "" : description.toString());
            item.put("className", node.getClassName() == null ? "" : node.getClassName().toString());
            item.put("viewId", node.getViewIdResourceName() == null ? "" : node.getViewIdResourceName());
            item.put("clickable", node.isClickable());
            item.put("scrollable", node.isScrollable());
            item.put("editable", node.isEditable());
            item.put("enabled", node.isEnabled());
            item.put("password", node.isPassword());
            item.put("depth", depth);
            Rect bounds = new Rect();
            node.getBoundsInScreen(bounds);
            item.put("bounds", bounds.left + "," + bounds.top + "," + bounds.right + "," + bounds.bottom);
            output.put(item);
        } catch (Exception ignored) {}
        for (int i = 0; i < node.getChildCount() && count[0] < MAX_SNAPSHOT_NODES; i++) {
            appendNodeSummary(node.getChild(i), output, count, depth + 1);
        }
    }
}
