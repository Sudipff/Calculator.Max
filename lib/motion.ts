import type { Transition } from 'motion/react';

/**
 * Unified 120Hz High-Refresh-Rate Motion Tokens for Calculator Max.
 * Every transition animates GPU-composited properties only (transform, opacity)
 * with critically-damped springs and silky deceleration curves tuned for 8.33ms frames.
 */
export const EASE_120HZ = [0.22, 1, 0.36, 1] as const;
export const EASE_EXIT_120HZ = [0.4, 0, 1, 1] as const;

export const SPRING_SCREEN: Transition = {
  type: 'spring',
  stiffness: 440,
  damping: 36,
  mass: 0.72,
};

export const SPRING_MODAL: Transition = {
  type: 'spring',
  stiffness: 500,
  damping: 36,
  mass: 0.68,
};

export const SPRING_SHEET: Transition = {
  type: 'spring',
  stiffness: 420,
  damping: 35,
  mass: 0.75,
};

export const SPRING_PILL: Transition = {
  type: 'spring',
  stiffness: 520,
  damping: 36,
  mass: 0.7,
};

export const SPRING_SNAPPY: Transition = {
  type: 'spring',
  stiffness: 560,
  damping: 34,
  mass: 0.6,
};

export const BACKDROP_TRANSITION: Transition = {
  duration: 0.18,
  ease: EASE_120HZ,
};

export const FAST_FADE_TRANSITION: Transition = {
  duration: 0.16,
  ease: EASE_120HZ,
};

export const TAB_PANEL_TRANSITION: Transition = {
  duration: 0.2,
  ease: EASE_120HZ,
};

export const GPU_STYLE = {
  willChange: 'transform, opacity' as const,
};
