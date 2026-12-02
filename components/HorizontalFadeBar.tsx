'use client';

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ChevronRight } from 'lucide-react';

interface HorizontalFadeBarProps {
  children: React.ReactNode;
  className?: string;
  trackClassName?: string;
  role?: React.AriaRole;
  ariaLabel?: string;
  showScrollButton?: boolean;
  scrollStep?: number;
  scrollButtonLabel?: string;
  watchKey?: string | number;
}

/**
 * Horizontal scrolling chip/filter bar with dynamic alpha-channel CSS edge masking.
 * Chips smoothly dissolve before reaching the screen edges and before the optional
 * frosted circular chevron button, preventing chips from ever appearing to slide
 * underneath adjacent UI controls.
 */
export default function HorizontalFadeBar({
  children,
  className = '',
  trackClassName = 'gap-1.5 sm:gap-2 min-h-[34px]',
  role,
  ariaLabel,
  showScrollButton = true,
  scrollStep = 160,
  scrollButtonLabel = 'More categories to the right',
  watchKey,
}: HorizontalFadeBarProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);

  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const [hasOverflow, setHasOverflow] = useState(false);

  const updateScrollState = useCallback(() => {
    const wrapper = wrapperRef.current;
    const track = trackRef.current;
    if (!wrapper || !track) return;

    const { scrollLeft, scrollWidth, clientWidth } = track;
    const nextLeft = scrollLeft > 2;
    const nextRight = scrollLeft + clientWidth < scrollWidth - 2;
    // Compare against the stable outer wrapper width so mounting/unmounting the
    // sibling chevron button never causes layout oscillation.
    const nextOverflow = showScrollButton && scrollWidth > wrapper.clientWidth + 2;

    setCanScrollLeft((prev) => (prev === nextLeft ? prev : nextLeft));
    setCanScrollRight((prev) => (prev === nextRight ? prev : nextRight));
    setHasOverflow((prev) => (prev === nextOverflow ? prev : nextOverflow));
  }, [showScrollButton]);

  useLayoutEffect(() => {
    updateScrollState();
  }, [updateScrollState, watchKey]);

  useEffect(() => {
    const wrapper = wrapperRef.current;
    const track = trackRef.current;
    if (!wrapper || !track) return;

    const rafId = window.requestAnimationFrame(updateScrollState);

    track.addEventListener('scroll', updateScrollState, { passive: true });
    window.addEventListener('resize', updateScrollState, { passive: true });

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        updateScrollState();
      });
      resizeObserver.observe(wrapper);
      resizeObserver.observe(track);
    }

    let mutationObserver: MutationObserver | null = null;
    if (typeof MutationObserver !== 'undefined') {
      mutationObserver = new MutationObserver(() => {
        updateScrollState();
      });
      mutationObserver.observe(track, { childList: true, subtree: true });
    }

    return () => {
      window.cancelAnimationFrame(rafId);
      track.removeEventListener('scroll', updateScrollState);
      window.removeEventListener('resize', updateScrollState);
      resizeObserver?.disconnect();
      mutationObserver?.disconnect();
    };
  }, [updateScrollState]);

  const handleScrollControlClick = () => {
    const track = trackRef.current;
    if (!track) return;
    if (!canScrollRight && canScrollLeft) {
      track.scrollTo({ left: 0, behavior: 'smooth' });
    } else {
      track.scrollBy({ left: scrollStep, behavior: 'smooth' });
    }
  };

  const isAtEnd = !canScrollRight && canScrollLeft;

  return (
    <div
      ref={wrapperRef}
      className={`relative flex items-center gap-1.5 min-w-0 w-full ${className}`}
    >
      <div
        ref={trackRef}
        role={role}
        aria-label={ariaLabel}
        data-edge-fade="horizontal"
        data-fade-left={canScrollLeft ? 'true' : 'false'}
        data-fade-right={canScrollRight ? 'true' : 'false'}
        className={`flex-1 min-w-0 flex items-center overflow-x-auto scrollbar-none py-1 -my-1 px-0.5 ${trackClassName}`}
      >
        {children}
      </div>

      {hasOverflow && (
        <button
          type="button"
          data-glass="control"
          onClick={handleScrollControlClick}
          aria-label={isAtEnd ? 'Scroll categories back to start' : scrollButtonLabel}
          title={isAtEnd ? 'Back to start' : 'More categories'}
          className="w-8 h-8 rounded-full text-slate-600 flex items-center justify-center cursor-pointer shrink-0 z-10 transition-transform active:scale-95"
        >
          <ChevronRight
            className={`w-4 h-4 stroke-[2.25] transition-transform duration-200 ${
              isAtEnd ? 'rotate-180' : ''
            }`}
          />
        </button>
      )}
    </div>
  );
}
