'use client';

import React, { useState, useEffect, useMemo } from 'react';
import Image from 'next/image';
import { Target, Plus, Trash2, RotateCcw, AlertCircle, ShoppingBag, Award, BarChart3, ChevronDown } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import {
  computeWishlistDaysRemaining,
  computeWishlistPlan,
} from '../lib/basicCalculators';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell, CartesianGrid } from 'recharts';
import { showNotification } from '@/lib/notifications';
import {
  UI_INPUT_LIMITS,
  clampChars,
  clampDecimal,
  clampDigits,
  handleClampedPaste,
} from '@/lib/inputLimits';
import { useTheme } from './ThemeProvider';

export interface WishlistItem {
  id: string;
  name: string;
  targetPrice: number;
  savedAmount: number;
  targetDate: string; // YYYY-MM-DD
  createdAt: string;
}

const WISHLIST_STORAGE_KEY = 'retail-calc-wishlist-items';
let l1WishlistCache: WishlistItem[] | null = null;

function readCachedWishlistItems(): WishlistItem[] {
  if (l1WishlistCache) return l1WishlistCache;
  if (typeof window === 'undefined') return [];
  try {
    const localData = localStorage.getItem(WISHLIST_STORAGE_KEY);
    if (!localData) return [];
    const parsed = JSON.parse(localData);
    if (Array.isArray(parsed)) {
      l1WishlistCache = parsed;
      return parsed;
    }
  } catch {
    // ignore parse error
  }
  return [];
}

interface WishlistPlannerProps {
  currency: string;
  triggerVibration: (type?: 'success' | 'error' | 'click' | 'reset') => void;
  onSaveHistory: (type: 'Wishlist', details: string, result: string, savedAmount?: number) => void;
}

export default function WishlistPlanner({ currency, triggerVibration, onSaveHistory }: WishlistPlannerProps) {
  const { isDark } = useTheme();
  const [isMounted, setIsMounted] = useState(false);

  useEffect(() => {
    setIsMounted(true);
  }, []);

  const currencyPaddingClass =
    currency.length >= 4
      ? 'pl-16'
      : currency.length === 3
      ? 'pl-14'
      : currency.length === 2
      ? 'pl-12'
      : 'pl-10';

  const axisTickColor = isDark ? '#e2e8f0' : '#1e293b';
  const gridStrokeColor = isDark ? 'rgba(148, 163, 184, 0.20)' : 'rgba(100, 116, 139, 0.22)';

  const formatCompactTick = (value: number): string => {
    if (value >= 1_000_000) {
      const m = value / 1_000_000;
      return `${Number.isInteger(m) ? m : m.toFixed(1)}M`;
    }
    if (value >= 1_000) {
      const k = value / 1_000;
      return `${Number.isInteger(k) ? k : k.toFixed(1)}k`;
    }
    return String(value);
  };

  // Input fields
  const [itemName, setItemName] = useState('');
  const [targetPrice, setTargetPrice] = useState('');
  const [savedAmount, setSavedAmount] = useState('');
  
  // Target date mode: 'date' or 'duration'
  const [mode, setMode] = useState<'date' | 'duration'>('duration');
  
  // Date picker state (default 3 months from today)
  const getDefaultTargetDate = () => {
    const d = new Date();
    d.setMonth(d.getMonth() + 3);
    return d.toISOString().split('T')[0];
  };
  const [targetDate, setTargetDate] = useState<string>(getDefaultTargetDate());

  // Duration input state
  const [durationValue, setDurationValue] = useState<string>('');
  const [durationUnit, setDurationUnit] = useState<'months' | 'weeks' | 'days'>('months');

  // Saved Wishlist Items Array (Hydrated synchronously from L1 + localStorage cache)
  const [savedWishlist, setSavedWishlist] = useState<WishlistItem[]>(readCachedWishlistItems);

  // Deposit Modal/Input state for a saved item
  const [depositAmountMap, setDepositAmountMap] = useState<{ [id: string]: string }>({});

  const saveWishlistToStorage = (items: WishlistItem[]) => {
    l1WishlistCache = items;
    setSavedWishlist(items);
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(WISHLIST_STORAGE_KEY, JSON.stringify(items));
      } catch {
        // Ignore storage quota errors
      }
    }
  };

  // Helper number parser
  const parseNum = (val: string): number => {
    const cleaned = val.replace(/[^0-9.]/g, '');
    const num = parseFloat(cleaned);
    return isNaN(num) ? 0 : num;
  };

  const target = parseNum(targetPrice);
  const saved = parseNum(savedAmount);
  const durationVal = parseNum(durationValue);

  // Field validation checks
  const isTargetError = targetPrice !== '' && target <= 0;
  const isSavedError = savedAmount !== '' && (saved < 0 || (target > 0 && saved > target));
  const isDurationError = mode === 'duration' && durationValue !== '' && durationVal <= 0;

  // Calculate target days remaining based on mode (UTC calendar-safe)
  const daysRemaining = useMemo(
    () => computeWishlistDaysRemaining(mode, targetDate, durationVal, durationUnit),
    [mode, targetDate, durationVal, durationUnit]
  );

  // Main savings breakdown
  const plan = useMemo(() => {
    if (isSavedError) return null;
    return computeWishlistPlan(target, saved, daysRemaining);
  }, [target, saved, daysRemaining, isSavedError]);

  // Recharts Bar Chart Scenario Comparison Data
  const scenarioData = useMemo(() => {
    if (!plan || plan.isCompleted || plan.remaining <= 0) return [];

    const baseMonthly = Math.ceil(plan.monthly);
    const baseDays = plan.days > 0 ? plan.days : 30;
    const baseMonths = Math.max(0.5, Math.round((baseDays / 30.4375) * 10) / 10);

    // Boost Plan (+25% Monthly Deposit)
    const boostMonthly = Math.ceil(baseMonthly * 1.25);
    const boostDays = Math.ceil(plan.remaining / (plan.daily * 1.25));
    const boostMonths = Math.max(0.3, Math.round((boostDays / 30.4375) * 10) / 10);

    // Power Saver Plan (+50% Monthly Deposit)
    const powerMonthly = Math.ceil(baseMonthly * 1.5);
    const powerDays = Math.ceil(plan.remaining / (plan.daily * 1.5));
    const powerMonths = Math.max(0.2, Math.round((powerDays / 30.4375) * 10) / 10);

    return [
      {
        name: 'Standard Plan',
        shortName: 'Standard',
        monthlyDeposit: baseMonthly,
        monthsLabel: `${baseMonths} mos`,
        color: '#059669',
      },
      {
        name: 'Boost (+25%)',
        shortName: 'Boost +25%',
        monthlyDeposit: boostMonthly,
        monthsLabel: `${boostMonths} mos`,
        color: '#0891B2',
      },
      {
        name: 'Power (+50%)',
        shortName: 'Power +50%',
        monthlyDeposit: powerMonthly,
        monthsLabel: `${powerMonths} mos`,
        color: '#2563EB',
      },
    ];
  }, [plan]);

  // Motivational Smart Tip Generator
  const smartTip = useMemo(() => {
    if (!plan) return '';
    if (plan.isCompleted) {
      return `🎉 Congratulations! You have fully funded your target for "${itemName || 'Item'}". Ready to make your purchase!`;
    }
    if (plan.days <= 0) {
      return `⚠️ Target date or duration has passed. Adjust your date or duration to get fresh savings goals!`;
    }

    const nameStr = itemName ? `"${itemName}"` : 'your item';
    const dailyFormatted = `${currency}${Math.ceil(plan.daily).toLocaleString()}`;
    const durationLabel =
      mode === 'duration'
        ? `${durationValue} ${durationUnit}`
        : `${plan.days} days (${Math.ceil(plan.days / 30)} months)`;

    let advice = `Save ${dailyFormatted}/day to buy ${nameStr} in ${durationLabel}!`;

    if (plan.daily <= 50) {
      advice += ` That's less than a cup of chai or coffee a day! ☕`;
    } else if (plan.daily <= 200) {
      advice += ` Skip just 1-2 takeaway meals a week to hit this easily! 🍔`;
    } else if (plan.daily <= 500) {
      advice += ` Setting aside small weekly contributions will get you there stress-free! 🚀`;
    } else {
      advice += ` Stay focused on your goal — consistency is key to big purchases! 💪`;
    }

    return advice;
  }, [plan, itemName, currency, mode, durationValue, durationUnit]);

  // Reset Form
  const handleReset = () => {
    triggerVibration('reset');
    setItemName('');
    setTargetPrice('');
    setSavedAmount('');
    setDurationValue('');
    setDurationUnit('months');
    setTargetDate(getDefaultTargetDate());
  };

  // Add Item to Wishlist List
  const handleAddToWishlist = () => {
    if (target <= 0 || !itemName.trim()) {
      triggerVibration('error');
      return;
    }
    triggerVibration('success');

    let computedDate = targetDate;
    if (mode === 'duration') {
      const d = new Date();
      d.setDate(d.getDate() + daysRemaining);
      computedDate = d.toISOString().split('T')[0];
    }

    const newItem: WishlistItem = {
      id: Date.now().toString(),
      name: itemName || 'Wishlist Item',
      targetPrice: target,
      savedAmount: saved,
      targetDate: computedDate,
      createdAt: new Date().toLocaleDateString(),
    };

    const updated = [newItem, ...savedWishlist];
    saveWishlistToStorage(updated);

    // Also trigger history log
    const remainingVal = Math.max(0, target - saved);
    const details = `Target Item Name: ${newItem.name} | Target Price: ${currency}${target.toLocaleString()} | Already Saved: ${currency}${saved.toLocaleString()} | Remaining Target: ${currency}${remainingVal.toLocaleString()} | Timeframe: ${daysRemaining} Days (${computedDate})`;
    const result = `Daily Savings Target: ${currency}${Math.ceil(plan?.daily || 0)}/day (${currency}${Math.ceil(plan?.weekly || 0)}/wk | ${currency}${Math.ceil(plan?.monthly || 0)}/mo) | Current Goal Progress: ${plan?.progressPercent || 0}%`;
    onSaveHistory('Wishlist', details, result, saved);
    showNotification({
      id: 'wishlist-save',
      message: 'Wishlist goal saved',
      type: 'success',
      duration: 2000,
    });
  };

  // Quick Deposit increment for a saved wishlist item
  const handleDeposit = (id: string) => {
    const amountStr = depositAmountMap[id];
    const depositVal = parseNum(amountStr || '0');
    if (depositVal <= 0) {
      triggerVibration('error');
      showNotification({
        id: 'wishlist-deposit',
        message: 'Enter a positive deposit amount',
        type: 'warning',
        duration: 2200,
      });
      return;
    }
    triggerVibration('success');

    const updated = savedWishlist.map((item) => {
      if (item.id === id) {
        const newSaved = Math.min(item.targetPrice, item.savedAmount + depositVal);
        return { ...item, savedAmount: newSaved };
      }
      return item;
    });

    saveWishlistToStorage(updated);
    setDepositAmountMap((prev) => ({ ...prev, [id]: '' }));
    showNotification({
      id: 'wishlist-deposit',
      message: 'Deposit added to goal',
      type: 'success',
      duration: 2000,
    });
  };

  // Delete item from saved wishlist
  const handleDeleteWishlistItem = (id: string) => {
    triggerVibration('reset');
    const updated = savedWishlist.filter((item) => item.id !== id);
    saveWishlistToStorage(updated);
    showNotification({
      id: 'wishlist-delete',
      message: 'Wishlist goal removed',
      type: 'info',
      duration: 1800,
    });
  };

  return (
    <div className="space-y-6">
      {/* Calculator Card */}
      <div
        data-glass="surface"
        className="bg-white/65 rounded-3xl p-5 md:p-8 shadow-[0_8px_30px_rgb(0,0,0,0.04)] border border-white/80 relative overflow-hidden"
      >
        {/* Background accent */}
        <div className="absolute top-0 right-0 w-36 h-36 bg-emerald-500/15 rounded-bl-full -mr-10 -mt-10 pointer-events-none"></div>

        {/* Header */}
        <div className="relative z-10 flex items-center justify-between gap-3 mb-6">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 shrink-0 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 flex items-center justify-center text-white shadow-md shadow-emerald-500/30">
              <Target className="w-6 h-6" />
            </div>
            <div className="min-w-0">
              <h2 className="font-bold text-lg md:text-xl text-slate-900 leading-snug">Wishlist Savings Planner</h2>
              <p className="text-xs text-slate-700 font-semibold leading-snug">Turn retail dreams into automated goals</p>
            </div>
          </div>
        </div>

        {/* Responsive Grid for Planner Form & Results */}
        <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
          {/* Form Inputs Column */}
          <div className="space-y-4 lg:col-span-6 min-w-0">
            {/* Target Item Name */}
            <div className="min-w-0">
              <label className="block text-xs font-extrabold text-slate-700 uppercase tracking-wider mb-1.5">
                Target Item Name
              </label>
              <div className="relative">
                <input
                  type="text"
                  maxLength={UI_INPUT_LIMITS.wishlistItemNameChars}
                  enterKeyHint="next"
                  value={itemName}
                  onChange={(e) =>
                    setItemName(clampChars(e.target.value, UI_INPUT_LIMITS.wishlistItemNameChars))
                  }
                  onPaste={(e) =>
                    handleClampedPaste(
                      e,
                      itemName,
                      (raw) => clampChars(raw, UI_INPUT_LIMITS.wishlistItemNameChars),
                      setItemName
                    )
                  }
                  className="w-full bg-slate-50 border border-slate-200/80 focus:border-emerald-400 rounded-2xl py-3 pl-10 pr-4 font-bold text-slate-900 focus:ring-2 focus:ring-emerald-100 transition-all outline-none scroll-mt-24 scroll-mb-40"
                  placeholder="Enter item name"
                />
                <ShoppingBag className="w-4 h-4 text-emerald-600 pointer-events-none z-10 absolute left-3.5 top-1/2 -translate-y-1/2" />
              </div>
            </div>

            {/* Target Price & Amount Saved */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 min-w-0">
              <div className="min-w-0">
                <label className="text-xs font-extrabold text-slate-700 uppercase tracking-wider mb-1.5 flex flex-wrap justify-between items-center gap-1">
                  <span>Target Price</span>
                  {isTargetError && (
                    <span className="text-red-600 text-[10px] lowercase font-bold flex items-center gap-1">
                      <AlertCircle className="w-3 h-3" /> invalid
                    </span>
                  )}
                </label>
                <motion.div
                  animate={isTargetError ? { x: [-4, 4, -4, 4, 0] } : {}}
                  transition={{ duration: 0.3 }}
                  className="relative"
                >
                  <span className="pointer-events-none select-none z-10 absolute left-3.5 top-1/2 -translate-y-1/2 text-emerald-700 font-extrabold text-sm">
                    {currency}
                  </span>
                  <input
                    type="text"
                    inputMode="decimal"
                    maxLength={UI_INPUT_LIMITS.calcAmountDigits + 1}
                    enterKeyHint="next"
                    value={targetPrice}
                    onChange={(e) =>
                      setTargetPrice(clampDecimal(e.target.value, UI_INPUT_LIMITS.calcAmountDigits))
                    }
                    onPaste={(e) =>
                      handleClampedPaste(
                        e,
                        targetPrice,
                        (raw) => clampDecimal(raw, UI_INPUT_LIMITS.calcAmountDigits),
                        setTargetPrice
                      )
                    }
                    className={`w-full border rounded-2xl py-3 ${currencyPaddingClass} pr-4 font-bold text-slate-900 tabular-nums focus:ring-2 transition-all outline-none scroll-mt-24 scroll-mb-40 ${
                      isTargetError
                        ? 'bg-red-50/50 border-red-300 focus:border-red-400 focus:ring-red-100 text-red-900'
                        : 'bg-slate-50 border-slate-200/80 focus:border-emerald-400 focus:ring-emerald-100'
                    }`}
                    placeholder="0"
                  />
                </motion.div>
                {isTargetError && (
                  <p className="text-[11px] text-red-600 font-semibold mt-1 flex items-center gap-1">
                    <AlertCircle className="w-3 h-3 shrink-0" /> Target price must be greater than 0.
                  </p>
                )}
              </div>

              <div className="min-w-0">
                <label className="text-xs font-extrabold text-slate-700 uppercase tracking-wider mb-1.5 flex flex-wrap justify-between items-center gap-1">
                  <span>Already Saved</span>
                  {isSavedError && (
                    <span className="text-red-600 text-[10px] lowercase font-bold flex items-center gap-1">
                      <AlertCircle className="w-3 h-3" /> invalid
                    </span>
                  )}
                </label>
                <motion.div
                  animate={isSavedError ? { x: [-4, 4, -4, 4, 0] } : {}}
                  transition={{ duration: 0.3 }}
                  className="relative"
                >
                  <span className="pointer-events-none select-none z-10 absolute left-3.5 top-1/2 -translate-y-1/2 text-emerald-700 font-extrabold text-sm">
                    {currency}
                  </span>
                  <input
                    type="text"
                    inputMode="decimal"
                    maxLength={UI_INPUT_LIMITS.calcAmountDigits + 1}
                    enterKeyHint="next"
                    value={savedAmount}
                    onChange={(e) =>
                      setSavedAmount(clampDecimal(e.target.value, UI_INPUT_LIMITS.calcAmountDigits))
                    }
                    onPaste={(e) =>
                      handleClampedPaste(
                        e,
                        savedAmount,
                        (raw) => clampDecimal(raw, UI_INPUT_LIMITS.calcAmountDigits),
                        setSavedAmount
                      )
                    }
                    className={`w-full border rounded-2xl py-3 ${currencyPaddingClass} pr-4 font-bold text-slate-900 tabular-nums focus:ring-2 transition-all outline-none scroll-mt-24 scroll-mb-40 ${
                      isSavedError
                        ? 'bg-red-50/50 border-red-300 focus:border-red-400 focus:ring-red-100 text-red-900'
                        : 'bg-slate-50 border-slate-200/80 focus:border-emerald-400 focus:ring-emerald-100'
                    }`}
                    placeholder="0"
                  />
                </motion.div>
                {isSavedError && (
                  <p className="text-[11px] text-red-600 font-semibold mt-1 flex items-center gap-1">
                    <AlertCircle className="w-3 h-3 shrink-0" /> Cannot exceed target or be negative.
                  </p>
                )}
              </div>
            </div>

            {/* Planning Mode Selector: Duration vs Target Date */}
            <div className="min-w-0">
              <div className="flex flex-wrap justify-between items-center gap-2 mb-2">
                <label className="block text-xs font-extrabold text-slate-700 uppercase tracking-wider">
                  Goal Timeframe
                </label>
                <div data-glass="tablist" className="inline-flex p-0.5 rounded-xl gap-0.5 shrink-0">
                  <button
                    type="button"
                    data-glass={mode === 'duration' ? 'tab-active' : 'tab'}
                    onClick={() => setMode('duration')}
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                      mode === 'duration' ? 'text-white shadow-sm' : 'text-slate-700'
                    }`}
                  >
                    By Duration
                  </button>
                  <button
                    type="button"
                    data-glass={mode === 'date' ? 'tab-active' : 'tab'}
                    onClick={() => setMode('date')}
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                      mode === 'date' ? 'text-white shadow-sm' : 'text-slate-700'
                    }`}
                  >
                    By Target Date
                  </button>
                </div>
              </div>

              {mode === 'duration' ? (
                <div>
                  <motion.div
                    animate={isDurationError ? { x: [-4, 4, -4, 4, 0] } : {}}
                    transition={{ duration: 0.3 }}
                    className="flex gap-2 min-w-0"
                  >
                    <div className="flex-1 min-w-0 relative">
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={UI_INPUT_LIMITS.calcDurationDigits}
                        enterKeyHint="done"
                        value={durationValue}
                        onChange={(e) =>
                          setDurationValue(
                            clampDigits(e.target.value, UI_INPUT_LIMITS.calcDurationDigits)
                          )
                        }
                        onPaste={(e) =>
                          handleClampedPaste(
                            e,
                            durationValue,
                            (raw) => clampDigits(raw, UI_INPUT_LIMITS.calcDurationDigits),
                            setDurationValue
                          )
                        }
                        className={`w-full border rounded-2xl py-3 px-4 font-bold text-slate-900 tabular-nums focus:ring-2 transition-all outline-none scroll-mt-24 scroll-mb-40 ${
                          isDurationError
                            ? 'bg-red-50/50 border-red-300 focus:border-red-400 focus:ring-red-100'
                            : 'bg-slate-50 border-slate-200/80 focus:border-emerald-400 focus:ring-emerald-100'
                        }`}
                        placeholder="0"
                      />
                    </div>
                    <div className="w-32 sm:w-36 shrink-0 relative">
                      <select
                        aria-label="Duration unit"
                        value={durationUnit}
                        onChange={(e) => setDurationUnit(e.target.value as 'months' | 'weeks' | 'days')}
                        className="w-full appearance-none bg-slate-50 border border-slate-200/80 focus:border-emerald-400 rounded-2xl py-3 pl-3.5 pr-9 font-bold text-slate-900 focus:ring-2 focus:ring-emerald-100 transition-all outline-none cursor-pointer scroll-mt-24 scroll-mb-40"
                      >
                        <option value="months">Months</option>
                        <option value="weeks">Weeks</option>
                        <option value="days">Days</option>
                      </select>
                      <ChevronDown className="w-4 h-4 text-slate-700 pointer-events-none absolute right-3 top-1/2 -translate-y-1/2" />
                    </div>
                  </motion.div>
                  {isDurationError && (
                    <p className="text-[11px] text-red-600 font-semibold mt-1 flex items-center gap-1">
                      <AlertCircle className="w-3 h-3 shrink-0" /> Duration must be greater than 0.
                    </p>
                  )}
                </div>
              ) : (
                <div className="relative">
                  <input
                    type="date"
                    value={targetDate}
                    onChange={(e) => setTargetDate(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200/80 focus:border-emerald-400 rounded-2xl py-3 px-4 font-bold text-slate-900 focus:ring-2 focus:ring-emerald-100 transition-all outline-none scroll-mt-24 scroll-mb-40"
                  />
                </div>
              )}
            </div>

            {/* Action Buttons */}
            <div className="flex flex-wrap sm:flex-nowrap gap-2.5 pt-2">
              <button
                type="button"
                data-glass="control"
                onClick={handleReset}
                className="flex-1 min-w-[120px] flex items-center justify-center gap-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold py-3.5 rounded-2xl transition-colors cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" /> Reset
              </button>
              {plan && target > 0 && (
                <button
                  type="button"
                  onClick={handleAddToWishlist}
                  className="flex-1 min-w-[160px] flex items-center justify-center gap-2 bg-gradient-to-r from-emerald-500 via-emerald-600 to-teal-600 hover:from-emerald-600 hover:to-teal-700 text-white font-bold py-3.5 rounded-2xl shadow-lg shadow-emerald-500/30 transition-all active:scale-[0.98] cursor-pointer"
                >
                  <Plus className="w-4 h-4" /> Add to Wishlist
                </button>
              )}
            </div>
          </div>

          {/* Results & Motivation Column (lg:col-span-6) */}
          <div className="lg:col-span-6 min-w-0">
            <AnimatePresence mode="wait" initial={false}>
              {plan && target > 0 ? (
                <motion.div
                  key="wishlist-plan"
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.2 }}
                  className="space-y-4 min-w-0"
                >
                  {/* Progress Percentage Bar */}
                  <div
                    data-glass="panel"
                    data-component-panel={plan.isCompleted ? 'completed' : 'active'}
                    className="bg-slate-50/62 border border-white/80 rounded-3xl p-5"
                  >
                    <div className="flex flex-wrap justify-between items-center gap-2 mb-2.5">
                      <span className="text-xs font-extrabold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                        <Award className="w-4 h-4 text-emerald-600 shrink-0" /> Goal Progress
                      </span>
                      <span className="text-base font-black text-emerald-700 tabular-nums">
                        {plan.progressPercent}%
                      </span>
                    </div>

                    <div className="w-full h-4 bg-slate-200/90 rounded-full overflow-hidden p-0.5 relative">
                      <motion.div
                        initial={{ width: 0 }}
                        animate={{ width: `${plan.progressPercent}%` }}
                        transition={{ duration: 0.6, ease: 'easeOut' }}
                        className="h-full bg-gradient-to-r from-emerald-500 via-teal-500 to-cyan-500 rounded-full shadow-sm"
                      />
                    </div>

                    <div className="flex flex-wrap justify-between items-center gap-x-3 gap-y-1 mt-3 text-xs font-bold text-slate-700 tabular-nums">
                      <span>Saved: {currency}{saved.toLocaleString()}</span>
                      <span>Target: {currency}{target.toLocaleString()}</span>
                    </div>
                  </div>

                  {/* Required Savings Breakdown Cards */}
                  {!plan.isCompleted && (
                    <div className="grid grid-cols-1 min-[380px]:grid-cols-3 gap-2.5 min-w-0">
                      <div
                        data-glass="panel"
                        data-component-panel="active"
                        data-panel-tone="emerald"
                        className="min-w-0 overflow-hidden bg-emerald-100/85 border border-emerald-300 rounded-2xl px-2.5 py-3.5 text-center shadow-2xs"
                      >
                        <p className="text-emerald-800 text-[11px] font-extrabold uppercase tracking-wide mb-1 leading-tight">
                          Per Day
                        </p>
                        <p className="text-sm sm:text-base font-black text-slate-900 tabular-nums break-words leading-snug">
                          {currency}{Math.ceil(plan.daily).toLocaleString()}
                        </p>
                      </div>

                      <div
                        data-glass="panel"
                        data-component-panel="active"
                        data-panel-tone="teal"
                        className="min-w-0 overflow-hidden bg-teal-100/85 border border-teal-300 rounded-2xl px-2.5 py-3.5 text-center shadow-2xs"
                      >
                        <p className="text-teal-800 text-[11px] font-extrabold uppercase tracking-wide mb-1 leading-tight">
                          Per Week
                        </p>
                        <p className="text-sm sm:text-base font-black text-slate-900 tabular-nums break-words leading-snug">
                          {currency}{Math.ceil(plan.weekly).toLocaleString()}
                        </p>
                      </div>

                      <div
                        data-glass="panel"
                        data-component-panel="active"
                        data-panel-tone="cyan"
                        className="min-w-0 overflow-hidden bg-cyan-100/85 border border-cyan-300 rounded-2xl px-2.5 py-3.5 text-center shadow-2xs"
                      >
                        <p className="text-cyan-800 text-[11px] font-extrabold uppercase tracking-wide mb-1 leading-tight">
                          Per Month
                        </p>
                        <p className="text-sm sm:text-base font-black text-slate-900 tabular-nums break-words leading-snug">
                          {currency}{Math.ceil(plan.monthly).toLocaleString()}
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Motivational Smart Tip Box */}
                  <div
                    data-component-panel={plan.isCompleted ? 'completed' : 'active'}
                    className="bg-gradient-to-br from-emerald-600 via-teal-600 to-cyan-700 text-white rounded-3xl p-5 border border-white/25 shadow-lg shadow-emerald-600/25 relative overflow-hidden"
                  >
                    <div className="flex gap-3 items-start">
                      <div className="min-w-0">
                        <h3 className="text-xs font-extrabold uppercase text-emerald-100 tracking-wider mb-1">
                          Smart Savings Strategy
                        </h3>
                        <p className="text-xs md:text-sm leading-relaxed font-medium text-white break-words">
                          {smartTip}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Recharts Bar Chart Visualization for Savings Pace Scenarios */}
                  {scenarioData.length > 0 && (
                    <div
                      data-glass="panel"
                      data-component-panel="active"
                      className="bg-slate-50/62 border border-white/80 rounded-3xl p-4 sm:p-5 overflow-hidden"
                    >
                      <div className="flex flex-wrap justify-between items-center gap-x-2 gap-y-1 mb-3">
                        <h3 className="text-xs font-extrabold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                          <BarChart3 className="w-4 h-4 text-emerald-600 shrink-0" /> Savings Pace Comparison
                        </h3>
                        <span className="text-[11px] text-slate-700 font-bold">Monthly Deposit vs Target Time</span>
                      </div>

                      <div className="h-52 w-full min-w-0">
                        {isMounted ? (
                          <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={scenarioData} margin={{ top: 10, right: 12, left: 4, bottom: 6 }}>
                              <CartesianGrid vertical={false} strokeDasharray="3 3" stroke={gridStrokeColor} />
                              <XAxis
                                dataKey="shortName"
                                interval={0}
                                tickLine={false}
                                axisLine={false}
                                tickMargin={8}
                                tick={{ fontSize: 11, fill: axisTickColor, fontWeight: 700 }}
                              />
                              <YAxis
                                width={54}
                                tickLine={false}
                                axisLine={false}
                                tickFormatter={formatCompactTick}
                                tick={{ fontSize: 11, fill: axisTickColor, fontWeight: 600 }}
                              />
                              <Tooltip
                                cursor={{ fill: isDark ? 'rgba(148, 163, 184, 0.12)' : 'rgba(15, 23, 42, 0.05)' }}
                                formatter={(val: number | string) => [
                                  `${currency}${Number(val || 0).toLocaleString()}/mo`,
                                  'Monthly Deposit',
                                ]}
                                labelFormatter={(label: string) => `Scenario: ${label}`}
                                contentStyle={{
                                  backgroundColor: '#0F172A',
                                  borderRadius: '12px',
                                  color: '#F8FAFC',
                                  fontSize: '12px',
                                  border: '1px solid rgba(148, 163, 184, 0.32)',
                                  boxShadow: '0 10px 25px rgba(2, 6, 23, 0.35)',
                                }}
                                itemStyle={{ color: '#F8FAFC', fontWeight: 700 }}
                                labelStyle={{ color: '#CBD5E1', fontWeight: 700, marginBottom: '2px' }}
                              />
                              <Bar dataKey="monthlyDeposit" radius={[8, 8, 0, 0]} maxBarSize={56}>
                                {scenarioData.map((entry, index) => (
                                  <Cell key={`cell-${index}`} fill={entry.color} />
                                ))}
                              </Bar>
                            </BarChart>
                          </ResponsiveContainer>
                        ) : (
                          <div className="h-full w-full flex items-center justify-center text-xs font-semibold text-slate-600">
                            Loading scenarios chart...
                          </div>
                        )}
                      </div>

                      {/* Scenarios Legend */}
                      <div className="grid grid-cols-1 min-[380px]:grid-cols-3 gap-2 pt-3 mt-1 border-t border-slate-200/60 text-center min-w-0">
                        {scenarioData.map((sc, idx) => (
                          <div
                            key={idx}
                            data-glass="panel"
                            data-component-panel="active"
                            className="min-w-0 overflow-hidden bg-white/65 rounded-xl px-2 py-2.5 border border-white/80 shadow-2xs"
                          >
                            <p className="text-[11px] font-bold text-slate-700 leading-tight">{sc.shortName}</p>
                            <p className="text-xs sm:text-sm font-black text-slate-900 tabular-nums break-words mt-1">
                              {currency}{sc.monthlyDeposit.toLocaleString()}/m
                            </p>
                            <p className="text-[11px] font-bold text-emerald-700 mt-0.5">{sc.monthsLabel}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </motion.div>
              ) : (
                <motion.div
                  key="wishlist-empty"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.16 }}
                  data-glass="panel"
                  className="hidden lg:flex flex-col items-center justify-center h-full min-h-[380px] bg-slate-50/62 border border-white/80 rounded-3xl p-6 text-center space-y-3 relative overflow-hidden"
                >
                  <div className="w-28 h-28 relative rounded-2xl overflow-hidden border border-slate-200/80 shadow-sm bg-white p-2">
                    <Image
                      src="/empty_state_calc.jpg"
                      alt="Wishlist Cart Illustration"
                      width={112}
                      height={112}
                      loading="lazy"
                      sizes="112px"
                      className="w-full h-full object-cover rounded-xl"
                      referrerPolicy="no-referrer"
                    />
                  </div>
                  <div>
                    <p className="font-extrabold text-slate-900 text-sm">Set Target Price & Timeframe</p>
                    <p className="text-xs text-slate-700 font-medium mt-1 max-w-xs mx-auto leading-relaxed">
                      Automated daily, weekly, and monthly deposit targets will generate alongside interactive savings scenario pace charts.
                    </p>
                  </div>
                  <div className="flex items-center gap-2 text-[11px] font-bold text-teal-800 bg-teal-100 px-3 py-1.5 rounded-full border border-teal-200">
                    <Target className="w-3.5 h-3.5 shrink-0" />
                    <span>Smart Deposit Goal Tracker</span>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>

      {/* Saved Wishlist Cards Collection */}
      {savedWishlist.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center justify-between px-1">
            <h3 className="text-sm font-bold text-slate-700 uppercase tracking-wider flex items-center gap-2">
              <ShoppingBag className="w-4 h-4 text-emerald-500" /> Active Saved Wishlist ({savedWishlist.length})
            </h3>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {savedWishlist.map((item) => {
              const itemRemaining = Math.max(0, item.targetPrice - item.savedAmount);
              const itemProgress = Math.min(100, Math.round((item.savedAmount / item.targetPrice) * 100));
              const isDone = itemRemaining === 0;

              // Calculate days remaining to target
              const today = new Date();
              today.setHours(0, 0, 0, 0);
              const targetD = new Date(item.targetDate);
              targetD.setHours(0, 0, 0, 0);
              const itemDays = Math.max(0, Math.ceil((targetD.getTime() - today.getTime()) / (1000 * 60 * 60 * 24)));
              const itemDaily = itemDays > 0 ? itemRemaining / itemDays : itemRemaining;

              return (
                <div
                  key={item.id}
                  data-glass="list-item"
                  data-component-panel={isDone ? 'completed' : 'active'}
                  className="bg-white/62 rounded-2xl p-4 shadow-sm border border-white/80 space-y-3 hover:shadow-md transition-shadow flex flex-col justify-between"
                >
                  <div className="space-y-3">
                    <div className="flex justify-between items-start gap-2 min-w-0">
                      <div className="min-w-0 flex-1">
                        <h4 className="font-bold text-slate-900 text-base break-words leading-snug">{item.name}</h4>
                        <p className="text-xs text-slate-700 font-semibold mt-0.5">
                          Target Date: {item.targetDate || 'Flexible'} ({itemDays} days left)
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleDeleteWishlistItem(item.id)}
                        className="shrink-0 text-slate-600 hover:text-rose-600 p-1.5 rounded-lg transition-colors cursor-pointer"
                        title="Remove from wishlist"
                        aria-label={`Remove ${item.name} from wishlist`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    {/* Progress bar */}
                    <div>
                      <div className="flex flex-wrap justify-between items-center gap-x-2 gap-y-1 text-xs font-bold mb-1.5 tabular-nums">
                        <span className="text-slate-700 break-words">
                          Saved: {currency}{item.savedAmount.toLocaleString()} / {currency}{item.targetPrice.toLocaleString()}
                        </span>
                        <span className={isDone ? 'text-emerald-700 font-black' : 'text-slate-800'}>
                          {isDone ? '🎉 Goal Achieved!' : `${itemProgress}%`}
                        </span>
                      </div>

                      <div className="w-full h-2.5 bg-slate-200/80 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            isDone ? 'bg-gradient-to-r from-emerald-500 to-green-500' : 'bg-gradient-to-r from-emerald-500 to-teal-500'
                          }`}
                          style={{ width: `${itemProgress}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Deposit Action */}
                  {!isDone && (
                    <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 mt-2">
                      <div className="text-xs text-slate-700 font-semibold tabular-nums">
                        Need <span className="font-extrabold text-slate-900">{currency}{Math.ceil(itemDaily).toLocaleString()}/day</span>
                      </div>

                      <div className="flex gap-1.5 items-center shrink-0">
                        <input
                          type="text"
                          inputMode="decimal"
                          maxLength={UI_INPUT_LIMITS.calcAmountDigits + 1}
                          enterKeyHint="done"
                          value={depositAmountMap[item.id] || ''}
                          onChange={(e) =>
                            setDepositAmountMap({
                              ...depositAmountMap,
                              [item.id]: clampDecimal(
                                e.target.value,
                                UI_INPUT_LIMITS.calcAmountDigits
                              ),
                            })
                          }
                          onPaste={(e) =>
                            handleClampedPaste(
                              e,
                              depositAmountMap[item.id] || '',
                              (raw) => clampDecimal(raw, UI_INPUT_LIMITS.calcAmountDigits),
                              (next) =>
                                setDepositAmountMap((prev) => ({ ...prev, [item.id]: next }))
                            )
                          }
                          placeholder="+ Deposit"
                          className="w-24 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs font-bold text-slate-900 tabular-nums focus:outline-none focus:ring-1 focus:ring-emerald-400 scroll-mt-24 scroll-mb-40"
                        />
                        <button
                          type="button"
                          onClick={() => handleDeposit(item.id)}
                          className="bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700 text-white text-xs font-bold px-3 py-1.5 rounded-xl transition-all shadow-sm shadow-emerald-500/25 cursor-pointer"
                        >
                          Add
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
