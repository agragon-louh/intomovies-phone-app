package com.intomovies.app;

import android.app.Activity;
import android.graphics.drawable.GradientDrawable;
import android.os.Handler;
import android.os.SystemClock;
import android.view.InputDevice;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.widget.FrameLayout;

/**
 * Remote-control pointer, for Android TV (and a phone used with a D-pad or keyboard).
 * The site isn't built for remote controls, so the remote drives a pointer that taps instead:
 *   arrows      -> move the pointer (hold to speed up)
 *   OK / Enter  -> tap where it points. MainActivity reserves hold OK for TV mode changes.
 *   push past an edge -> scroll the page or a row that way
 * The first arrow press only brings the pointer up. A real touch hides it, and so does
 * about 4 s without a key during a fullscreen video.
 */
final class TvCursor {

    interface TargetProvider { View get(); }

    private final FrameLayout root;
    private final Handler ui;
    private final TargetProvider target;
    private final boolean isTv;
    private final View dot;
    private final float dp;
    private final int size;
    private float x = -1, y = -1;           // in root's coordinates
    private View pressTarget;               // OK is held down on this view
    private long pressDownTime;
    private boolean dragging;               // an edge scroll is running
    private int scrollGen;                  // bumped on hide/cancel to abort pending edgeScroll steps
    private Runnable pendingTapUp;
    private Runnable pendingTapCancel;
    private float dragLastX, dragLastY;
    private long dragDownTime;
    private boolean videoMode;              // a fullscreen video is up: hide when idle
    private IdleHide idle;
    private final Runnable idleCheck = this::idleCheck;

    TvCursor(Activity a, FrameLayout root, Handler ui, boolean isTv, TargetProvider target) {
        this.root = root;
        this.ui = ui;
        this.isTv = isTv;
        this.target = target;
        // Root's padding changes going in and out of fullscreen: keep the dot where taps land.
        root.addOnLayoutChangeListener((v, l, t, r, b, ol, ot, or, ob) -> {
            if (isShown()) ui.post(this::clampAndPlace);
        });
        dp = a.getResources().getDisplayMetrics().density;
        size = (int) (22 * dp);
        dot = new View(a);
        GradientDrawable g = new GradientDrawable();
        g.setShape(GradientDrawable.OVAL);
        g.setColor(0xE6FFFFFF);
        g.setStroke((int) (2 * dp), 0xFF000000);
        dot.setBackground(g);
        dot.setVisibility(View.GONE);
        dot.setZ(24 * dp);
        root.addView(dot, new FrameLayout.LayoutParams(size, size));
    }

    /**
     * True while the pointer itself is injecting touches (an edge scroll or a held OK). Those
     * must never start pull-to-refresh: the drag from Up at the top edge would reload the page.
     */
    boolean isInjecting() { return dragging || pressTarget != null; }

    boolean isShown() { return dot.getVisibility() == View.VISIBLE; }

    void show() {
        if (x < 0) { x = root.getWidth() / 2f; y = root.getHeight() / 2f; }
        clampAndPlace();
        dot.setVisibility(View.VISIBLE);
        armIdle();
    }

    /** During a fullscreen video the pointer hides after IdleHide.TIMEOUT_MS without a key. */
    void setVideoMode(boolean on) {
        videoMode = on;
        ui.removeCallbacks(idleCheck);
        if (on) armIdle();
        else cancelTapCenter();
    }

    private void armIdle() {
        if (!videoMode || !isShown()) return;
        idle = new IdleHide(IdleHide.TIMEOUT_MS, SystemClock.uptimeMillis());
        ui.removeCallbacks(idleCheck);
        ui.postDelayed(idleCheck, IdleHide.TIMEOUT_MS);
    }

    private void idleCheck() {
        if (!videoMode || !isShown() || idle == null) return;
        long left = idle.remaining(SystemClock.uptimeMillis());
        if (left > 0) ui.postDelayed(idleCheck, left);
        else hide();
    }

    void cancelActive() {
        cancelTapCenter();
        cancelScroll();
        cancelPress();
    }

    void cancelTapCenter() {
        if (pendingTapUp == null) return;
        ui.removeCallbacks(pendingTapUp);
        Runnable cancel = pendingTapCancel;
        pendingTapUp = null;
        pendingTapCancel = null;
        cancel.run();
    }

    void hide() {
        ui.removeCallbacks(idleCheck);
        cancelScroll();
        cancelPress();
        dot.setVisibility(View.GONE);
    }

    /** Returns true if the key was used. */
    boolean onKey(KeyEvent e) {
        int k = e.getKeyCode();
        boolean arrow = k == KeyEvent.KEYCODE_DPAD_UP || k == KeyEvent.KEYCODE_DPAD_DOWN
                || k == KeyEvent.KEYCODE_DPAD_LEFT || k == KeyEvent.KEYCODE_DPAD_RIGHT;
        boolean ok = k == KeyEvent.KEYCODE_DPAD_CENTER || k == KeyEvent.KEYCODE_ENTER
                || k == KeyEvent.KEYCODE_NUMPAD_ENTER || k == KeyEvent.KEYCODE_BUTTON_A;
        // On older TV WebViews the first OK after idle must wake the player pointer.
        if (!arrow && !(ok && (isShown() || (isTv && videoMode)))) return false;
        // A full keyboard on a phone or tablet: arrows and Enter are for typing, not the pointer.
        if (!isTv && isFullKeyboard(e)) return false;
        if (idle != null) idle.activity(SystemClock.uptimeMillis());
        if (e.getAction() == KeyEvent.ACTION_DOWN) {
            if (!isShown()) { show(); return true; }
            if (arrow) move(k, e.getRepeatCount());
            else if (e.getRepeatCount() == 0) press();
        } else if (e.getAction() == KeyEvent.ACTION_UP && ok) {
            if (e.isCanceled()) cancelPress();
            else release();
        }
        return true;
    }

    private static boolean isFullKeyboard(KeyEvent e) {
        InputDevice d = e.getDevice();
        return d != null && d.getKeyboardType() == InputDevice.KEYBOARD_TYPE_ALPHABETIC;
    }

    private void move(int k, int repeat) {
        float step = Math.min(10 + repeat * 4, 48) * dp;
        float left = root.getPaddingLeft(), top = root.getPaddingTop();
        float right = root.getWidth() - root.getPaddingRight() - 1;
        float bottom = root.getHeight() - root.getPaddingBottom() - 1;
        switch (k) {
            case KeyEvent.KEYCODE_DPAD_UP:
                if (y <= top) edgeScroll(0, 1); else y -= step;
                break;
            case KeyEvent.KEYCODE_DPAD_DOWN:
                if (y >= bottom) edgeScroll(0, -1); else y += step;
                break;
            case KeyEvent.KEYCODE_DPAD_LEFT:
                if (x <= left) edgeScroll(1, 0); else x -= step;
                break;
            case KeyEvent.KEYCODE_DPAD_RIGHT:
                if (x >= right) edgeScroll(-1, 0); else x += step;
                break;
        }
        clampAndPlace();
        if (pressTarget != null) send(pressTarget, pressDownTime, MotionEvent.ACTION_MOVE, x, y);
    }

    private void clampAndPlace() {
        float left = root.getPaddingLeft(), top = root.getPaddingTop();
        float right = root.getWidth() - root.getPaddingRight() - 1;
        float bottom = root.getHeight() - root.getPaddingBottom() - 1;
        x = Math.max(left, Math.min(right, x));
        y = Math.max(top, Math.min(bottom, y));
        // The dot is laid out inside root's padding; translate it so its centre sits on (x, y).
        dot.setTranslationX(x - size / 2f - dot.getLeft());
        dot.setTranslationY(y - size / 2f - dot.getTop());
    }

    /**
     * A short finger drag in direction (fdx, fdy), so whatever is under it scrolls: the page
     * for up/down, a row of posters for left/right. Ends with a short pause so it doesn't fling.
     */
    private void edgeScroll(int fdx, int fdy) {
        if (dragging || pressTarget != null) return;
        View t = target.get();
        if (t == null) return;
        dragging = true;
        int myGen = ++scrollGen;
        float w = root.getWidth(), h = root.getHeight();
        float sx = fdx == 0 ? x : (fdx < 0 ? w * 0.75f : w * 0.25f);
        float sy = fdy == 0 ? y : (fdy < 0 ? h * 0.7f : h * 0.3f);
        float dist = (fdx != 0 ? w : h) * 0.35f;
        long down = SystemClock.uptimeMillis();
        dragDownTime = down;
        dragLastX = sx;
        dragLastY = sy;
        send(t, down, MotionEvent.ACTION_DOWN, sx, sy);
        int steps = 8;
        for (int i = 1; i <= steps; i++) {
            float f = i / (float) steps;
            ui.postDelayed(() -> {
                if (myGen != scrollGen) return;
                dragLastX = sx + fdx * dist * f;
                dragLastY = sy + fdy * dist * f;
                send(t, down, MotionEvent.ACTION_MOVE, dragLastX, dragLastY);
            }, i * 25L);
        }
        ui.postDelayed(() -> {
            if (myGen != scrollGen) return;
            send(t, down, MotionEvent.ACTION_UP, sx + fdx * dist, sy + fdy * dist);
            dragging = false;
        }, steps * 25L + 80);
    }

    private void cancelScroll() {
        scrollGen++;
        if (dragging) {
            View t = target.get();
            if (t != null) send(t, dragDownTime, MotionEvent.ACTION_CANCEL, dragLastX, dragLastY);
            dragging = false;
        }
    }

    /** One tap in the middle of the screen (starts a player the highlight just put fullscreen). */
    void tapCenter() {
        View t = target.get();
        if (!videoMode || t == null || !t.isAttachedToWindow()) return;
        cancelTapCenter();
        float cx = root.getWidth() / 2f, cy = root.getHeight() / 2f;
        long down = SystemClock.uptimeMillis();
        pendingTapCancel = () -> send(t, down, MotionEvent.ACTION_CANCEL, cx, cy);
        pendingTapUp = () -> {
            pendingTapUp = null;
            pendingTapCancel = null;
            if (t.isAttachedToWindow()) {
                send(t, down, MotionEvent.ACTION_UP, cx, cy);
            }
        };
        ui.postDelayed(pendingTapUp, 60);
        send(t, down, MotionEvent.ACTION_DOWN, cx, cy);
    }

    /** TV OK was released before the mode-switch timeout. */
    void tap() {
        if (!isShown()) { show(); return; }
        armIdle();
        press();
        release();
    }

    private void press() {
        View t = target.get();
        if (t == null || dragging) return;
        pressTarget = t;
        pressDownTime = SystemClock.uptimeMillis();
        dot.setScaleX(0.75f);
        dot.setScaleY(0.75f);
        send(t, pressDownTime, MotionEvent.ACTION_DOWN, x, y);
    }

    private void release() {
        if (pressTarget == null) return;
        dot.setScaleX(1f);
        dot.setScaleY(1f);
        send(pressTarget, pressDownTime, MotionEvent.ACTION_UP, x, y);
        pressTarget = null;
    }

    private void cancelPress() {
        if (pressTarget == null) return;
        dot.setScaleX(1f);
        dot.setScaleY(1f);
        send(pressTarget, pressDownTime, MotionEvent.ACTION_CANCEL, x, y);
        pressTarget = null;
    }

    /** A touch on view t at (rx, ry) in root's coordinates. */
    private void send(View t, long downTime, int action, float rx, float ry) {
        int[] r = new int[2], v = new int[2];
        root.getLocationOnScreen(r);
        t.getLocationOnScreen(v);
        MotionEvent ev = MotionEvent.obtain(downTime, SystemClock.uptimeMillis(), action,
                rx + r[0] - v[0], ry + r[1] - v[1], 0);
        ev.setSource(InputDevice.SOURCE_TOUCHSCREEN);
        t.dispatchTouchEvent(ev);
        ev.recycle();
    }
}
