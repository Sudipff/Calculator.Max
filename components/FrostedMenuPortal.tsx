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
}

const VIEWPORT_PADDING = 10;

export default function FrostedMenuPortal({
  open,
  anchorRef,
  onClose,
  widthClassName = 'w-52',
  align = 'right',
  offsetY = 8,
  zIndexClassName = 'z-[100020]',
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

  // Measure anchor button and compute viewport-safe fixed coordinates
  useLayoutEffect(() => {
    if (!open || typeof window === 'undefined') {
      setCoords(null);
      return;
    }

    const updatePosition = () => {
      const anchor = anchorRef.current;
      if (!anchor) return;

      const rect = anchor.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const menuWidth = menuRef.current?.offsetWidth || 216;
      const measuredHeight = menuRef.current?.offsetHeight || 280;

      const spaceBelow = vh - rect.bottom - offsetY - VIEWPORT_PADDING;
      const spaceAbove = rect.top - offsetY - VIEWPORT_PADDING;

      const shouldFlipUp = spaceBelow < Math.min(measuredHeight, 220) && spaceAbove > spaceBelow;
      const placement: 'bottom' | 'top' = shouldFlipUp ? 'top' : 'bottom';

      let left = align === 'right' ? rect.right - menuWidth : rect.left;
      left = Math.max(VIEWPORT_PADDING, Math.min(left, vw - menuWidth - VIEWPORT_PADDING));

      const maxHeight = Math.max(160, Math.min(vh * 0.72, shouldFlipUp ? spaceAbove : spaceBelow));
      const top = shouldFlipUp
        ? Math.max(VIEWPORT_PADDING, rect.top - offsetY - Math.min(measuredHeight, maxHeight))
        : Math.min(vh - VIEWPORT_PADDING - 120, rect.bottom + offsetY);

      setCoords({ top, left, maxHeight, placement });
    };

    updatePosition();
    // Re-measure on the next frame once menu DOM has painted with true offsetWidth/Height
    const rafId = window.requestAnimationFrame(updatePosition);

    window.addEventListener('resize', updatePosition, { passive: true });
    window.addEventListener('scroll', updatePosition, { passive: true, capture: true });
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open, anchorRef, align, offsetY]);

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
            maxHeight: coords ? `${coords.maxHeight}px` : '75dvh',
            visibility: coords ? 'visible' : 'hidden',
          }}
          className={`${widthClassName} ${zIndexClassName} overflow-y-auto overscroll-contain ${
            coords?.placement === 'top' ? 'origin-bottom-right' : 'origin-top-right'
          } ${
            composite
              ? 'space-y-2'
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
