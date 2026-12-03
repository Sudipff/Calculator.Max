'use client';

import { useEffect } from 'react';

const SCROLL_TRANSITION_DISTANCE_PX = 120;
const BOTTOM_FADE_DISTANCE_PX = 80;

function smoothstep(t: number): number {
  const clamped = Math.min(1, Math.max(0, t));
  return clamped * clamped * (3 - 2 * clamped);
}

/**
 * ScrollGlassController
 * ---------------------
 * Lightweight, zero-rerender scroll driver that maps window scroll position
 * to root CSS custom properties at 60/120Hz via requestAnimationFrame:
 * - `--scroll-progress` (0 -> 1 over 0..120px scroll): intensifies sticky header,
 *   search bar, and bottom nav frost up to their configured peak CSS variables
 *   and reveals the feathered top edge-fade veil as content scrolls underneath.
 * - `--scroll-bottom-progress` (1 -> 0 over final 80px): blends scrolling content
 *   smoothly behind the fixed bottom navigation capsule and clears at page end.
 */
export default function ScrollGlassController() {
  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;

    const rootStyle = document.documentElement.style;
    let rafId: number | null = null;
    let lastTop = -1;
    let lastBottom = -1;

    const syncScrollVars = () => {
      rafId = null;

      const scrollY = Math.max(
        0,
        window.scrollY || window.pageYOffset || document.documentElement.scrollTop || 0
      );
      const viewportHeight = window.innerHeight || document.documentElement.clientHeight || 0;
      const docHeight = Math.max(
        document.documentElement.scrollHeight || 0,
        document.body ? document.body.scrollHeight : 0
      );

      const topProgress = smoothstep(scrollY / SCROLL_TRANSITION_DISTANCE_PX);
      const remainingBelow = Math.max(0, docHeight - (scrollY + viewportHeight));
      const bottomProgress =
        docHeight > viewportHeight + 8
          ? smoothstep(remainingBelow / BOTTOM_FADE_DISTANCE_PX)
          : 0;

      const roundedTop = Math.round(topProgress * 1000) / 1000;
      const roundedBottom = Math.round(bottomProgress * 1000) / 1000;

      if (roundedTop !== lastTop) {
        lastTop = roundedTop;
        rootStyle.setProperty('--scroll-progress', String(roundedTop));
      }
      if (roundedBottom !== lastBottom) {
        lastBottom = roundedBottom;
        rootStyle.setProperty('--scroll-bottom-progress', String(roundedBottom));
      }
    };

    const scheduleSync = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(syncScrollVars);
    };

    // Initial synchronous paint alignment
    syncScrollVars();

    let navTransitionTimer: number | null = null;

    const handleNavigationStart = (e: Event) => {
      const targetScrollY = (e as CustomEvent<{ scrollY?: number }>)?.detail?.scrollY;
      document.documentElement.dataset.navTransitioning = 'true';
      if (navTransitionTimer !== null) {
        window.clearTimeout(navTransitionTimer);
      }

      if (typeof targetScrollY === 'number') {
        const clampedScrollY = Math.max(0, targetScrollY);
        const topProgress = smoothstep(clampedScrollY / SCROLL_TRANSITION_DISTANCE_PX);
        const roundedTop = Math.round(topProgress * 1000) / 1000;
        lastTop = roundedTop;
        rootStyle.setProperty('--scroll-progress', String(roundedTop));
      } else {
        syncScrollVars();
      }

      navTransitionTimer = window.setTimeout(() => {
        navTransitionTimer = null;
        delete document.documentElement.dataset.navTransitioning;
        syncScrollVars();
      }, 230);
    };

    window.addEventListener('scroll', scheduleSync, { passive: true });
    window.addEventListener('resize', scheduleSync, { passive: true });
    window.addEventListener('orientationchange', scheduleSync, { passive: true });
    window.addEventListener('popstate', scheduleSync);
    window.addEventListener('calcmax:navigation-start', handleNavigationStart);

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && document.body) {
      resizeObserver = new ResizeObserver(scheduleSync);
      resizeObserver.observe(document.body);
    }

    return () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
      if (navTransitionTimer !== null) {
        window.clearTimeout(navTransitionTimer);
      }
      delete document.documentElement.dataset.navTransitioning;
      window.removeEventListener('scroll', scheduleSync);
      window.removeEventListener('resize', scheduleSync);
      window.removeEventListener('orientationchange', scheduleSync);
      window.removeEventListener('popstate', scheduleSync);
      window.removeEventListener('calcmax:navigation-start', handleNavigationStart);
      resizeObserver?.disconnect();
    };
  }, []);

  return null;
}
