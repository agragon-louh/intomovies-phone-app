# Known issues

Found in the review of the offline screen / brightness-volume swipes branch (Dec 2026).
Left for later; both need a look on a real phone.

## 1. First brightness swipe can jump with auto-brightness on
- **Reproduce:** turn on auto-brightness, play a video fullscreen, swipe on the left half.
- **What happens:** the level can start from the wrong value and jump on the first move.
- **What should happen:** it starts from the brightness the screen has now.
- **Suspected cause:** `systemBrightness()` reads `Settings.System.SCREEN_BRIGHTNESS`, which with
  auto-brightness on isn't the panel's current level (and on some phones isn't on a 0–255 scale).

## 2. Swipe hint looks
- The ☀ and 🔊 in the hint may draw as coloured emoji on some phones and plain symbols on others.
- On a narrow landscape screen the left hint pill can sit close to the lock button (touches
  are fine: the button is drawn above the hint).
- **Fix idea:** use the app's own icons instead of emoji, and keep the left pill clear of the
  lock button's strip (28–80 dp from the left edge).
