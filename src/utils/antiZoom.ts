let antiZoomInstalled = false;

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    target.isContentEditable ||
    Boolean(target.closest('input, textarea, select, [contenteditable="true"]'))
  );
}

/**
 * Blocks pinch-zoom (gesturestart/change/end, multi-touch touchmove),
 * ctrl/meta + wheel zoom, and double-tap zoom without preventing normal
 * scrolling or single-tap clicks.
 */
export function installAntiZoomProtection(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined' || antiZoomInstalled) {
    return;
  }
  antiZoomInstalled = true;

  const preventGesture = (event: Event) => {
    if (event.cancelable) {
      event.preventDefault();
    }
  };

  document.addEventListener('gesturestart', preventGesture, { passive: false });
  document.addEventListener('gesturechange', preventGesture, { passive: false });
  document.addEventListener('gestureend', preventGesture, { passive: false });

  const preventCtrlWheelZoom = (event: WheelEvent) => {
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault();
    }
  };
  document.addEventListener('wheel', preventCtrlWheelZoom, { passive: false });

  const preventPinchTouchMove = (event: TouchEvent) => {
    if (event.touches.length > 1 && event.cancelable) {
      event.preventDefault();
    }
  };
  document.addEventListener('touchmove', preventPinchTouchMove, { passive: false });

  let lastTouchEndTs = 0;
  let lastTouchX = 0;
  let lastTouchY = 0;
  const preventDoubleTapZoom = (event: TouchEvent) => {
    if (event.touches.length > 0 || event.changedTouches.length !== 1) return;
    if (isEditableTarget(event.target)) {
      lastTouchEndTs = 0;
      return;
    }
    const touch = event.changedTouches[0];
    const now = Date.now();
    const dt = now - lastTouchEndTs;
    const dx = Math.abs(touch.clientX - lastTouchX);
    const dy = Math.abs(touch.clientY - lastTouchY);
    if (dt > 0 && dt < 300 && dx < 28 && dy < 28) {
      if (event.cancelable) {
        event.preventDefault();
      }
      lastTouchEndTs = 0;
      return;
    }
    lastTouchEndTs = now;
    lastTouchX = touch.clientX;
    lastTouchY = touch.clientY;
  };
  document.addEventListener('touchend', preventDoubleTapZoom, { passive: false });
}
