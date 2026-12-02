'use client';

import React from 'react';
import Image from 'next/image';

interface AppLoadingScreenProps {
  /** 'startup' renders opaque immediately for SSR/hydration; 'update' plays a silky GPU entrance transition */
  mode?: 'startup' | 'update';
  /** Explicit theme override when available; falls back to Tailwind dark: classes for SSR parity */
  themeMode?: 'light' | 'dark';
  /** Optional status caption displayed beneath the orbital spinner */
  statusText?: string;
  /** Optional aria-label for screen readers */
  ariaLabel?: string;
  /** Z-index utility class */
  zIndexClassName?: string;
  /** Whether pointer events should pass through (e.g. startup splash) */
  pointerEventsNone?: boolean;
}

/**
 * Hardware-accelerated Calculator Max loading screen.
 * Uses pure CSS compositor-thread keyframes (transform & opacity only) so the
 * circular orbital spinner stays locked at 60/120Hz with zero stutter even
 * during Service Worker updates, cache purging, or React hydration.
 */
export default function AppLoadingScreen({
  mode = 'startup',
  themeMode,
  statusText,
  ariaLabel = 'Calculator Max loading screen',
  zIndexClassName = 'z-[100010]',
  pointerEventsNone = false,
}: AppLoadingScreenProps) {
  const isUpdate = mode === 'update';
  const forceDark = themeMode === 'dark';
  const forceLight = themeMode === 'light';

  const bgSurfaceClass = forceDark
    ? 'bg-[#080d1a] text-white'
    : forceLight
    ? 'bg-[#eaf0f8] text-slate-900'
    : 'bg-[#eaf0f8] dark:bg-[#080d1a] text-slate-900 dark:text-white';

  const cardSurfaceClass = forceDark
    ? 'bg-slate-900/95 border-slate-700/70 shadow-[0_16px_40px_rgba(2,6,23,0.65)]'
    : forceLight
    ? 'bg-white/95 border-white shadow-[0_16px_40px_rgba(37,99,235,0.14)]'
    : 'bg-white/95 dark:bg-slate-900/95 border-white dark:border-slate-700/70 shadow-[0_16px_40px_rgba(37,99,235,0.14)] dark:shadow-[0_16px_40px_rgba(2,6,23,0.65)]';

  const statusTextClass = forceDark
    ? 'text-slate-300'
    : forceLight
    ? 'text-slate-600'
    : 'text-slate-600 dark:text-slate-300';

  const eyebrowClass = forceDark
    ? 'text-blue-400'
    : forceLight
    ? 'text-blue-600'
    : 'text-blue-600 dark:text-blue-400';

  const titleClass = forceDark
    ? 'text-white'
    : forceLight
    ? 'text-slate-900'
    : 'text-slate-900 dark:text-white';

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={ariaLabel}
      data-loading-screen="true"
      data-loading-mode={mode}
      className={`calcmax-loading-overlay fixed inset-0 ${zIndexClassName} flex flex-col items-center justify-between px-6 py-10 select-none overflow-hidden ${bgSurfaceClass} ${
        isUpdate ? 'calcmax-loading-enter' : ''
      } ${pointerEventsNone ? 'pointer-events-none' : ''}`}
    >
      {/* Soft ambient liquid-glass radial aura (static painted layer, zero repaint cost) */}
      <div
        aria-hidden="true"
        className="calcmax-loading-mesh absolute inset-0 pointer-events-none"
      />

      <div className="h-12 shrink-0" aria-hidden="true" />

      {/* Centered Logo + Pure GPU-Composited Circular Orbital Spinner */}
      <div
        className={`relative z-10 flex flex-col items-center justify-center gap-6 ${
          isUpdate ? 'calcmax-loading-hero-enter' : ''
        }`}
      >
        <div className="relative w-[124px] h-[124px] flex items-center justify-center">
          {/* Soft breathing radial halo */}
          <span
            aria-hidden="true"
            className="calcmax-loading-halo absolute -inset-3 rounded-full pointer-events-none"
          />

          {/* Subtle static track ring for crisp geometry */}
          <span
            aria-hidden="true"
            className={`absolute inset-0 rounded-full border-[3px] pointer-events-none ${
              forceDark
                ? 'border-blue-400/12'
                : forceLight
                ? 'border-blue-600/10'
                : 'border-blue-600/10 dark:border-blue-400/12'
            }`}
          />

          {/* Pure GPU-composited smooth conic-gradient orbital spinner */}
          <span
            aria-hidden="true"
            className="calcmax-orbital-ring absolute inset-0 rounded-full pointer-events-none"
          />

          {/* Elevated App Logo Badge */}
          <div
            className={`relative z-10 w-[86px] h-[86px] rounded-[26px] border flex items-center justify-center p-2.5 ${cardSurfaceClass}`}
          >
            <Image
              src="/pwa-192x192.png"
              alt="Calculator Max Logo"
              width={64}
              height={64}
              priority
              loading="eager"
              className="w-16 h-16 rounded-2xl object-contain"
              referrerPolicy="no-referrer"
            />
          </div>
        </div>

        {statusText && (
          <p className={`text-[15px] font-bold tracking-tight tabular-nums ${statusTextClass}`}>
            {statusText}
          </p>
        )}
      </div>

      {/* Bottom Brand Wordmark */}
      <div
        className={`relative z-10 w-full flex flex-col items-center justify-end pb-4 sm:pb-6 text-center ${
          isUpdate ? 'calcmax-loading-brand-enter' : ''
        }`}
      >
        <p className={`text-[11px] font-bold uppercase tracking-[0.22em] mb-1 ${eyebrowClass}`}>
          Smart Retail &amp; Math Suite
        </p>
        <p className={`text-2xl sm:text-3xl font-extrabold tracking-tight leading-tight m-0 ${titleClass}`}>
          Calculator Max
        </p>
      </div>
    </div>
  );
}
