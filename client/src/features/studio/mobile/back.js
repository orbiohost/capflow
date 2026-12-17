/*
 * Phones: what "back" closes, newest first (a sheet, then a panel, then the editor's own UI).
 * Escape uses it now; the Android back button (Capacitor, Phase 7) will call handleBack() too.
 */

const stack = [];

/** Register something back can close; returns the function that unregisters it. */
export function onBack(close) {
  stack.push(close);
  return () => {
    const i = stack.lastIndexOf(close);
    if (i >= 0) stack.splice(i, 1);
  };
}

/** Close the newest thing. False when there was nothing to close. */
export function handleBack() {
  const close = stack.pop();
  if (!close) return false;
  close();
  return true;
}

/** A short tap of vibration (snaps, splits), where the device has it. */
export function haptic(ms = 8) {
  try {
    // browsers refuse (and log) vibration before the user has tapped the page
    if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
    navigator.vibrate?.(ms);
  } catch {
    // some browsers refuse vibration without a recent tap: it's only a nicety
  }
}
