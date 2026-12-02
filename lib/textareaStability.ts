/**
 * Scroll & Cursor Stability Helpers for Auto-Sizing Long-Text Editors.
 *
 * Prevents the classic mobile/desktop browser jump-to-top bug caused by
 * setting `textarea.style.height = 'auto'` (which momentarily collapses
 * container scrollHeight and clamps ancestor scrollTop toward 0) and by
 * React resetting selection/scroll when controlled values are guarded.
 */

export interface ScrollSnapshot {
  element: HTMLElement | null;
  scrollTop: number;
  scrollLeft: number;
}

export function captureAncestorScrolls(el: HTMLElement | null): ScrollSnapshot[] {
  if (!el || typeof window === 'undefined') return [];
  const snapshots: ScrollSnapshot[] = [];
  let current: HTMLElement | null = el.parentElement;

  while (current) {
    const style = window.getComputedStyle(current);
    const overflowY = style.overflowY;
    if (
      overflowY === 'auto' ||
      overflowY === 'scroll' ||
      overflowY === 'overlay' ||
      current.scrollTop > 0
    ) {
      snapshots.push({
        element: current,
        scrollTop: current.scrollTop,
        scrollLeft: current.scrollLeft,
      });
    }
    current = current.parentElement;
  }

  snapshots.push({
    element: null,
    scrollTop: window.scrollY,
    scrollLeft: window.scrollX,
  });

  return snapshots;
}

export function restoreAncestorScrolls(snapshots: ScrollSnapshot[]): void {
  if (typeof window === 'undefined') return;
  for (const snap of snapshots) {
    if (snap.element) {
      if (snap.element.scrollTop !== snap.scrollTop) {
        snap.element.scrollTop = snap.scrollTop;
      }
      if (snap.element.scrollLeft !== snap.scrollLeft) {
        snap.element.scrollLeft = snap.scrollLeft;
      }
    } else if (window.scrollY !== snap.scrollTop || window.scrollX !== snap.scrollLeft) {
      window.scrollTo(snap.scrollLeft, snap.scrollTop);
    }
  }
}

/**
 * Auto-sizes a textarea to fit its content WITHOUT collapsing any scrollable
 * parent container's scroll position. All measurements and scroll restorations
 * execute synchronously before the browser paints.
 */
export function resizeTextareaPreservingScroll(
  el: HTMLTextAreaElement | null,
  minHeight = 0
): void {
  if (!el || typeof window === 'undefined') return;

  const snapshots = captureAncestorScrolls(el);
  const elScrollTop = el.scrollTop;

  el.style.height = '0px';
  const nextHeight = Math.max(minHeight, el.scrollHeight);
  el.style.height = `${nextHeight}px`;

  if (el.scrollTop !== elScrollTop) {
    el.scrollTop = elScrollTop;
  }
  restoreAncestorScrolls(snapshots);
}

/**
 * Restores exact caret position and ancestor scroll offsets on the next frame
 * (and synchronously) when a controlled input/textarea rejects or splices an edit.
 */
export function lockCursorAndScroll(
  el: HTMLInputElement | HTMLTextAreaElement | null,
  cursorPos: number | null,
  snapshots?: ScrollSnapshot[]
): void {
  if (!el) return;
  const savedSnapshots = snapshots ?? captureAncestorScrolls(el);
  const savedElScrollTop = el.scrollTop;

  const apply = () => {
    if (!el || !el.isConnected) return;
    if (cursorPos !== null && document.activeElement === el) {
      try {
        el.setSelectionRange(cursorPos, cursorPos);
      } catch {
        // Ignore on unsupported input types
      }
    }
    if (el.scrollTop !== savedElScrollTop) {
      el.scrollTop = savedElScrollTop;
    }
    restoreAncestorScrolls(savedSnapshots);
  };

  // Run immediately after React commits via microtask AND on the next paint frame
  queueMicrotask(apply);
  if (typeof requestAnimationFrame !== 'undefined') {
    requestAnimationFrame(apply);
  }
}
