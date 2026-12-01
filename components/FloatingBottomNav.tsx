'use client';

import React from 'react';
import { Home, Clock, Search, FileText, ListTodo } from 'lucide-react';
import { LayoutGroup, motion } from 'motion/react';

export type BottomNavKey = 'home' | 'history' | 'search' | 'notes' | 'tasks';

export interface FloatingBottomNavProps {
  activeKey: BottomNavKey | null;
  onSelectHome: () => void;
  onSelectHistory: () => void;
  onSelectSearch: () => void;
  onSelectNotes: () => void;
  onSelectTasks: () => void;
}

interface NavItemConfig {
  key: BottomNavKey;
  label: string;
  Icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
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
  const items: NavItemConfig[] = [
    { key: 'home', label: 'Home', Icon: Home, onSelect: onSelectHome },
    { key: 'history', label: 'History', Icon: Clock, onSelect: onSelectHistory },
    { key: 'search', label: 'Search', Icon: Search, onSelect: onSelectSearch },
    { key: 'notes', label: 'Notes', Icon: FileText, onSelect: onSelectNotes },
    { key: 'tasks', label: 'Tasks', Icon: ListTodo, onSelect: onSelectTasks },
  ];

  return (
    <div className="fixed bottom-0 left-0 right-0 z-40 pointer-events-none px-3 sm:px-4 pb-[calc(0.6rem+env(safe-area-inset-bottom))] pt-1 flex justify-center">
      <LayoutGroup id="calcmax-fluid-bottom-nav">
        <nav
          data-floating-bottom-nav="true"
          aria-label="Primary bottom navigation"
          className="pointer-events-auto relative w-full max-w-[440px] sm:max-w-[500px] h-[60px] rounded-full border shadow-[0_12px_32px_rgba(10,12,22,0.34),0_2px_8px_rgba(10,12,22,0.2)] px-1.5 overflow-hidden select-none"
        >
          {/* Subtle glowing crimson base hairline across the dock */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute bottom-0 left-5 right-5 h-[2px] rounded-full bg-gradient-to-r from-transparent via-[#ff1e42]/55 to-transparent"
          />

          <div className="relative z-10 grid grid-cols-5 items-center h-full">
            {items.map(({ key, label, Icon, onSelect }) => {
              const isActive = activeKey === key;

              return (
                <button
                  key={key}
                  type="button"
                  onClick={onSelect}
                  aria-current={isActive ? 'page' : undefined}
                  className="relative h-[48px] flex flex-col items-center justify-center rounded-full cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ff2b4e]/70"
                >
                  {/* Fluid Sliding Pill Background Indicator */}
                  {isActive && (
                    <motion.span
                      layoutId="fluid-bottom-nav-pill"
                      transition={{
                        type: 'spring',
                        stiffness: 390,
                        damping: 30,
                        mass: 0.85,
                      }}
                      className="floating-nav-pill absolute inset-x-1 inset-y-0.5 rounded-full pointer-events-none"
                    >
                      {/* Crisp bottom glowing highlight anchored to the sliding pill */}
                      <span
                        aria-hidden="true"
                        className="absolute -bottom-[3px] left-1/2 -translate-x-1/2 w-7 h-[2.5px] rounded-full bg-[#ff2449] shadow-[0_0_10px_#ff2449]"
                      />
                    </motion.span>
                  )}

                  {/* Icon + Active Micro-Dot + Label */}
                  <motion.span
                    animate={{
                      y: isActive ? -1 : 0,
                      scale: isActive ? 1.08 : 1,
                    }}
                    transition={{ type: 'spring', stiffness: 450, damping: 28 }}
                    className={`relative z-10 flex items-center justify-center transition-colors duration-200 ${
                      isActive
                        ? 'text-[#ff2449] drop-shadow-[0_0_8px_rgba(255,36,73,0.5)]'
                        : 'text-white/80 hover:text-white'
                    }`}
                  >
                    <Icon
                      className="w-[19px] h-[19px]"
                      strokeWidth={isActive ? 2.4 : 1.9}
                    />
                  </motion.span>

                  <span
                    className={`relative z-10 mt-0.5 flex items-center gap-1 text-[10px] leading-none tracking-tight transition-colors duration-200 ${
                      isActive
                        ? 'text-[#ff3b5c] font-bold'
                        : 'text-white/75 font-medium'
                    }`}
                  >
                    {label}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>
      </LayoutGroup>
    </div>
  );
}
