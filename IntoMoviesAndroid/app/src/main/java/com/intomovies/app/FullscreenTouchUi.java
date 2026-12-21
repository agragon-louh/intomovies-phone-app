package com.intomovies.app;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.SharedPreferences;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Rect;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.media.AudioManager;
import android.os.Build;
import android.os.Handler;
import android.os.SystemClock;
import android.provider.Settings;
import android.text.Layout;
import android.text.SpannableString;
import android.text.Spanned;
import android.text.style.StyleSpan;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.view.accessibility.AccessibilityManager;
import android.widget.FrameLayout;
import android.widget.ImageButton;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import java.util.function.Consumer;

/**
 * Phone/tablet fullscreen touch controls: screen lock, brightness swipe (left half), volume
 * swipe (right half), and the first-time swipe hint. Not created on Android TV.
 *
 * Uses fixed Z-layers so overlays never bury each other:
 *   lockShield (4 dp) < swipeHint (6 dp) < levelBadge (8 dp) < lockButton (10 dp)
 */
final class FullscreenTouchUi {

    private static final int SW_NONE = 0, SW_WAIT = 1, SW_BRIGHT = 2, SW_VOLUME = 3, SW_PASS = 4;
    /** Under player.js's 450 ms hold, so a hold is never also a swipe. */
    private static final long HOLD_CUTOFF_MS = 400;
    private static final long TAP_MAX_MS = 300;
    private static final long LOCK_TAP_DELAY_MS = 320;
    private static final long UNLOCK_MS = 1000;
    private static final String PREF_HINTS = "playerGesturesShown";
    private static final int HINT_FADE_IN_MS = 250;

    private final Activity act;
    private final FrameLayout root;
    private final Handler ui;
    private final float dp;
    private final int touchSlop;
    private final AudioManager audio;
    private final FullscreenSwipeTarget swipeTarget;

    private final View lockShield;
    private final LockButton lockButton;
    private final TextView levelBadge;
    private final View swipeHint;
    private final FrameLayout leftHintHalf;
    private final FrameLayout rightHintHalf;

    private boolean fullscreen;
    private boolean locked;
    private boolean lockPressActive;
    private LockMode lockMode = LockMode.FALLBACK;
    private final UnlockHold unlockHold = new UnlockHold();
    private int cutoutLeft, cutoutTop, cutoutRight;

    private int swipe = SW_NONE;
    private float downX, downY, startLevel;
    private boolean movedBeyondSlop;
    private MotionEvent deferredSwipe;
    private int swipePointer;
    private float videoBrightness = -1;
    private boolean hintPending;
    private long lastTapUpTime;

    private final Runnable hideLock;
    private final Runnable unlockNow;
    private final Runnable hideBadge;
    private final Runnable hideHintSlowly;
    private final Runnable showSwipeHint;
    private final Runnable showLockDelayed = this::showLockButton;

    FullscreenTouchUi(Activity act, FrameLayout root, Handler ui, boolean classifiesSwipeTarget) {
        this.act = act;
        this.root = root;
        this.ui = ui;
        this.dp = act.getResources().getDisplayMetrics().density;
        this.touchSlop = ViewConfiguration.get(act).getScaledTouchSlop();
        this.audio = act.getSystemService(AudioManager.class);
        this.swipeTarget = classifiesSwipeTarget ? new FullscreenSwipeTarget() : null;

        lockShield = new View(act);
        lockShield.setVisibility(View.GONE);
        lockShield.setContentDescription("Show unlock button");
        lockShield.setOnClickListener(v -> showLockButton());
        lockShield.setZ(4 * dp);
        root.addView(lockShield, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        lockButton = new LockButton(act);
        lockButton.setImageResource(R.drawable.ic_lock_open);
        lockButton.setBackgroundResource(R.drawable.lock_bg);
        int pad = (int) (12 * dp);
        lockButton.setPadding(pad, pad, pad, pad);
        lockButton.setContentDescription("Lock screen");
        lockButton.setVisibility(View.GONE);
        lockButton.setZ(10 * dp);
        @SuppressLint("RtlHardcoded")
        FrameLayout.LayoutParams lockLp = new FrameLayout.LayoutParams(
                (int) (52 * dp), (int) (52 * dp), Gravity.LEFT | Gravity.CENTER_VERTICAL);
        lockLp.leftMargin = (int) (20 * dp);
        root.addView(lockButton, lockLp);

        hideLock = () -> lockButton.animate().alpha(0f).setDuration(200)
                .withEndAction(() -> lockButton.setVisibility(View.GONE));
        unlockNow = () -> {
            if (lockPressActive && locked) lockButton.performLongClick();
        };
        lockButton.setOnClickListener(v -> {
            if (locked) Toast.makeText(act, "Hold the lock to unlock", Toast.LENGTH_SHORT).show();
            else setLocked(true);
            showLockButton();
        });
        lockButton.setOnLongClickListener(v -> {
            if (!locked) return false;
            lockPressActive = false;
            ui.removeCallbacks(unlockNow);
            setLocked(false);
            lockButton.animate().cancel();
            showLockButton();
            return true;
        });
        lockButton.setLongClickable(false);

        levelBadge = new TextView(act);
        levelBadge.setTextColor(Color.WHITE);
        levelBadge.setTextSize(TypedValue.COMPLEX_UNIT_SP, 17);
        levelBadge.setTypeface(Typeface.DEFAULT_BOLD);
        levelBadge.setGravity(Gravity.CENTER_VERTICAL);
        GradientDrawable badgeBg = new GradientDrawable();
        badgeBg.setColor(0xD60C0E13);
        badgeBg.setCornerRadius(28 * dp);
        levelBadge.setBackground(badgeBg);
        levelBadge.setPadding((int) (20 * dp), (int) (10 * dp), (int) (20 * dp), (int) (10 * dp));
        levelBadge.setVisibility(View.GONE);
        levelBadge.setZ(8 * dp);
        FrameLayout.LayoutParams badgeLp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT,
                Gravity.TOP | Gravity.CENTER_HORIZONTAL);
        badgeLp.topMargin = (int) (40 * dp);
        root.addView(levelBadge, badgeLp);

        hideBadge = () -> levelBadge.animate().alpha(0f).setDuration(200)
                .withEndAction(() -> levelBadge.setVisibility(View.GONE));

        LinearLayout hint = new LinearLayout(act);
        hint.setOrientation(LinearLayout.HORIZONTAL);
        hint.setLayoutDirection(View.LAYOUT_DIRECTION_LTR);
        hint.setZ(6 * dp);
        leftHintHalf = hintHalf(R.drawable.ic_brightness,
                "Swipe ↕ Brightness\nDouble-tap −15s\nHold to rewind\nRelease to seek");
        leftHintHalf.setPadding((int) (80 * dp), 0, (int) (8 * dp), 0);
        rightHintHalf = hintHalf(R.drawable.ic_volume,
                "Swipe ↕ Volume\nDouble-tap +15s\nHold for 2× speed\nRelease to restore");
        rightHintHalf.setPadding((int) (8 * dp), 0, (int) (16 * dp), 0);
        hint.addView(leftHintHalf, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1));
        hint.addView(rightHintHalf, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1));
        hint.setVisibility(View.GONE);
        root.addView(hint, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        swipeHint = hint;

        hideHintSlowly = () -> {
            // Only retire the guide after the entire reading interval.
            act.getPreferences(Activity.MODE_PRIVATE).edit().putBoolean(PREF_HINTS, true).apply();
            swipeHint.animate().alpha(0f).setDuration(400)
                    .withEndAction(() -> swipeHint.setVisibility(View.GONE));
        };
        showSwipeHint = () -> {
            hintPending = false;
            if (!fullscreen || locked || swipe == SW_BRIGHT || swipe == SW_VOLUME
                    || act.isInPictureInPictureMode()) return;
            SharedPreferences p = act.getPreferences(Activity.MODE_PRIVATE);
            if (p.getBoolean(PREF_HINTS, false)) return;
            if (lockMode == LockMode.FALLBACK) hideLockNow();
            swipeHint.animate().cancel();
            swipeHint.setAlpha(0f);
            fitGestureGuide();
            swipeHint.setVisibility(View.VISIBLE);
            swipeHint.animate().alpha(1f).setDuration(HINT_FADE_IN_MS);
            ui.postDelayed(hideHintSlowly, HINT_FADE_IN_MS + overlayTimeout(5000, false));
        };
    }

    private int overlayTimeout(int defaultMs, boolean interactive) {
        AccessibilityManager manager = act.getSystemService(AccessibilityManager.class);
        if (manager == null) return defaultMs;
        if (Build.VERSION.SDK_INT >= 29) {
            int content = interactive ? AccessibilityManager.FLAG_CONTENT_CONTROLS
                    : AccessibilityManager.FLAG_CONTENT_TEXT;
            return manager.getRecommendedTimeoutMillis(defaultMs,
                    content | AccessibilityManager.FLAG_CONTENT_ICONS);
        }
        return manager.isTouchExplorationEnabled() ? 15000 : defaultMs;
    }

    /** Touch and accessibility activation share the standard button click actions. */
    private final class LockButton extends ImageButton {
        private final Paint ring = new Paint(Paint.ANTI_ALIAS_FLAG);
        private long pressStart;

        LockButton(Activity context) {
            super(context);
            ring.setStyle(Paint.Style.STROKE);
            ring.setStrokeWidth(3 * dp);
            ring.setStrokeCap(Paint.Cap.ROUND);
            ring.setColor(Color.WHITE);
        }

        @Override protected void onDraw(Canvas canvas) {
            super.onDraw(canvas);
            if (!locked || !lockPressActive) return;
            float progress = Math.min(1f, (SystemClock.uptimeMillis() - pressStart) / (float) UNLOCK_MS);
            float edge = 2 * dp;
            canvas.drawArc(edge, edge, getWidth() - edge, getHeight() - edge,
                    -90, 360 * progress, false, ring);
            if (progress < 1f) postInvalidateOnAnimation();
        }

        @Override public boolean performClick() {
            return isEnabled() && isShown() && super.performClick();
        }

        @Override public boolean onTouchEvent(MotionEvent e) {
            int action = e.getActionMasked();
            if (action == MotionEvent.ACTION_DOWN) {
                if (!isEnabled()) return false;
                lockPressActive = true;
                ui.removeCallbacks(hideLock);
                animate().cancel();
                setAlpha(1f);
                if (locked) {
                    pressStart = SystemClock.uptimeMillis();
                    invalidate();
                    ui.postDelayed(unlockNow, UNLOCK_MS);
                }
                return true;
            }
            if (!lockPressActive) return true;
            boolean inside = continuesLockPress(lockPressActive, action, e.getX(), e.getY(),
                    getWidth(), getHeight(), touchSlop);
            if (inside && action == MotionEvent.ACTION_MOVE) return true;
            lockPressActive = false;
            ui.removeCallbacks(unlockNow);
            animate().cancel();
            invalidate();
            if (inside && action == MotionEvent.ACTION_UP) performClick();
            else showLockButton();
            return true;
        }
    }

    private FrameLayout hintHalf(int iconRes, String text) {
        TextView pill = new TextView(act);
        SpannableString lines = new SpannableString(text);
        lines.setSpan(new StyleSpan(Typeface.BOLD), 0, text.indexOf('\n'), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        pill.setText(lines);
        pill.setTextColor(Color.WHITE);
        pill.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        pill.setGravity(Gravity.CENTER);
        pill.setLineSpacing(2 * dp, 1f);
        pill.setCompoundDrawablesRelativeWithIntrinsicBounds(0, iconRes, 0, 0);
        pill.setCompoundDrawablePadding((int) (8 * dp));
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(0xD60C0E13);
        bg.setCornerRadius(20 * dp);
        pill.setBackground(bg);
        pill.setPadding((int) (12 * dp), (int) (12 * dp), (int) (12 * dp), (int) (12 * dp));
        FrameLayout half = new FrameLayout(act);
        half.addView(pill, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER));
        return half;
    }

    // Keep both columns at the same size. Only reduce scaled text when a
    // line would wrap into the transport controls on a compact screen.
    private void fitGestureGuide() {
        TextView left = (TextView) leftHintHalf.getChildAt(0);
        TextView right = (TextView) rightHintHalf.getChildAt(0);
        int inset = Math.max(leftHintHalf.getPaddingLeft() + leftHintHalf.getPaddingRight(),
                rightHintHalf.getPaddingLeft() + rightHintHalf.getPaddingRight());
        int padding = left.getPaddingLeft() + left.getPaddingRight();
        int available = root.getWidth() / 2 - inset - padding;
        if (available <= 0) return;
        left.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        float longest = Math.max(Layout.getDesiredWidth(left.getText(), left.getPaint()),
                Layout.getDesiredWidth(right.getText(), left.getPaint()));
        float size = left.getTextSize();
        float fitted = Math.min(size, Math.max(14 * dp, size * (available - 2 * dp) / longest));
        left.setTextSize(TypedValue.COMPLEX_UNIT_PX, fitted);
        right.setTextSize(TypedValue.COMPLEX_UNIT_PX, fitted);
        int width = padding + Math.min(available, (int) Math.ceil(longest * fitted / size + 2 * dp));
        left.setMinWidth(width);
        right.setMinWidth(width);
    }

    boolean isLocked() { return locked; }

    static final class UnlockHold {
        private long start = -1;
        private int key;

        void down(int code, long time) { key = code; start = time; }
        void cancel() { start = -1; }
        boolean up(int code, long time, boolean cancelled) {
            boolean unlock = !cancelled && start >= 0 && key == code && time - start >= UNLOCK_MS;
            cancel();
            return unlock;
        }
    }

    void cancelUnlockKey() { unlockHold.cancel(); }

    void onPause() {
        cancelUnlockKey();
        hideSwipeHint();
    }

    // A controller can lock the screen with the pointer. Keep the pointer blocked
    // while locked and accept a matching OK hold even after the button fades out.
    void handleLockedOk(KeyEvent event) {
        if (event.getAction() == KeyEvent.ACTION_DOWN && event.getRepeatCount() == 0) {
            unlockHold.down(event.getKeyCode(), event.getEventTime());
            showLockButton();
        } else if (event.getAction() == KeyEvent.ACTION_UP) {
            if (unlockHold.up(event.getKeyCode(), event.getEventTime(), event.isCanceled())) {
                lockButton.performLongClick();
            } else if (!event.isCanceled()) {
                Toast.makeText(act, "Hold OK for 1 second to unlock", Toast.LENGTH_SHORT).show();
            }
        }
    }

    static boolean continuesLockPress(boolean active, int action, float x, float y,
                                      int width, int height, int slop) {
        return active && (action == MotionEvent.ACTION_MOVE || action == MotionEvent.ACTION_UP)
                && x >= -slop && x < width + slop && y >= -slop && y < height + slop;
    }

    void setCutoutInsets(int left, int top, int right) {
        if (cutoutLeft == left && cutoutTop == top && cutoutRight == right) return;
        cutoutLeft = left;
        cutoutTop = top;
        cutoutRight = right;
        FrameLayout.LayoutParams lockLp = (FrameLayout.LayoutParams) lockButton.getLayoutParams();
        lockLp.leftMargin = Math.max((int) (20 * dp), cutoutLeft + (int) (12 * dp));
        lockButton.setLayoutParams(lockLp);

        FrameLayout.LayoutParams badgeLp = (FrameLayout.LayoutParams) levelBadge.getLayoutParams();
        badgeLp.topMargin = Math.max((int) (40 * dp), cutoutTop + (int) (16 * dp));
        levelBadge.setLayoutParams(badgeLp);

        leftHintHalf.setPadding(lockLp.leftMargin + lockLp.width + (int) (8 * dp), 0, (int) (8 * dp), 0);
        rightHintHalf.setPadding((int) (8 * dp), 0, Math.max((int) (16 * dp), cutoutRight + (int) (16 * dp)), 0);
        if (swipeHint.getVisibility() == View.VISIBLE) fitGestureGuide();
    }

    void onEnterFullscreen() {
        fullscreen = true;
        if (videoBrightness >= 0) setWindowBrightness(videoBrightness);
        hintPending = true;
        ui.postDelayed(showSwipeHint, 800);
    }

    void onExitFullscreen() {
        fullscreen = false;
        lockMode = LockMode.FALLBACK;
        lockPressActive = false;
        ui.removeCallbacks(showLockDelayed);
        ui.removeCallbacks(unlockNow);
        ui.removeCallbacks(hideLock);
        ui.removeCallbacks(hideBadge);
        lastTapUpTime = 0;
        setLocked(false);
        lockButton.animate().cancel();
        lockButton.setVisibility(View.GONE);
        levelBadge.animate().cancel();
        levelBadge.setVisibility(View.GONE);
        setWindowBrightness(WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE);
        endSwipe();
        hideSwipeHint();
    }

    void onEnterPip() {
        lockPressActive = false;
        ui.removeCallbacks(showLockDelayed);
        ui.removeCallbacks(unlockNow);
        ui.removeCallbacks(hideLock);
        ui.removeCallbacks(hideBadge);
        lastTapUpTime = 0;
        setLocked(false);
        setWindowBrightness(WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE);
        endSwipe();
        hideSwipeHint();
        lockButton.animate().cancel();
        lockButton.setVisibility(View.GONE);
        levelBadge.animate().cancel();
        levelBadge.setVisibility(View.GONE);
    }

    void onExitPip() {
        if (fullscreen && videoBrightness >= 0) setWindowBrightness(videoBrightness);
        if (fullscreen && lockMode == LockMode.SHOWN) showLockButton();
    }

    // The player owns only the unlocked icon. The shield and long press stay native.
    enum LockMode {
        FALLBACK, SHOWN, HIDDEN;

        LockMode effective(boolean locked) { return locked ? FALLBACK : this; }
    }

    void onPlayerControls(String state) {
        if (!fullscreen) return;
        if ("shown".equals(state)) lockMode = LockMode.SHOWN;
        else if ("hidden".equals(state)) lockMode = LockMode.HIDDEN;
        else if ("unknown".equals(state)) {
            if (lockMode == LockMode.FALLBACK) return;
            lockMode = LockMode.FALLBACK;
        } else return;
        ui.removeCallbacks(showLockDelayed);
        lastTapUpTime = 0;
        if (locked || lockPressActive || act.isInPictureInPictureMode()) return;
        if (lockMode == LockMode.SHOWN) {
            float from = lockButton.getVisibility() == View.VISIBLE ? lockButton.getAlpha() : 0f;
            showLockButton();
            if (from < 1f) {
                lockButton.setAlpha(from);
                lockButton.animate().alpha(1f).setDuration(140);
            }
        } else if (lockMode == LockMode.HIDDEN && lockButton.getVisibility() == View.VISIBLE) {
            // Fade with the bar but release the touch target immediately.
            lockButton.setEnabled(false);
            hideLock.run();
        } else hideLockNow();
    }

    private void hideLockNow() {
        ui.removeCallbacks(hideLock);
        lockButton.animate().cancel();
        lockButton.setVisibility(View.GONE);
    }

    void showLockButton() {
        if (!fullscreen || act.isInPictureInPictureMode()) return;
        LockMode mode = lockMode.effective(locked);
        if (mode == LockMode.HIDDEN) {
            hideLockNow();
            return;
        }
        lockButton.animate().cancel();
        lockButton.setEnabled(true);
        lockButton.setAlpha(1f);
        lockButton.setVisibility(View.VISIBLE);
        ui.removeCallbacks(hideLock);
        if (mode == LockMode.FALLBACK) ui.postDelayed(hideLock, overlayTimeout(3000, true));
    }

    private void setLocked(boolean on) {
        cancelUnlockKey();
        locked = on;
        lockButton.setLongClickable(on);
        lockButton.setImageResource(on ? R.drawable.ic_lock : R.drawable.ic_lock_open);
        lockButton.setContentDescription(on ? "Screen locked. Hold to unlock" : "Lock screen");
        lockShield.setVisibility(on ? View.VISIBLE : View.GONE);
        if (on) {
            ui.removeCallbacks(showLockDelayed);
            lastTapUpTime = 0;
            hideSwipeHint();
        }
    }

    private void hideSwipeHint() {
        ui.removeCallbacks(showSwipeHint);
        ui.removeCallbacks(hideHintSlowly);
        hintPending = false;
        swipeHint.animate().cancel();
        swipeHint.setVisibility(View.GONE);
    }

    enum LockTap { HIDE, SHOW_AFTER_DELAY, IGNORE }

    static LockTap lockTap(boolean pressingLock, boolean visible, long sinceLastTap) {
        if (pressingLock) return LockTap.IGNORE;
        if (visible) return LockTap.HIDE;
        // Wait out a possible double-tap seek only when revealing the icon.
        return sinceLastTap <= LOCK_TAP_DELAY_MS ? LockTap.IGNORE : LockTap.SHOW_AFTER_DELAY;
    }

    void reportSwipeTarget(String data, Consumer<MotionEvent> passToSuper) {
        if (swipeTarget == null || swipe != SW_WAIT) return;
        swipeTarget.report(data);
        if (swipeTarget.isMenu()) {
            discardDeferredSwipe();
            swipe = SW_PASS;
        } else if (swipeTarget.isContent() && deferredSwipe != null) {
            // A quick drag followed by a stationary finger may have no more MOVE
            // events. Honor the movement that crossed the threshold before hold.
            MotionEvent move = deferredSwipe;
            deferredSwipe = null;
            try { beginSwipe(move, passToSuper); } finally { move.recycle(); }
        }
    }

    private void discardDeferredSwipe() {
        if (deferredSwipe != null) deferredSwipe.recycle();
        deferredSwipe = null;
    }

    private boolean canClaimSwipe() { return swipeTarget == null || swipeTarget.isContent(); }

    private boolean isVerticalSwipe(float dx, float dy) { return dy > touchSlop && dy > 2 * dx; }

    /** Returns true if the touch was consumed here (active brightness/volume swipe). */
    boolean handleTouch(MotionEvent e, boolean inPip, Consumer<MotionEvent> passToSuper) {
        if (inPip) return false;
        int action = e.getActionMasked();
        if (swipe == SW_BRIGHT || swipe == SW_VOLUME) {
            boolean ownFingerUp = action == MotionEvent.ACTION_POINTER_UP
                    && e.getPointerId(e.getActionIndex()) == swipePointer;
            boolean released = action == MotionEvent.ACTION_UP || ownFingerUp;
            if (action == MotionEvent.ACTION_MOVE || released) moveSwipe(e);
            if (released || action == MotionEvent.ACTION_CANCEL) endSwipe();
            return true;
        }
        if (fullscreen && !locked) {
            switch (action) {
                case MotionEvent.ACTION_DOWN:
                    ui.removeCallbacks(showLockDelayed);
                    if (hintPending || swipeHint.getVisibility() == View.VISIBLE) hideSwipeHint();
                    downX = e.getX();
                    downY = e.getY();
                    movedBeyondSlop = false;
                    discardDeferredSwipe();
                    swipePointer = e.getPointerId(0);
                    swipe = inSwipeZone(e) ? SW_WAIT : SW_PASS;
                    if (swipeTarget != null && swipe == SW_WAIT) {
                        swipeTarget.start(System.currentTimeMillis() - (SystemClock.uptimeMillis() - e.getDownTime()));
                    }
                    break;
                case MotionEvent.ACTION_POINTER_DOWN:
                    ui.removeCallbacks(showLockDelayed);
                    lastTapUpTime = 0;
                    movedBeyondSlop = true;
                    if (swipe == SW_WAIT) {
                        discardDeferredSwipe();
                        swipe = SW_PASS;
                    }
                    break;
                case MotionEvent.ACTION_MOVE:
                    float dx = Math.abs(e.getX() - downX), dy = Math.abs(e.getY() - downY);
                    if (dx > touchSlop || dy > touchSlop) movedBeyondSlop = true;
                    if (swipe == SW_WAIT && deferredSwipe == null
                            && e.getEventTime() - e.getDownTime() > HOLD_CUTOFF_MS) {
                        swipe = SW_PASS;
                    }
                    if (swipe == SW_WAIT) {
                        discardDeferredSwipe();
                        if (isVerticalSwipe(dx, dy)) {
                            if (canClaimSwipe()) { beginSwipe(e, passToSuper); return true; }
                            deferredSwipe = MotionEvent.obtainNoHistory(e);
                        } else if (dx > touchSlop) swipe = SW_PASS;
                    }
                    break;
                case MotionEvent.ACTION_UP:
                    clearSwipe();
                    int h = root.getHeight();
                    if (lockMode == LockMode.FALLBACK && !movedBeyondSlop
                            && e.getEventTime() - e.getDownTime() < TAP_MAX_MS
                            && downY >= h * 0.15f && downY <= h * 0.85f) {
                        long now = e.getEventTime();
                        LockTap tap = lockTap(lockPressActive, lockButton.getVisibility() == View.VISIBLE,
                                now - lastTapUpTime);
                        if (!lockPressActive) lastTapUpTime = now;
                        if (tap == LockTap.HIDE) {
                            hideLockNow();
                        } else if (tap == LockTap.SHOW_AFTER_DELAY) {
                            ui.postDelayed(showLockDelayed, LOCK_TAP_DELAY_MS);
                        }
                    }
                    break;
                case MotionEvent.ACTION_CANCEL:
                    ui.removeCallbacks(showLockDelayed);
                    clearSwipe();
                    break;
            }
        }
        return false;
    }

    private boolean inSwipeZone(MotionEvent e) {
        int h = root.getHeight();
        float y = e.getY();
        if (y < h * 0.12f || y > h * 0.85f) return false;
        if (lockButton.getVisibility() == View.VISIBLE) {
            Rect r = new Rect();
            lockButton.getHitRect(r);
            int grow = (int) (16 * dp);
            r.inset(-grow, -grow);
            if (r.contains((int) e.getX(), (int) y)) return false;
        }
        return true;
    }

    private void beginSwipe(MotionEvent e, Consumer<MotionEvent> passToSuper) {
        ui.removeCallbacks(showLockDelayed);
        lastTapUpTime = 0;
        boolean left = downX < root.getWidth() / 2f;
        swipe = left ? SW_BRIGHT : SW_VOLUME;
        hideSwipeHint();
        if (left) {
            float b = act.getWindow().getAttributes().screenBrightness;
            startLevel = b >= 0 ? b : systemBrightness();
        } else if (audio != null) {
            int max = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
            startLevel = max > 0 ? audio.getStreamVolume(AudioManager.STREAM_MUSIC) / (float) max : 0;
        } else {
            startLevel = 0.5f;
        }
        MotionEvent cancel = MotionEvent.obtain(e);
        cancel.setAction(MotionEvent.ACTION_CANCEL);
        passToSuper.accept(cancel);
        cancel.recycle();
        moveSwipe(e);
    }

    private float swipeY(MotionEvent e) {
        int i = e.findPointerIndex(swipePointer);
        return i >= 0 ? e.getY(i) : downY;
    }

    static float swipeLevel(float start, float down, float y, int height) {
        if (height <= 0) return start;
        return Math.max(0f, Math.min(1f, start + (down - y) / (height * 0.75f)));
    }

    private void moveSwipe(MotionEvent e) {
        float level = swipeLevel(startLevel, downY, swipeY(e), root.getHeight());
        if (swipe == SW_BRIGHT) {
            level = Math.max(0.01f, level);
            videoBrightness = level;
            setWindowBrightness(level);
            showBadge(R.drawable.ic_brightness, Math.round(level * 100) + "%");
        } else if (audio != null) {
            int stream = AudioManager.STREAM_MUSIC;
            int max = audio.getStreamMaxVolume(stream);
            int v = Math.round(level * max);
            try {
                if (v != audio.getStreamVolume(stream)) audio.setStreamVolume(stream, v, 0);
            } catch (SecurityException ignored) { }
            int pct = max > 0 ? Math.round(100f * audio.getStreamVolume(stream) / max) : 0;
            showBadge(pct == 0 ? R.drawable.ic_volume_off : R.drawable.ic_volume, pct + "%");
        }
    }

    private void clearSwipe() {
        discardDeferredSwipe();
        swipe = SW_NONE;
        if (swipeTarget != null) swipeTarget.clear();
    }

    private void endSwipe() {
        clearSwipe();
        if (levelBadge.getVisibility() == View.VISIBLE) {
            ui.removeCallbacks(hideBadge);
            ui.postDelayed(hideBadge, 600);
        }
    }

    private void showBadge(int iconRes, String text) {
        ui.removeCallbacks(hideBadge);
        levelBadge.animate().cancel();
        levelBadge.setCompoundDrawablesRelativeWithIntrinsicBounds(iconRes, 0, 0, 0);
        levelBadge.setCompoundDrawablePadding((int) (8 * dp));
        levelBadge.setText(text);
        levelBadge.setAlpha(1f);
        levelBadge.setVisibility(View.VISIBLE);
    }

    /** Normalizes system brightness settings across 0–255, 0–1023, and 0–4095 scales. */
    static float normalizeBrightness(int raw, int maxSetting, boolean autoMode) {
        int max = maxSetting > 0 ? maxSetting : (raw <= 255 ? 255 : raw <= 1023 ? 1023 : 4095);
        if (raw <= 0 || (autoMode && raw > max)) return 0.5f;
        return Math.max(0.01f, Math.min(1f, raw / (float) max));
    }

    private float systemBrightness() {
        try {
            int raw = Settings.System.getInt(act.getContentResolver(), Settings.System.SCREEN_BRIGHTNESS);
            int mode = Settings.System.getInt(act.getContentResolver(), Settings.System.SCREEN_BRIGHTNESS_MODE,
                    Settings.System.SCREEN_BRIGHTNESS_MODE_MANUAL);
            // Infer extended vendor ranges without looking up private framework resources.
            return normalizeBrightness(raw, 0, mode == Settings.System.SCREEN_BRIGHTNESS_MODE_AUTOMATIC);
        } catch (Exception e) {
            return 0.5f;
        }
    }

    private void setWindowBrightness(float level) {
        WindowManager.LayoutParams lp = act.getWindow().getAttributes();
        lp.screenBrightness = level;
        act.getWindow().setAttributes(lp);
    }
}
