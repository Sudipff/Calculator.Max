'use client';

/**
 * TEMPORARY MODULAR GLASSMORPHISM LAB
 * -----------------------------------
 * Self-contained live testing section for tuning `--glass-chrome-opacity` and
 * `--glass-chrome-blur` across the sticky header, fixed bottom navigation bar,
 * and all search bars in real time.
 *
 * CLEAN REMOVAL GUIDE (zero impact on core glassmorphism):
 * 1. Copy your chosen final defaults into `:root` in `app/globals.css`
 *    (`--glass-chrome-opacity` and `--glass-chrome-blur`).
 * 2. Delete this file (`components/GlassmorphismLabSection.tsx`).
 * 3. Remove the single import & `<GlassmorphismLabSection />` mount line in
 *    `components/ProfileSettingsView.tsx` and the optional pre-paint hydration
 *    snippet in `app/layout.tsx`.
 */

import React, { useCallback, useEffect, useState } from 'react';
import { RotateCcw, Search, SlidersHorizontal } from 'lucide-react';
import { motion } from 'motion/react';
import { GPU_STYLE, SPRING_SNAPPY } from '@/lib/motion';

export const GLASS_TUNING_STORAGE_KEY = 'calcmax-glass-tuning-v2';
export const DEFAULT_GLASS_OPACITY = 0;
export const DEFAULT_GLASS_BLUR = 19;

const MIN_OPACITY = 0;
const MAX_OPACITY = 1;
const MIN_BLUR = 0;
const MAX_BLUR = 32;

function clampOpacity(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_GLASS_OPACITY;
  return Math.min(MAX_OPACITY, Math.max(MIN_OPACITY, Math.round(value * 100) / 100));
}

function clampBlur(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_GLASS_BLUR;
  return Math.min(MAX_BLUR, Math.max(MIN_BLUR, Math.round(value)));
}

function applyGlassVarsToDocument(opacity: number, blur: number) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement.style;
  root.setProperty('--glass-chrome-opacity', String(opacity));
  root.setProperty('--glass-chrome-blur', `${blur}px`);
}

function clearGlassVarsFromDocument() {
  if (typeof document === 'undefined') return;
  const root = document.documentElement.style;
  root.removeProperty('--glass-chrome-opacity');
  root.removeProperty('--glass-chrome-blur');
}

function readSavedGlassTuning(): { opacity: number; blur: number } {
  if (typeof window === 'undefined') {
    return { opacity: DEFAULT_GLASS_OPACITY, blur: DEFAULT_GLASS_BLUR };
  }
  try {
    const raw = window.localStorage.getItem(GLASS_TUNING_STORAGE_KEY);
    if (!raw) {
      return { opacity: DEFAULT_GLASS_OPACITY, blur: DEFAULT_GLASS_BLUR };
    }
    const parsed = JSON.parse(raw) as { opacity?: unknown; blur?: unknown };
    return {
      opacity:
        typeof parsed?.opacity === 'number'
          ? clampOpacity(parsed.opacity)
          : DEFAULT_GLASS_OPACITY,
      blur:
        typeof parsed?.blur === 'number'
          ? clampBlur(parsed.blur)
          : DEFAULT_GLASS_BLUR,
    };
  } catch {
    return { opacity: DEFAULT_GLASS_OPACITY, blur: DEFAULT_GLASS_BLUR };
  }
}

export default function GlassmorphismLabSection() {
  const [opacity, setOpacity] = useState<number>(DEFAULT_GLASS_OPACITY);
  const [blur, setBlur] = useState<number>(DEFAULT_GLASS_BLUR);

  const isDefault =
    Math.abs(opacity - DEFAULT_GLASS_OPACITY) < 0.005 &&
    blur === DEFAULT_GLASS_BLUR;

  useEffect(() => {
    const saved = readSavedGlassTuning();
    setOpacity(saved.opacity);
    setBlur(saved.blur);
    if (
      Math.abs(saved.opacity - DEFAULT_GLASS_OPACITY) >= 0.005 ||
      saved.blur !== DEFAULT_GLASS_BLUR
    ) {
      applyGlassVarsToDocument(saved.opacity, saved.blur);
    }

    const handleStorage = (event: StorageEvent) => {
      if (event.key !== GLASS_TUNING_STORAGE_KEY) return;
      if (!event.newValue) {
        clearGlassVarsFromDocument();
        setOpacity(DEFAULT_GLASS_OPACITY);
        setBlur(DEFAULT_GLASS_BLUR);
        return;
      }
      const next = readSavedGlassTuning();
      setOpacity(next.opacity);
      setBlur(next.blur);
      applyGlassVarsToDocument(next.opacity, next.blur);
    };

    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  const persistAndApply = useCallback((nextOpacity: number, nextBlur: number) => {
    const safeOpacity = clampOpacity(nextOpacity);
    const safeBlur = clampBlur(nextBlur);
    setOpacity(safeOpacity);
    setBlur(safeBlur);
    applyGlassVarsToDocument(safeOpacity, safeBlur);
    try {
      window.localStorage.setItem(
        GLASS_TUNING_STORAGE_KEY,
        JSON.stringify({ opacity: safeOpacity, blur: safeBlur })
      );
    } catch {
      // Ignore storage quota / privacy mode restrictions
    }
  }, []);

  const handleOpacityChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const pct = Number(event.target.value);
    persistAndApply(pct / 100, blur);
  };

  const handleBlurChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const nextPx = Number(event.target.value);
    persistAndApply(opacity, nextPx);
  };

  const handleReset = () => {
    setOpacity(DEFAULT_GLASS_OPACITY);
    setBlur(DEFAULT_GLASS_BLUR);
    clearGlassVarsFromDocument();
    try {
      window.localStorage.removeItem(GLASS_TUNING_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  };

  const opacityPercent = Math.round(opacity * 100);

  return (
    <section
      aria-labelledby="profile-glassmorphism-lab"
      data-temporary-glass-lab="true"
      className="space-y-2.5"
    >
      <div className="px-1 flex items-center justify-between gap-2">
        <h4
          id="profile-glassmorphism-lab"
          className="text-[13px] sm:text-sm font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-300"
        >
          Glassmorphism Lab
        </h4>
        <span className="text-xs font-bold uppercase tracking-wide text-blue-700 dark:text-sky-300 bg-blue-100/85 dark:bg-sky-950/70 border border-blue-200/80 dark:border-sky-500/40 px-2.5 py-0.5 rounded-md">
          Live Preview
        </span>
      </div>

      <div
        data-glass="surface"
        className="bg-white/60 dark:bg-slate-900/75 rounded-2xl border border-white/80 dark:border-slate-700/70 shadow-[0_2px_12px_rgba(15,23,42,0.03)] p-4 sm:p-5 space-y-4"
      >
        {/* Header Row + One-Tap Reset */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-cyan-500 to-blue-600 text-white shadow-sm shadow-cyan-500/25 flex items-center justify-center shrink-0">
              <SlidersHorizontal className="w-[18px] h-[18px]" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-base sm:text-[17px] font-semibold text-slate-900 dark:text-slate-100 truncate">
                Header, Nav &amp; Search Glass
              </p>
              <p className="text-[13px] sm:text-sm text-slate-600 dark:text-slate-400 leading-snug">
                Sets scrolled peak opacity &amp; blur (0–120px scroll transition)
              </p>
            </div>
          </div>

          <motion.button
            type="button"
            data-motion-control="true"
            whileTap={{ scale: 0.94 }}
            transition={SPRING_SNAPPY}
            style={GPU_STYLE}
            onClick={handleReset}
            disabled={isDefault}
            aria-label="Reset glassmorphism opacity and blur to defaults"
            className="min-h-[44px] px-3.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200/90 dark:hover:bg-slate-700 disabled:opacity-45 disabled:cursor-not-allowed text-slate-800 dark:text-slate-100 text-[13.5px] sm:text-sm font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
          >
            <RotateCcw className="w-4 h-4" />
            <span>Reset</span>
          </motion.button>
        </div>

        {/* Compact Live Glass Preview Swatch (directly binds to live CSS variables) */}
        <div
          aria-hidden="true"
          className="relative rounded-2xl overflow-hidden p-3 bg-gradient-to-r from-sky-400 via-indigo-500 to-rose-400 select-none"
        >
          <div className="absolute inset-0 opacity-30 bg-[radial-gradient(circle_at_20%_25%,#ffffff_0px,transparent_40%),radial-gradient(circle_at_80%_75%,#fde68a_0px,transparent_45%)] pointer-events-none" />
          <div className="relative space-y-2">
            {/* Mock Sticky Header */}
            <div
              className="rounded-xl px-3 py-1.5 border border-white/40 flex items-center justify-between text-[11px] font-bold text-slate-900"
              style={{
                backgroundColor:
                  'rgba(var(--glass-chrome-rgb, 255, 255, 255), var(--glass-chrome-opacity, 0))',
                backdropFilter: 'blur(var(--glass-chrome-blur, 19px))',
                WebkitBackdropFilter: 'blur(var(--glass-chrome-blur, 19px))',
              }}
            >
              <span>Calculator Max</span>
              <span className="font-mono tabular-nums text-[10px] opacity-80">
                Header
              </span>
            </div>

            {/* Mock Search Bar */}
            <div
              className="rounded-xl px-3 py-1.5 border border-white/45 flex items-center gap-2 text-[11px] font-medium text-slate-800"
              style={{
                backgroundColor:
                  'rgba(var(--glass-chrome-rgb, 255, 255, 255), var(--glass-chrome-opacity, 0))',
                backdropFilter: 'blur(var(--glass-chrome-blur, 19px))',
                WebkitBackdropFilter: 'blur(var(--glass-chrome-blur, 19px))',
              }}
            >
              <Search className="w-3 h-3 shrink-0 opacity-75" />
              <span className="truncate">Search calculators, notes, tasks...</span>
            </div>

            {/* Mock Floating Bottom Nav */}
            <div className="flex justify-center pt-0.5">
              <div
                className="w-4/5 rounded-full px-3 py-1 border border-white/50 flex items-center justify-around text-[10px] font-bold text-slate-900"
                style={{
                  backgroundColor:
                    'rgba(var(--glass-chrome-rgb, 255, 255, 255), var(--glass-chrome-opacity, 0))',
                  backdropFilter: 'blur(var(--glass-chrome-blur, 19px))',
                  WebkitBackdropFilter: 'blur(var(--glass-chrome-blur, 19px))',
                }}
              >
                <span className="text-rose-600">Home</span>
                <span>History</span>
                <span>Search</span>
                <span>Notes</span>
              </div>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-6">
          {/* Opacity Slider */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="glass-lab-opacity-slider"
                className="text-sm sm:text-[15px] font-bold text-slate-800 dark:text-slate-100"
              >
                Scrolled Peak Opacity
              </label>
              <span className="font-mono tabular-nums text-[13.5px] sm:text-sm font-extrabold text-blue-700 dark:text-sky-400">
                {opacityPercent}% · {opacity.toFixed(2)}
              </span>
            </div>
            <div className="min-h-[44px] flex items-center">
              <input
                id="glass-lab-opacity-slider"
                type="range"
                min={0}
                max={100}
                step={1}
                value={opacityPercent}
                onChange={handleOpacityChange}
                aria-label="Adjust scrolled peak frosted glass background opacity"
                className="w-full h-2 rounded-full cursor-pointer accent-blue-600"
              />
            </div>
            <div className="flex justify-between text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums">
              <span>0% Clear</span>
              <span>Default 0%</span>
              <span>100% Solid</span>
            </div>
          </div>

          {/* Backdrop Blur Slider */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="glass-lab-blur-slider"
                className="text-sm sm:text-[15px] font-bold text-slate-800 dark:text-slate-100"
              >
                Scrolled Peak Blur
              </label>
              <span className="font-mono tabular-nums text-[13.5px] sm:text-sm font-extrabold text-blue-700 dark:text-sky-400">
                {blur}px
              </span>
            </div>
            <div className="min-h-[44px] flex items-center">
              <input
                id="glass-lab-blur-slider"
                type="range"
                min={MIN_BLUR}
                max={MAX_BLUR}
                step={1}
                value={blur}
                onChange={handleBlurChange}
                aria-label="Adjust frosted glass backdrop blur radius"
                className="w-full h-2 rounded-full cursor-pointer accent-blue-600"
              />
            </div>
            <div className="flex justify-between text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums">
              <span>0px Sharp</span>
              <span>Default 19px</span>
              <span>32px Deep</span>
            </div>
          </div>
        </div>

        {/* Live Token Summary for easy copy when finalizing */}
        <div className="rounded-xl bg-slate-100/80 dark:bg-slate-800/80 border border-slate-200/70 dark:border-slate-700/70 px-3.5 py-2.5 flex items-center justify-between gap-2 text-[13px] sm:text-sm">
          <span className="font-semibold text-slate-600 dark:text-slate-300">Active CSS Tokens</span>
          <code className="font-mono tabular-nums font-bold text-slate-900 dark:text-white">
            opacity: {opacity.toFixed(2)} · blur: {blur}px
          </code>
        </div>
      </div>
    </section>
  );
}
