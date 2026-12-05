'use client';

import React, { useMemo } from 'react';
import {
  CalendarDays,
  Calculator,
  Wallet,
  Tag,
  ShoppingCart,
  Heart,
  Scale,
  Ruler,
  Globe,
  ArrowUpDown,
  NotebookPen,
  ListChecks,
  ChevronRight,
} from 'lucide-react';
import type { NoteItem } from '../lib/types/notes-tasks';

export type DashboardTargetTab =
  | 'age'
  | 'calculator'
  | 'emi'
  | 'wishlist'
  | 'discount'
  | 'weight'
  | 'unit'
  | 'currency'
  | 'notes'
  | 'tasks';

interface DashboardHomeProps {
  searchQuery: string;
  onSearchChange: (value: string) => void;
  onSelectTool: (tab: DashboardTargetTab) => void;
  onPrefetchTool?: (tab: DashboardTargetTab) => void;
  notes: NoteItem[];
  tasksCount: number;
}

interface DashboardCardDef {
  id: DashboardTargetTab;
  tone: string;
  title: string;
  subtitle: string;
  keywords: string;
  cardBg: string;
  iconBg: string;
  iconText: string;
  icon: React.ComponentType<{ className?: string }>;
  secondaryIcon?: React.ComponentType<{ className?: string }>;
  secondaryIconClass?: string;
}

const ALL_CALCULATORS_CARDS: DashboardCardDef[] = [
  {
    id: 'age',
    tone: 'teal',
    title: 'Age Calculator',
    subtitle: 'Birthday to current date',
    keywords: 'age birthday date years months days countdown',
    cardBg: 'bg-gradient-to-br from-teal-100/95 via-cyan-50/90 to-sky-100/95 hover:from-teal-200/90 hover:to-cyan-100 border-teal-300/80',
    iconBg: 'bg-gradient-to-br from-teal-500 to-cyan-600 shadow-md shadow-teal-500/30',
    iconText: 'text-white',
    icon: CalendarDays,
  },
  {
    id: 'calculator',
    tone: 'blue',
    title: 'Scientific Calculator',
    subtitle: 'Complex functions, logic',
    keywords: 'scientific math sin cos tan log algebra exponent root',
    cardBg: 'bg-gradient-to-br from-blue-100/95 via-indigo-50/90 to-sky-100/95 hover:from-blue-200/90 hover:to-indigo-100 border-blue-300/80',
    iconBg: 'bg-gradient-to-br from-blue-500 to-indigo-600 shadow-md shadow-blue-500/30',
    iconText: 'text-white',
    icon: Calculator,
  },
  {
    id: 'emi',
    tone: 'emerald',
    title: 'EMI Calculator',
    subtitle: 'Monthly installment planner',
    keywords: 'emi loan interest bank monthly finance mortgage',
    cardBg: 'bg-gradient-to-br from-emerald-100/95 via-green-50/90 to-teal-100/95 hover:from-emerald-200/90 hover:to-teal-100 border-emerald-300/80',
    iconBg: 'bg-gradient-to-br from-emerald-500 to-green-600 shadow-md shadow-emerald-500/30',
    iconText: 'text-white',
    icon: Wallet,
  },
  {
    id: 'discount',
    tone: 'orange',
    title: 'Discount Calculator',
    subtitle: 'Calculate savings & percentages',
    keywords: 'discount percent percentage sale price savings retail',
    cardBg: 'bg-gradient-to-br from-orange-100/95 via-amber-50/90 to-rose-100/85 hover:from-orange-200/90 hover:to-amber-100 border-orange-300/80',
    iconBg: 'bg-gradient-to-br from-orange-500 to-rose-500 shadow-md shadow-orange-500/30',
    iconText: 'text-white',
    icon: Tag,
  },
];

const QUICK_TOOLS_CARDS: DashboardCardDef[] = [
  {
    id: 'wishlist',
    tone: 'rose',
    title: 'Wishlist Planner',
    subtitle: 'Plan purchases & budget',
    keywords: 'wishlist goal target purchase savings budget shopping',
    cardBg: 'bg-gradient-to-br from-rose-100/95 via-pink-50/90 to-fuchsia-100/90 hover:from-rose-200/90 hover:to-pink-100 border-rose-300/80',
    iconBg: 'bg-gradient-to-br from-rose-500 to-pink-600 shadow-md shadow-rose-500/30',
    iconText: 'text-white',
    icon: ShoppingCart,
    secondaryIcon: Heart,
    secondaryIconClass: 'text-rose-500 fill-rose-500/25',
  },
  {
    id: 'weight',
    tone: 'amber',
    title: 'Price by Weight',
    subtitle: 'Cost per gram/kg/oz',
    keywords: 'weight price gram kg oz grocery cost budget',
    cardBg: 'bg-gradient-to-br from-amber-100/95 via-yellow-50/90 to-orange-100/90 hover:from-amber-200/90 hover:to-orange-100 border-amber-300/85',
    iconBg: 'bg-gradient-to-br from-amber-500 to-orange-600 shadow-md shadow-amber-500/30',
    iconText: 'text-white',
    icon: Scale,
  },
  {
    id: 'unit',
    tone: 'violet',
    title: 'Unit Converter',
    subtitle: 'Distance, weight, temperature',
    keywords: 'unit convert grams kg liter ml volume weight distance',
    cardBg: 'bg-gradient-to-br from-violet-100/95 via-purple-50/90 to-fuchsia-100/90 hover:from-violet-200/90 hover:to-purple-100 border-violet-300/80',
    iconBg: 'bg-gradient-to-br from-violet-500 to-purple-600 shadow-md shadow-violet-500/30',
    iconText: 'text-white',
    icon: Ruler,
  },
  {
    id: 'currency',
    tone: 'cyan',
    title: 'Currency Exchange',
    subtitle: 'Global rates, FX conversions',
    keywords: 'currency fx exchange rate dollar euro rupee taka yen',
    cardBg: 'bg-gradient-to-br from-cyan-100/95 via-teal-50/90 to-emerald-100/90 hover:from-cyan-200/90 hover:to-emerald-100 border-cyan-300/80',
    iconBg: 'bg-gradient-to-br from-cyan-500 to-teal-600 shadow-md shadow-cyan-500/30',
    iconText: 'text-white',
    icon: Globe,
    secondaryIcon: ArrowUpDown,
    secondaryIconClass: 'text-teal-600',
  },
];

const DashboardHome = React.memo(function DashboardHome({
  searchQuery,
  onSearchChange,
  onSelectTool,
  onPrefetchTool,
  notes,
  tasksCount,
}: DashboardHomeProps) {
  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredCalculators = useMemo(() => {
    if (!normalizedQuery) return ALL_CALCULATORS_CARDS;
    return ALL_CALCULATORS_CARDS.filter(
      (c) =>
        c.title.toLowerCase().includes(normalizedQuery) ||
        c.subtitle.toLowerCase().includes(normalizedQuery) ||
        c.keywords.includes(normalizedQuery)
    );
  }, [normalizedQuery]);

  const filteredQuickTools = useMemo(() => {
    if (!normalizedQuery) return QUICK_TOOLS_CARDS;
    return QUICK_TOOLS_CARDS.filter(
      (c) =>
        c.title.toLowerCase().includes(normalizedQuery) ||
        c.subtitle.toLowerCase().includes(normalizedQuery) ||
        c.keywords.includes(normalizedQuery)
    );
  }, [normalizedQuery]);

  const showMyNotesCard =
    !normalizedQuery ||
    'my notes'.includes(normalizedQuery) ||
    'notes manager'.includes(normalizedQuery);

  const showTasksCard =
    !normalizedQuery ||
    'tasks'.includes(normalizedQuery) ||
    'checklist'.includes(normalizedQuery) ||
    'reminders'.includes(normalizedQuery);

  const hasAnyMatches =
    filteredCalculators.length > 0 ||
    filteredQuickTools.length > 0 ||
    showMyNotesCard ||
    showTasksCard;

  return (
    <div className="w-full max-w-6xl mx-auto px-3 sm:px-5 lg:px-8 pt-2 pb-4 space-y-5 sm:space-y-6 overflow-visible min-w-0">
      {!hasAnyMatches ? (
        <div
          data-glass="surface"
          className="bg-white/70 border border-white/80 rounded-2xl p-8 text-center space-y-3 shadow-xs calcmax-view-enter-fade"
        >
          <p className="text-base font-semibold text-slate-700">
            No calculators, tools, or notes matched &ldquo;{searchQuery}&rdquo;.
          </p>
          <button
            type="button"
            onClick={() => onSearchChange('')}
            className="inline-flex items-center justify-center px-5 py-2.5 min-h-[44px] rounded-xl bg-slate-900 hover:bg-slate-800 active:scale-[0.96] text-white text-sm font-bold transition-[transform,background-color] duration-150 cursor-pointer"
          >
            Clear search
          </button>
        </div>
      ) : (
        <>
          {/* Section 1: ALL CALCULATORS */}
          {filteredCalculators.length > 0 && (
            <section aria-labelledby="section-all-calculators" className="space-y-2.5">
              <h2
                id="section-all-calculators"
                className="text-sm sm:text-[15px] font-extrabold uppercase tracking-wider text-slate-900 px-0.5"
              >
                All Calculators
              </h2>
              <div className="grid grid-cols-1 min-[340px]:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 min-w-0">
                {filteredCalculators.map((card) => {
                  const Icon = card.icon;
                  return (
                    <button
                      key={card.id}
                      type="button"
                      data-dashboard-card="true"
                      data-card-tone={card.tone}
                      onClick={() => onSelectTool(card.id)}
                      onPointerEnter={() => onPrefetchTool?.(card.id)}
                      onPointerDown={() => onPrefetchTool?.(card.id)}
                      onFocus={() => onPrefetchTool?.(card.id)}
                      className={`group text-left rounded-[22px] p-4 sm:p-5 md:p-6 border shadow-[0_2px_10px_rgba(15,23,42,0.03)] transition-[transform,colors] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-0.5 active:scale-[0.97] cursor-pointer flex flex-col justify-between min-h-[164px] sm:min-h-[178px] min-w-0 overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${card.cardBg}`}
                    >
                      <span className="flex items-center gap-2.5 mb-3.5">
                        <span
                          className={`w-[56px] h-[56px] sm:w-[60px] sm:h-[60px] rounded-2xl flex items-center justify-center shrink-0 transition-transform duration-150 group-hover:scale-105 ${card.iconBg} ${card.iconText}`}
                        >
                          <Icon className="w-7 h-7 sm:w-[31px] sm:h-[31px] stroke-[2.15]" />
                        </span>
                      </span>
                      <span className="block min-w-0 w-full">
                        <span className="block text-[17px] sm:text-[18.5px] font-extrabold text-slate-900 leading-snug break-words">
                          {card.title}
                        </span>
                        <span className="block text-[13.5px] sm:text-[14.5px] font-medium text-slate-600 leading-snug mt-1.5 line-clamp-2 break-words">
                          {card.subtitle}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* Section 2: QUICK TOOLS */}
          {filteredQuickTools.length > 0 && (
            <section aria-labelledby="section-quick-tools" className="space-y-2.5">
              <h2
                id="section-quick-tools"
                className="text-sm sm:text-[15px] font-extrabold uppercase tracking-wider text-slate-900 px-0.5"
              >
                Quick Tools
              </h2>
              <div className="grid grid-cols-1 min-[340px]:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 min-w-0">
                {filteredQuickTools.map((card) => {
                  const Icon = card.icon;
                  const SecondaryIcon = card.secondaryIcon;
                  return (
                    <button
                      key={card.id}
                      type="button"
                      data-dashboard-card="true"
                      data-card-tone={card.tone}
                      onClick={() => onSelectTool(card.id)}
                      onPointerEnter={() => onPrefetchTool?.(card.id)}
                      onPointerDown={() => onPrefetchTool?.(card.id)}
                      onFocus={() => onPrefetchTool?.(card.id)}
                      className={`group text-left rounded-[22px] p-4 sm:p-5 md:p-6 border shadow-[0_2px_10px_rgba(15,23,42,0.03)] transition-[transform,colors] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-0.5 active:scale-[0.97] cursor-pointer flex flex-col justify-between min-h-[164px] sm:min-h-[178px] min-w-0 overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${card.cardBg}`}
                    >
                      <span className="flex items-center gap-2.5 mb-3.5">
                        <span
                          className={`w-[56px] h-[56px] sm:w-[60px] sm:h-[60px] rounded-2xl flex items-center justify-center shrink-0 transition-transform duration-150 group-hover:scale-105 ${card.iconBg} ${card.iconText}`}
                        >
                          <Icon className="w-7 h-7 sm:w-[31px] sm:h-[31px] stroke-[2.15]" />
                        </span>
                        {SecondaryIcon && (
                          <SecondaryIcon
                            className={`w-5 h-5 sm:w-6 sm:h-6 stroke-[2.15] shrink-0 transition-transform duration-150 group-hover:scale-105 ${card.secondaryIconClass || ''}`}
                          />
                        )}
                      </span>
                      <span className="block min-w-0 w-full">
                        <span className="block text-[17px] sm:text-[18.5px] font-extrabold text-slate-900 leading-snug break-words">
                          {card.title}
                        </span>
                        <span className="block text-[13.5px] sm:text-[14.5px] font-medium text-slate-600 leading-snug mt-1.5 line-clamp-2 break-words">
                          {card.subtitle}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* Section 3: NOTES MANAGER (Strictly Contained Entry — Individual Notes Live Inside Notes Manager View) */}
          {(showMyNotesCard || showTasksCard) && (
            <section
              data-glass="surface"
              aria-labelledby="section-notes-manager"
              className="w-full max-w-full overflow-visible rounded-[22px] bg-white/58 border border-white/80 shadow-[0_2px_12px_rgba(15,23,42,0.03)] p-4 sm:p-5 space-y-3"
            >
              <div className="flex items-center justify-between gap-2 min-w-0">
                <h2
                  id="section-notes-manager"
                  className="text-sm sm:text-[15px] font-extrabold uppercase tracking-wider text-slate-900 truncate"
                >
                  Notes Manager
                </h2>
                <button
                  type="button"
                  onClick={() => onSelectTool('notes')}
                  onPointerEnter={() => onPrefetchTool?.('notes')}
                  onPointerDown={() => onPrefetchTool?.('notes')}
                  onFocus={() => onPrefetchTool?.('notes')}
                  className="inline-flex items-center gap-1 text-sm font-semibold text-blue-600 hover:text-blue-700 hover:translate-x-0.5 active:scale-[0.96] min-h-[38px] px-2.5 rounded-lg hover:bg-blue-50/70 transition-[transform,colors] duration-150 cursor-pointer shrink-0"
                >
                  <span>Open Notes</span>
                  <ChevronRight className="w-4 h-4 stroke-[2.25]" />
                </button>
              </div>

              <div className="grid grid-cols-1 min-[340px]:grid-cols-2 gap-3 sm:gap-4 w-full min-w-0 overflow-visible">
                {showMyNotesCard && (
                  <button
                    type="button"
                    data-dashboard-card="true"
                    data-card-tone="amber"
                    onClick={() => onSelectTool('notes')}
                    onPointerEnter={() => onPrefetchTool?.('notes')}
                    onPointerDown={() => onPrefetchTool?.('notes')}
                    onFocus={() => onPrefetchTool?.('notes')}
                    className="group w-full min-w-0 overflow-hidden text-left rounded-2xl p-4 sm:p-5 bg-gradient-to-br from-amber-100/95 via-yellow-50/90 to-orange-100/85 hover:from-amber-200/90 hover:to-amber-100 border border-amber-300/80 shadow-[0_1px_6px_rgba(15,23,42,0.03)] transition-[transform,colors] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-0.5 active:scale-[0.97] cursor-pointer flex flex-col justify-between min-h-[136px] sm:min-h-[146px] max-h-[156px] sm:max-h-[166px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                  >
                    <span className="flex items-center justify-between gap-2 mb-2.5 w-full min-w-0">
                      <span className="text-[17px] sm:text-[18.5px] font-extrabold text-slate-900 truncate">
                        My Notes
                      </span>
                      <span className="w-12 h-12 sm:w-[52px] sm:h-[52px] rounded-2xl bg-gradient-to-br from-amber-500 to-orange-500 text-white shadow-md shadow-amber-500/30 flex items-center justify-center shrink-0 transition-transform duration-150 group-hover:scale-105">
                        <NotebookPen className="w-6 h-6 sm:w-[26px] sm:h-[26px] stroke-[2.15]" />
                      </span>
                    </span>
                    <span className="block text-sm sm:text-[15px] font-semibold text-slate-600 tabular-nums truncate">
                      {notes.length} {notes.length === 1 ? 'Item' : 'Items'}
                    </span>
                  </button>
                )}

                {showTasksCard && (
                  <button
                    type="button"
                    data-dashboard-card="true"
                    data-card-tone="indigo"
                    onClick={() => onSelectTool('tasks')}
                    onPointerEnter={() => onPrefetchTool?.('tasks')}
                    onPointerDown={() => onPrefetchTool?.('tasks')}
                    onFocus={() => onPrefetchTool?.('tasks')}
                    className="group w-full min-w-0 overflow-hidden text-left rounded-2xl p-4 sm:p-5 bg-gradient-to-br from-indigo-100/95 via-blue-50/90 to-violet-100/90 hover:from-indigo-200/90 hover:to-blue-100 border border-indigo-300/80 shadow-[0_1px_6px_rgba(15,23,42,0.03)] transition-[transform,colors] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-0.5 active:scale-[0.97] cursor-pointer flex flex-col justify-between min-h-[136px] sm:min-h-[146px] max-h-[156px] sm:max-h-[166px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                  >
                    <span className="flex items-center justify-between gap-2 mb-2.5 w-full min-w-0">
                      <span className="text-[17px] sm:text-[18.5px] font-extrabold text-slate-900 truncate">
                        Tasks
                      </span>
                      <span className="w-12 h-12 sm:w-[52px] sm:h-[52px] rounded-2xl bg-gradient-to-br from-indigo-500 to-blue-600 text-white shadow-md shadow-indigo-500/30 flex items-center justify-center shrink-0 transition-transform duration-150 group-hover:scale-105">
                        <ListChecks className="w-6 h-6 sm:w-[26px] sm:h-[26px] stroke-[2.15]" />
                      </span>
                    </span>
                    <span className="block text-sm sm:text-[15px] font-semibold text-slate-600 tabular-nums truncate">
                      {tasksCount} {tasksCount === 1 ? 'Task' : 'Tasks'}
                    </span>
                  </button>
                )}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
});

export default DashboardHome;
