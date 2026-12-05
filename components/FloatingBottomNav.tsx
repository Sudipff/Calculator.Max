'use client';

import React from 'react';
import { Home, Clock, ReceiptText, StickyNote, ListTodo } from 'lucide-react';
import { motion } from 'motion/react';
import { GPU_STYLE, SPRING_PILL } from '@/lib/motion';

export type BottomNavKey = 'home' | 'history' | 'bill' | 'notes' | 'tasks';

export interface FloatingBottomNavProps {
  activeKey: BottomNavKey | null;
  onSelectHome: () => void;
  onSelectHistory: () => void;
  onSelectBill: () => void;
  onSelectNotes: () => void;
  onSelectTasks: () => void;
  onPrefetchTab?: (key: BottomNavKey) => void;
}

interface NavTabConfig {
  key: BottomNavKey;
  label: string;
  ariaLabel: string;
  Icon: React.ComponentType<{ className?: string }>;
  onSelect: () => void;
}

const FloatingBottomNav = React.memo(function FloatingBottomNav({
  activeKey,
  onSelectHome,
  onSelectHistory,
  onSelectBill,
  onSelectNotes,
  onSelectTasks,
  onPrefetchTab,
}: FloatingBottomNavProps) {
  const tabs: NavTabConfig[] = [
    {
      key: 'home',
      label: 'Home',
      ariaLabel: 'Home Dashboard',
      Icon: Home,
      onSelect: onSelectHome,
    },
    {
      key: 'history',
      label: 'History',
      ariaLabel: 'Calculation History',
      Icon: Clock,
      onSelect: onSelectHistory,
    },
    {
      key: 'bill',
      label: 'Bill',
      ariaLabel: 'POS Billing & Inventory',
      Icon: ReceiptText,
      onSelect: onSelectBill,
    },
    {
      key: 'notes',
      label: 'Notes',
      ariaLabel: 'Notes Manager',
      Icon: StickyNote,
      onSelect: onSelectNotes,
    },
    {
      key: 'tasks',
      label: 'Tasks',
      ariaLabel: 'Tasks Manager',
      Icon: ListTodo,
      onSelect: onSelectTasks,
    },
  ];

  const activeIndex = tabs.findIndex((t) => t.key === activeKey);

  return (
    <div
      data-floating-bottom-nav-wrapper="true"
      className="fixed inset-x-0 bottom-0 z-[60] w-full pointer-events-none bg-transparent flex justify-center px-2 sm:px-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))]"
    >
      <nav
        aria-label="Primary Bottom Navigation"
        data-floating-bottom-nav="true"
        className="pointer-events-auto relative w-full max-w-[540px] sm:max-w-[580px] rounded-full px-1.5 sm:px-2.5 py-1.5 overflow-hidden select-none bg-white/70 dark:bg-slate-900/75 backdrop-blur-[10px]"
      >
        <div className="relative grid grid-cols-5 h-[54px] w-full items-center">
          {/* Persistent GPU-Accelerated 120Hz Sliding Pill Indicator (Zero layout shift or FLIP scale jump) */}
          {activeIndex >= 0 && (
            <motion.div
              aria-hidden="true"
              initial={false}
              animate={{ x: `${activeIndex * 100}%` }}
              transition={SPRING_PILL}
              style={GPU_STYLE}
              className="pointer-events-none absolute inset-y-0.5 left-0 w-1/5 px-1 z-0"
            >
              <div className="floating-nav-pill relative w-full h-full rounded-full">
                <span className="floating-nav-pill-bar absolute bottom-[3px] left-1/2 -translate-x-1/2 h-[2.5px] w-8 rounded-full" />
              </div>
            </motion.div>
          )}

          {tabs.map(({ key, label, ariaLabel, Icon, onSelect }) => {
            const isActive = activeKey === key;

            return (
              <button
                key={key}
                type="button"
                data-motion-control="true"
                onClick={onSelect}
                onPointerEnter={() => onPrefetchTab?.(key)}
                onPointerDown={() => onPrefetchTab?.(key)}
                onFocus={() => onPrefetchTab?.(key)}
                aria-label={ariaLabel}
                aria-current={isActive ? 'page' : undefined}
                data-nav-active={isActive ? 'true' : 'false'}
                className="floating-nav-item group relative z-10 w-full h-[52px] min-h-[50px] flex items-center justify-center rounded-full cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/70"
              >
                <span className="flex flex-col items-center justify-center gap-1 w-full h-full transition-transform duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] group-active:scale-[0.92]">
                  {/* Tab Icon */}
                  <span
                    className={`floating-nav-icon relative z-10 flex items-center justify-center transition-transform duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                      isActive ? '-translate-y-0.5 scale-[1.08]' : 'translate-y-0 scale-100'
                    }`}
                  >
                    <Icon
                      className={`w-[22px] h-[22px] transition-colors duration-150 ${
                        isActive ? 'stroke-[2.5]' : 'stroke-[2.1]'
                      }`}
                    />
                  </span>

                  {/* Tab Label (Constant font-semibold weight prevents horizontal width shift on tab change) */}
                  <span className="floating-nav-label relative z-10 text-[11.5px] font-semibold leading-none tracking-[0.01em] transition-colors duration-150">
                    {label}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
});

export default FloatingBottomNav;
