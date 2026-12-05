'use client';

import React, { useState, useMemo, useEffect } from 'react';
import {
  Cake,
  Clock,
  RotateCcw,
  Copy,
  Check,
  AlertCircle,
  CheckCircle2,
  Calendar,
  Hourglass,
  Star,
  Compass,
  Heart,
  ChevronDown,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

import { computeAgeDetails } from '../lib/basicCalculators';
import { showNotification } from '@/lib/notifications';

interface AgeCalculatorProps {
  triggerVibration: (type?: 'success' | 'error' | 'click' | 'reset') => void;
  onSaveHistory: (type: string, details: string, result: string) => void;
}

const formatDateToISO = (date: Date): string => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

export default function AgeCalculator({ triggerVibration, onSaveHistory }: AgeCalculatorProps) {
  const todayISO = useMemo(() => formatDateToISO(new Date()), []);

  // Dates state
  const [birthDate, setBirthDate] = useState<string>('');
  const [targetDate, setTargetDate] = useState<string>(todayISO);
  const [copied, setCopied] = useState<boolean>(false);
  const [saved, setSaved] = useState<boolean>(false);
  const [activeTabSection, setActiveTabSection] = useState<'main' | 'milestones' | 'astro'>('main');

  // Strict Validation Logic
  const validationError = useMemo(() => {
    if (!birthDate) return null;
    if (!targetDate) return 'Please select a target date.';

    const dob = new Date(birthDate + 'T00:00:00');
    const target = new Date(targetDate + 'T00:00:00');

    if (isNaN(dob.getTime())) return 'Invalid date of birth provided.';
    if (isNaN(target.getTime())) return 'Invalid target date provided.';

    if (dob.getFullYear() < 1900) {
      return 'Birth year cannot be before 1900.';
    }

    if (dob.getTime() > target.getTime()) {
      return 'Date of birth cannot be later than the target date.';
    }

    return null;
  }, [birthDate, targetDate]);

  // Precise DST-safe Age & Next Birthday Calculation
  const calculation = useMemo(() => {
    if (validationError || !birthDate || !targetDate) return null;
    return computeAgeDetails(birthDate, targetDate);
  }, [birthDate, targetDate, validationError]);

  const handleCopy = () => {
    if (!calculation) return;
    const text = `Age: ${calculation.ageString}\nBorn: ${birthDate} (${calculation.bornWeekday})\nNext Birthday: ${calculation.nextBdayString}\nTotal Days: ${calculation.totalDays.toLocaleString()}`;
    navigator.clipboard?.writeText(text);
    setCopied(true);
    triggerVibration('click');
    showNotification({
      id: 'age-copy',
      message: 'Copied to clipboard',
      type: 'success',
      duration: 1800,
    });
    setTimeout(() => setCopied(false), 2000);
  };

  const handleSave = () => {
    if (!calculation) return;
    const details = `DOB: ${birthDate} (${calculation.bornWeekday}) | Target Date: ${targetDate} | Total Days: ${calculation.totalDays.toLocaleString()} | Total Months: ${calculation.totalMonths.toLocaleString()} | Next Birthday: ${calculation.nextBdayString} | Zodiac: ${calculation.westernZodiac}`;
    const result = calculation.ageString;
    onSaveHistory('Age', details, result);
    setSaved(true);
    triggerVibration('success');
    showNotification({
      id: 'age-save',
      message: 'Saved to history',
      type: 'success',
      duration: 2000,
    });
    setTimeout(() => setSaved(false), 2000);
  };

  const handleReset = () => {
    setBirthDate('');
    setTargetDate(todayISO);
    triggerVibration('reset');
  };

  return (
    <div className="w-full max-w-4xl mx-auto space-y-6">
      {/* Main Input Grid Card */}
      <div
        data-glass="surface"
        className="bg-white/65 rounded-3xl p-6 md:p-7 shadow-[0_8px_30px_rgb(0,0,0,0.04)] border border-white/80 space-y-6"
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 items-start min-w-0">
          {/* Date of Birth Input */}
          <div className="min-w-0">
            <label
              htmlFor="age-dob-input"
              className="min-h-[26px] text-xs font-bold text-slate-600 uppercase tracking-wider mb-2 flex items-center justify-between gap-2"
            >
              <span className="flex items-center gap-1.5">
                <Cake className="w-4 h-4 text-rose-500 shrink-0" />
                <span>Date of Birth (DOB)</span>
              </span>
            </label>
            <div className="relative flex items-center w-full">
              <input
                id="age-dob-input"
                type="date"
                max={targetDate || todayISO}
                value={birthDate}
                onChange={(e) => {
                  setBirthDate(e.target.value);
                  triggerVibration('click');
                }}
                className={`age-date-input w-full min-w-0 min-h-[54px] bg-slate-50 border-2 rounded-2xl py-3.5 pl-4 pr-14 font-bold text-slate-800 text-left leading-normal focus:bg-white focus:ring-4 transition-all outline-none cursor-pointer ${
                  validationError && (!birthDate || birthDate > targetDate)
                    ? 'border-red-300 focus:border-red-500 focus:ring-red-100 text-red-900'
                    : 'border-slate-200/80 focus:border-rose-500 focus:ring-rose-100'
                }`}
              />
              <span
                aria-hidden="true"
                className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 w-10 h-10 rounded-xl bg-rose-500/12 text-rose-600 flex items-center justify-center"
              >
                <ChevronDown className="w-6 h-6 stroke-[2.5]" />
              </span>
            </div>
            <p className="text-[11px] text-slate-400 mt-1.5 flex items-center justify-between gap-2">
              <span>Select your actual birthday</span>
              <span className="font-semibold text-slate-600 shrink-0">
                {birthDate ? new Date(birthDate + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : 'None'}
              </span>
            </p>
          </div>

          {/* Age at the Date of (Target Date) */}
          <div className="min-w-0">
            <label
              htmlFor="age-target-input"
              className="min-h-[26px] text-xs font-bold text-slate-600 uppercase tracking-wider mb-2 flex items-center justify-between gap-2"
            >
              <span className="flex items-center gap-1.5">
                <Calendar className="w-4 h-4 text-blue-500 shrink-0" />
                <span>Age at the Date of</span>
              </span>
              <button
                type="button"
                onClick={() => {
                  setTargetDate(todayISO);
                  triggerVibration('click');
                }}
                className="text-[10px] font-bold text-rose-600 hover:text-rose-700 bg-rose-50 hover:bg-rose-100 px-2.5 py-1 rounded-lg transition-colors cursor-pointer shrink-0"
              >
                Set Today
              </button>
            </label>
            <div className="relative flex items-center w-full">
              <input
                id="age-target-input"
                type="date"
                min={birthDate}
                value={targetDate}
                onChange={(e) => {
                  setTargetDate(e.target.value);
                  triggerVibration('click');
                }}
                className={`age-date-input w-full min-w-0 min-h-[54px] bg-slate-50 border-2 rounded-2xl py-3.5 pl-4 pr-14 font-bold text-slate-800 text-left leading-normal focus:bg-white focus:ring-4 transition-all outline-none cursor-pointer ${
                  validationError && (!targetDate || birthDate > targetDate)
                    ? 'border-red-300 focus:border-red-500 focus:ring-red-100 text-red-900'
                    : 'border-slate-200/80 focus:border-blue-500 focus:ring-blue-100'
                }`}
              />
              <span
                aria-hidden="true"
                className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 w-10 h-10 rounded-xl bg-blue-500/12 text-blue-600 flex items-center justify-center"
              >
                <ChevronDown className="w-6 h-6 stroke-[2.5]" />
              </span>
            </div>
            <p className="text-[11px] text-slate-400 mt-1.5 flex items-center justify-between gap-2">
              <span>Defaults to current date</span>
              <span className="font-semibold text-slate-600 shrink-0">
                {targetDate ? new Date(targetDate + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : 'None'}
              </span>
            </p>
          </div>
        </div>

        {/* Reset Button */}
        <div className="pt-2 flex items-center justify-end border-t border-slate-100">
          <button
            type="button"
            data-glass="control"
            onClick={handleReset}
            className="px-4 py-2 rounded-xl bg-white/60 hover:bg-rose-50 border border-white/75 hover:border-rose-200 text-slate-700 hover:text-rose-600 text-xs font-bold transition-all active:scale-95 flex items-center gap-2 cursor-pointer shadow-xs"
            title="Reset to default dates"
          >
            <RotateCcw className="w-3.5 h-3.5 text-rose-500" />
            <span>Reset</span>
          </button>
        </div>

        {/* Validation Error Alert */}
        {validationError && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            className="bg-red-50 border border-red-200 rounded-2xl p-4 flex items-center gap-3 text-red-800"
          >
            <AlertCircle className="w-5 h-5 text-red-500 shrink-0" />
            <div className="text-xs sm:text-sm font-semibold">{validationError}</div>
          </motion.div>
        )}
      </div>

      {/* Results Section */}
      {calculation && !validationError && (
        <div className="space-y-6">
          {/* Main Birthday Banner if today is birthday */}
          {calculation.isBirthdayToday && (
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              className="bg-gradient-to-r from-amber-500 to-rose-500 text-white rounded-3xl p-5 shadow-lg flex items-center gap-4"
            >
              <div className="w-12 h-12 rounded-2xl bg-white/20 flex items-center justify-center shrink-0 text-2xl">
                🎂
              </div>
              <div className="flex-1">
                <h3 className="font-extrabold text-lg">Happy Birthday! 🎉</h3>
                <p className="text-xs text-amber-100">
                  Today you turn exactly {calculation.years} years old! Wishing you joy, health, and prosperity!
                </p>
              </div>
            </motion.div>
          )}

          {/* Primary Age Display Cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* Years Card */}
            <div
              data-component-panel="completed"
              className="bg-gradient-to-br from-rose-500 via-rose-600 to-pink-600 rounded-3xl p-6 text-white border border-white/25 shadow-lg shadow-rose-500/25 relative overflow-hidden"
            >
              <div className="text-xs uppercase font-bold text-rose-100 tracking-wider mb-1">
                Completed Years
              </div>
              <div className="text-5xl font-black tracking-tight">{calculation.years}</div>
              <div className="text-xs text-rose-50 font-medium mt-2 flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5" />
                <span>Solar revolutions</span>
              </div>
            </div>

            {/* Months Card */}
            <div
              data-component-panel="active"
              className="bg-gradient-to-br from-fuchsia-500 to-pink-600 rounded-3xl p-6 text-white border border-white/25 shadow-lg shadow-pink-500/25 relative overflow-hidden"
            >
              <div className="text-xs uppercase font-bold text-pink-100 tracking-wider mb-1">
                Remaining Months
              </div>
              <div className="text-5xl font-black tracking-tight">{calculation.months}</div>
              <div className="text-xs text-pink-50 font-medium mt-2 flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5" />
                <span>Months past last birthday</span>
              </div>
            </div>

            {/* Days Card */}
            <div
              data-component-panel="active"
              className="bg-gradient-to-br from-violet-600 to-purple-700 rounded-3xl p-6 text-white border border-white/25 shadow-lg shadow-purple-600/25 relative overflow-hidden"
            >
              <div className="text-xs uppercase font-bold text-purple-100 tracking-wider mb-1">
                Remaining Days
              </div>
              <div className="text-5xl font-black tracking-tight">{calculation.days}</div>
              <div className="text-xs text-purple-50 font-medium mt-2 flex items-center gap-1.5">
                <Hourglass className="w-3.5 h-3.5" />
                <span>Days past last month</span>
              </div>
            </div>
          </div>

          {/* Exact Summary & Actions Ribbon */}
          <div
            data-glass="surface"
            className="bg-white/65 rounded-3xl p-5 md:p-6 shadow-[0_8px_30px_rgb(0,0,0,0.04)] border border-white/80 flex flex-col md:flex-row items-start md:items-center justify-between gap-4"
          >
            <div className="space-y-1">
              <div className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                Full Chronological Age
              </div>
              <div className="text-xl md:text-2xl font-black text-slate-800">
                {calculation.ageString}
              </div>
              <div className="text-xs text-slate-500 font-medium">
                Day of Birth: <span className="font-bold text-rose-600">{calculation.bornWeekday}</span>
              </div>
            </div>

            <div className="flex items-center gap-2.5 w-full md:w-auto">
              <button
                type="button"
                data-glass="control"
                onClick={handleCopy}
                className="flex-1 md:flex-initial px-4 py-3 rounded-2xl bg-white/60 hover:bg-white/80 text-slate-700 text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer active:scale-95"
                title="Copy age summary to clipboard"
              >
                {copied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>

              <button
                type="button"
                onClick={handleSave}
                className="flex-1 md:flex-initial px-5 py-3 rounded-2xl bg-gradient-to-r from-rose-500 to-pink-600 hover:from-rose-600 hover:to-pink-700 text-white text-xs font-bold transition-all flex items-center justify-center gap-1.5 shadow-lg shadow-rose-500/25 cursor-pointer active:scale-95"
                title="Save calculation to history database"
              >
                {saved && <CheckCircle2 className="w-4 h-4" />}
                <span>{saved ? 'Saved to DB' : 'Save to History'}</span>
              </button>
            </div>
          </div>

          {/* Next Birthday Countdown Card */}
          <div
            data-component-panel="active"
            className="bg-gradient-to-br from-indigo-800 via-violet-900 to-purple-950 rounded-3xl p-6 md:p-7 text-white border border-white/20 shadow-xl shadow-indigo-900/25 relative overflow-hidden"
          >
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-white/10 flex items-center justify-center text-amber-300">
                  <Cake className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-base text-white">Next Birthday Countdown</h3>
                  <p className="text-xs text-slate-300">
                    {calculation.nextBirthdayDate.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}
                  </p>
                </div>
              </div>

              <div className="bg-white/10 px-3.5 py-1 rounded-full text-xs font-semibold text-indigo-200 border border-white/10">
                Turning {calculation.nextAge} years old
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
              <div className="bg-white/5 rounded-2xl p-3 border border-white/10">
                <div className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">
                  Months Left
                </div>
                <div className="text-2xl font-extrabold text-amber-300 mt-0.5">
                  {calculation.nextBdayMonths}
                </div>
              </div>

              <div className="bg-white/5 rounded-2xl p-3 border border-white/10">
                <div className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">
                  Days Left
                </div>
                <div className="text-2xl font-extrabold text-amber-300 mt-0.5">
                  {calculation.nextBdayDays}
                </div>
              </div>

              <div className="bg-white/5 rounded-2xl p-3 border border-white/10">
                <div className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">
                  Total Days Left
                </div>
                <div className="text-2xl font-extrabold text-white mt-0.5">
                  {calculation.daysUntilNextBday}
                </div>
              </div>

              <div className="bg-white/5 rounded-2xl p-3 border border-white/10">
                <div className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">
                  Weekday
                </div>
                <div className="text-sm font-extrabold text-indigo-200 mt-2 truncate">
                  {calculation.nextBirthdayWeekday}
                </div>
              </div>
            </div>
          </div>

          {/* Additional Life Statistics & Milestones */}
          <div
            data-glass="surface"
            className="bg-white/65 rounded-3xl p-6 md:p-7 shadow-[0_8px_30px_rgb(0,0,0,0.04)] border border-white/80"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 mb-5">
              <h3 className="text-base font-bold text-slate-800 flex items-center gap-2">
                <Hourglass className="w-5 h-5 text-rose-500" />
                <span>Life Summary in Other Units</span>
              </h3>
              <div data-glass="tablist" className="flex gap-1 p-1 rounded-xl">
                <button
                  type="button"
                  data-glass={activeTabSection === 'main' ? 'tab-active' : 'tab'}
                  onClick={() => setActiveTabSection('main')}
                  className={`px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    activeTabSection === 'main' ? 'text-white shadow-xs' : 'text-slate-600'
                  }`}
                >
                  Units
                </button>
                <button
                  type="button"
                  data-glass={activeTabSection === 'astro' ? 'tab-active' : 'tab'}
                  onClick={() => setActiveTabSection('astro')}
                  className={`px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    activeTabSection === 'astro' ? 'text-white shadow-xs' : 'text-slate-600'
                  }`}
                >
                  Zodiac & Fun
                </button>
              </div>
            </div>

            {activeTabSection === 'main' ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3.5">
                <div data-glass="panel" data-component-panel="active" className="bg-slate-50/62 rounded-2xl p-3.5 border border-white/80">
                  <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">
                    Total Months
                  </span>
                  <span className="text-lg md:text-xl font-black text-slate-800 mt-1 block">
                    {calculation.totalMonths.toLocaleString()}
                  </span>
                </div>

                <div data-glass="panel" data-component-panel="active" className="bg-slate-50/62 rounded-2xl p-3.5 border border-white/80">
                  <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">
                    Total Weeks
                  </span>
                  <span className="text-lg md:text-xl font-black text-slate-800 mt-1 block">
                    {calculation.totalWeeks.toLocaleString()}
                  </span>
                  <span className="text-[10px] text-slate-400 font-medium">
                    +{calculation.remainingDaysAfterWeeks} days
                  </span>
                </div>

                <div data-glass="panel" data-component-panel="active" className="bg-slate-50/62 rounded-2xl p-3.5 border border-white/80">
                  <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">
                    Total Days
                  </span>
                  <span className="text-lg md:text-xl font-black text-rose-600 mt-1 block">
                    {calculation.totalDays.toLocaleString()}
                  </span>
                </div>

                <div data-glass="panel" data-component-panel="active" className="bg-slate-50/62 rounded-2xl p-3.5 border border-white/80">
                  <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">
                    Total Hours
                  </span>
                  <span className="text-lg md:text-xl font-black text-slate-800 mt-1 block">
                    {calculation.totalHours.toLocaleString()}
                  </span>
                </div>

                <div data-glass="panel" data-component-panel="active" className="bg-slate-50/62 rounded-2xl p-3.5 border border-white/80">
                  <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">
                    Total Minutes
                  </span>
                  <span className="text-lg md:text-xl font-black text-slate-800 mt-1 block">
                    {calculation.totalMinutes.toLocaleString()}
                  </span>
                </div>

                <div data-glass="panel" data-component-panel="active" className="bg-slate-50/62 rounded-2xl p-3.5 border border-white/80">
                  <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">
                    Total Seconds
                  </span>
                  <span className="text-lg md:text-xl font-black text-slate-800 mt-1 block truncate">
                    {calculation.totalSeconds.toLocaleString()}
                  </span>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div data-glass="panel" data-component-panel="active" data-panel-tone="rose" className="bg-rose-100/85 border border-rose-300 rounded-2xl p-4 shadow-2xs">
                  <div className="text-[11px] font-bold text-rose-700 uppercase tracking-wider flex items-center gap-1.5">
                    <Star className="w-3.5 h-3.5" /> Western Zodiac
                  </div>
                  <div className="text-xl font-black text-rose-900 mt-1 flex items-center gap-2">
                    <span className="text-2xl">{calculation.westernZodiac.symbol}</span>
                    <span>{calculation.westernZodiac.name}</span>
                  </div>
                  <div className="text-[11px] text-rose-700 font-semibold mt-0.5">
                    {calculation.westernZodiac.element} Element • {calculation.westernZodiac.dates}
                  </div>
                </div>

                <div data-glass="panel" data-component-panel="active" data-panel-tone="amber" className="bg-amber-100/85 border border-amber-300 rounded-2xl p-4 shadow-2xs">
                  <div className="text-[11px] font-bold text-amber-800 uppercase tracking-wider flex items-center gap-1.5">
                    <Compass className="w-3.5 h-3.5" /> Chinese Zodiac
                  </div>
                  <div className="text-xl font-black text-amber-950 mt-1">
                    Year of the {calculation.chineseZodiac}
                  </div>
                  <div className="text-[11px] text-amber-700 font-semibold mt-0.5">
                    Based on lunar cycle
                  </div>
                </div>

                <div data-glass="panel" data-component-panel="active" data-panel-tone="purple" className="bg-purple-100/85 border border-purple-300 rounded-2xl p-4 shadow-2xs">
                  <div className="text-[11px] font-bold text-purple-700 uppercase tracking-wider flex items-center gap-1.5">
                    <Heart className="w-3.5 h-3.5" /> Half Birthday
                  </div>
                  <div className="text-xl font-black text-purple-900 mt-1">
                    {calculation.halfBdayDate}
                  </div>
                  <div className="text-[11px] text-purple-700 font-semibold mt-0.5">
                    6 months from your birthday
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
