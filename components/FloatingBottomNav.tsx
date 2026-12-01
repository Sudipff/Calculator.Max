'use client';

import React from 'react';
import { Home, Clock, Search, StickyNote, ListTodo } from 'lucide-react';
import { LayoutGroup, motion } from 'motion/react';
import { GPU_STYLE, SPRING_PILL, SPRING_SCREEN, SPRING_SNAPPY } from '@/lib/motion';

export type BottomNavKey = 'home' | 'history' | 'search' | 'notes' | 'tasks';

export interface FloatingBottomNavProps {
  activeKey: BottomNavKey | null;
  onSelectHome: () => void;
  onSelectHistory: () => void;
  onSelectSearch: () => void;
  onSelectNotes: () => void;
  onSelectTasks: () => void;
}

interface NavTabConfig {
  key: BottomNavKey;
  label: string;
  ariaLabel: string;
  Icon: React.ComponentType<{ className?: string }>;
  onSelect: () => void;
}

export default function FloatingBottomNav({
  activeKey,
  onSelectHome,
  onSelectHistory,
  onSelectSearch,
  onSelectNotes,
  onSelectTasks,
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
      key: 'search',
      label: 'Search',
      ariaLabel: 'Search Tools',
      Icon: Search,
      onSelect: onSelectSearch,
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

  return (
    <motion.div
      key="floating-bottom-nav"
      data-floating-bottom-nav-wrapper="true"
      initial={{ y: 84, opacity: 0, scale: 0.96 }}
      animate={{ y: 0, opacity: 1, scale: 1 }}
      exit={{ y: 84, opacity: 0, scale: 0.96 }}
      transition={SPRING_SCREEN}
      style={GPU_STYLE}
      className="fixed inset-x-0 bottom-0 z-40 pointer-events-none bg-transparent flex justify-center px-3.5 sm:px-5 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
    >
      <nav
        aria-label="Primary Bottom Navigation"
        data-floating-bottom-nav="true"
        className="pointer-events-auto relative w-full max-w-[440px] rounded-full px-1.5 py-1.5"
      >
        <LayoutGroup id="fluid-bottom-nav-group">
          <div className="relative flex h-[50px] w-full items-center justify-around">
            {tabs.map(({ key, label, ariaLabel, Icon, onSelect }) => {
              const isActive = activeKey === key;

              return (
                <motion.button
                  key={key}
                  type="button"
                  data-motion-control="true"
                  whileTap={{ scale: 0.94 }}
                  transition={SPRING_SNAPPY}
                  onClick={onSelect}
                  aria-label={ariaLabel}
                  aria-current={isActive ? 'page' : undefined}
                  data-nav-active={isActive ? 'true' : 'false'}
                  className="floating-nav-item relative flex-1 h-[48px] flex flex-col items-center justify-center gap-0.5 rounded-full cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/70"
                >
                  {/* Fluid 120Hz Sliding Pill Indicator */}
                  {isActive && (
                    <motion.span
                      layoutId="fluid-bottom-nav-pill"
                      transition={SPRING_PILL}
                      style={GPU_STYLE}
                      className="floating-nav-pill pointer-events-none absolute inset-x-1 inset-y-0.5 rounded-full"
                      aria-hidden="true"
                    >
                      <span className="floating-nav-pill-bar absolute bottom-[2px] left-1/2 -translate-x-1/2 h-[2.5px] w-7 rounded-full" />
                    </motion.span>
                  )}

                  {/* Tab Icon */}
                  <motion.span
                    animate={{
                      y: isActive ? -1 : 0,
                      scale: isActive ? 1.07 : 1,
                    }}
                    transition={SPRING_SNAPPY}
                    style={GPU_STYLE}
                    className="floating-nav-icon relative z-10 flex items-center justify-center"
                  >
                    <Icon
                      className={`w-[20px] h-[20px] transition-colors duration-150 ${
                        isActive ? 'stroke-[2.4]' : 'stroke-[2]'
                      }`}
                    />
                  </motion.span>

                  {/* Tab Label */}
                  <span
                    className={`floating-nav-label relative z-10 text-[11px] leading-none tracking-[0.01em] transition-colors duration-150 ${
                      isActive ? 'font-bold' : 'font-semibold'
                    }`}
                  >
                    {label}
                  </span>
                </motion.button>
              );
            })}
          </div>
        </LayoutGroup>
      </nav>
    </motion.div>
  );
}
