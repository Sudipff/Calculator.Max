'use client';

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';

interface FrostedMenuPortalProps {
  open: boolean;
  anchorRef: React.RefObject<HTMLElement | null>;
  onClose: () => void;
  widthClassName?: string;
  align?: 'right' | 'left';
  offsetY?: number;
  zIndexClassName?: string;
  ariaLabel?: string;
  /**
   * When true, renders children inside a transparent flex-col wrapper so multiple
   * sibling frosted cards (e.g. Note Editor menu + floating Color sub-card) can
   * each carry their own `data-frosted-glass="true"` surface.
   */
  composite?: boolean;
  className?: string;
  children: React.ReactNode;
}

interface MenuCoords {
  top: number;
  left: number;
  maxHeight: number;
  placement: 'bottom' | 'top';
  needsScroll: boolean;
}

const VIEWPORT_PADDING = 12;

export default function FrostedMenuPortal({
  open,
  anchorRef,
  onClose,
  widthClassName = 'w-52',
  align = 'right',
  offsetY = 8,
  zIndexClassName = 'z-[100030]',
  ariaLabel,
  composite = false,
  className = '',
  children,
}: FrostedMenuPortalProps) {
  const [mounted, setMounted] = useState(false);
  const [coords, setCoords] = useState<MenuCoords | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  // Measure anchor button + dynamic menu content and compute viewport-safe fixed coordinates
  useLayoutEffect(() => {
    if (!open || typeof window === 'undefined') {
      setCoords(null);
      return;
    }

    const updatePosition = () => {
      const anchor = anchorRef.current;
      const menuEl = menuRef.current;
      if (!anchor) return;

      const rawZoom = Number(document.documentElement.dataset.desktopZoom || '1');
      const activeZoom = Number.isFinite(rawZoom) && rawZoom > 0 ? rawZoom : 1;
      const rawRect = anchor.getBoundingClientRect();
      const rect = {
        top: rawRect.top / activeZoom,
        bottom: rawRect.bottom / activeZoom,
        left: rawRect.left / activeZoom,
        right: rawRect.right / activeZoom,
      };
      const vv = window.visualViewport;
      const vLeft = (vv?.offsetLeft ?? 0) / activeZoom;
      const vTop = (vv?.offsetTop ?? 0) / activeZoom;
      const vw = (vv?.width ?? window.innerWidth) / activeZoom;
      const vh = (vv?.height ?? window.innerHeight) / activeZoom;

      const menuWidth = menuEl?.offsetWidth || 224;
      const naturalHeight = menuEl?.scrollHeight || menuEl?.offsetHeight || 280;

      const spaceBelow = Math.max(0, vTop + vh - rect.bottom - offsetY - VIEWPORT_PADDING);
      const spaceAbove = Math.max(0, rect.top - vTop - offsetY - VIEWPORT_PADDING);

      const shouldFlipUp = spaceBelow < Math.min(naturalHeight, 240) && spaceAbove > spaceBelow;
      const placement: 'bottom' | 'top' = shouldFlipUp ? 'top' : 'bottom';

      const rawLeft = align === 'right' ? rect.right - menuWidth : rect.left;
      const left = Math.max(
        vLeft + VIEWPORT_PADDING,
        Math.min(rawLeft, vLeft + vw - menuWidth - VIEWPORT_PADDING)
      );

      const availableSpace = shouldFlipUp ? spaceAbove : spaceBelow;
      const maxHeight = Math.max(150, Math.min(vh * 0.78, availableSpace));
      const needsScroll = naturalHeight > maxHeight + 2;

      const top = shouldFlipUp
        ? Math.max(
            vTop + VIEWPORT_PADDING,
            rect.top - offsetY - Math.min(naturalHeight, maxHeight)
          )
        : Math.max(
            vTop + VIEWPORT_PADDING,
            Math.min(rect.bottom + offsetY, vTop + vh - VIEWPORT_PADDING - Math.min(naturalHeight, maxHeight))
          );

      setCoords((prev) => {
        if (
          prev &&
          Math.abs(prev.top - top) < 0.5 &&
          Math.abs(prev.left - left) < 0.5 &&
          Math.abs(prev.maxHeight - maxHeight) < 0.5 &&
          prev.placement === placement &&
          prev.needsScroll === needsScroll
        ) {
          return prev;
        }
        return { top, left, maxHeight, placement, needsScroll };
      });
    };

    updatePosition();
    const rafId = window.requestAnimationFrame(updatePosition);
    // Track short parent slide-in transitions (e.g. Note Editor sliding in) so anchor rect stays locked
    const settleTimer = window.setTimeout(updatePosition, 300);

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        updatePosition();
      });
      if (menuRef.current) resizeObserver.observe(menuRef.current);
      if (anchorRef.current) resizeObserver.observe(anchorRef.current);
    }

    const vv = window.visualViewport;
    window.addEventListener('resize', updatePosition, { passive: true });
    window.addEventListener('scroll', updatePosition, { passive: true, capture: true });
    window.addEventListener('calcmax:desktop-zoom', updatePosition, { passive: true });
    vv?.addEventListener('resize', updatePosition, { passive: true });
    vv?.addEventListener('scroll', updatePosition, { passive: true });

    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(settleTimer);
      resizeObserver?.disconnect();
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
      window.removeEventListener('calcmax:desktop-zoom', updatePosition);
      vv?.removeEventListener('resize', updatePosition);
      vv?.removeEventListener('scroll', updatePosition);
    };
  }, [open, anchorRef, align, offsetY, children]);

  // Dismiss on outside pointerdown or Escape key
  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (menuRef.current?.contains(target)) return;
      if (anchorRef.current?.contains(target)) return;
      onClose();
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };

    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, anchorRef, onClose]);

  if (!mounted || typeof document === 'undefined') {
    return null;
  }

  const originClass =
    align === 'left'
      ? coords?.placement === 'top'
        ? 'origin-bottom-left'
        : 'origin-top-left'
      : coords?.placement === 'top'
      ? 'origin-bottom-right'
      : 'origin-top-right';

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          ref={menuRef}
          role={composite ? undefined : 'menu'}
          aria-label={ariaLabel}
          data-frosted-menu-portal="true"
          data-frosted-glass={composite ? undefined : 'true'}
          data-glass={composite ? undefined : 'dropdown'}
          initial={{ opacity: 0, scale: 0.94, y: coords?.placement === 'top' ? 6 : -6 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.94, y: coords?.placement === 'top' ? 6 : -6 }}
          transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
          onClick={(e) => e.stopPropagation()}
          style={{
            position: 'fixed',
            top: coords ? `${coords.top}px` : '-9999px',
            left: coords ? `${coords.left}px` : '-9999px',
            maxHeight: coords ? `${coords.maxHeight}px` : '78dvh',
            visibility: coords ? 'visible' : 'hidden',
          }}
          className={`${widthClassName} ${zIndexClassName} ${
            coords?.needsScroll ? 'overflow-y-auto overscroll-contain' : 'overflow-visible'
          } ${originClass} ${
            composite
              ? 'flex flex-col gap-2'
              : 'rounded-2xl py-1.5'
          } ${className}`}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
