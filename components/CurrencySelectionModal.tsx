'use client';

import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Check, Coins, Search, X } from 'lucide-react';
import {
  WORLD_CURRENCIES,
  filterWorldCurrencies,
  type CurrencyOption,
} from '@/lib/worldCurrencies';
import {
  BACKDROP_TRANSITION,
  GPU_STYLE,
  SIGNIN_ENTER_TRANSITION,
  SIGNIN_EXIT_TRANSITION,
} from '@/lib/motion';
import { UI_INPUT_LIMITS, clampChars, handleClampedPaste } from '@/lib/inputLimits';

interface CurrencySelectionModalProps {
  isOpen: boolean;
  onClose: () => void;
  currencies?: CurrencyOption[];
  selectedOption: CurrencyOption;
  onSelect: (option: CurrencyOption) => void;
}

export default function CurrencySelectionModal({
  isOpen,
  onClose,
  currencies = WORLD_CURRENCIES,
  selectedOption,
  onSelect,
}: CurrencySelectionModalProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const deferredQuery = useDeferredValue(searchQuery);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const listContainerRef = useRef<HTMLDivElement | null>(null);

  const filteredCountries = useMemo(
    () => filterWorldCurrencies(deferredQuery, currencies),
    [deferredQuery, currencies]
  );

  // Reset search and handle Escape key cleanly
  useEffect(() => {
    if (!isOpen) {
      setSearchQuery('');
      return;
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  // Reset list scroll to top when search changes
  useEffect(() => {
    if (listContainerRef.current) {
      listContainerRef.current.scrollTop = 0;
    }
  }, [deferredQuery]);

  if (typeof document === 'undefined') return null;

  const isFiltering = deferredQuery.trim().length > 0;
  const totalCount = currencies.length;

  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="currency-selection-backdrop"
          data-glass="backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={BACKDROP_TRANSITION}
          style={{ willChange: 'opacity' }}
          onClick={onClose}
          className="fixed inset-0 z-[100020] bg-slate-950/45 backdrop-blur-xl flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <motion.div
            data-glass="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="currency-selection-modal-title"
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0, transition: SIGNIN_ENTER_TRANSITION }}
            exit={{ opacity: 0, y: 16, transition: SIGNIN_EXIT_TRANSITION }}
            style={GPU_STYLE}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-lg max-h-[86dvh] sm:max-h-[80dvh] bg-white/80 dark:bg-slate-900/90 rounded-t-3xl sm:rounded-3xl shadow-2xl border border-white/80 dark:border-slate-700/75 flex flex-col overflow-hidden"
          >
            {/* Mobile drag handle indicator */}
            <div className="sm:hidden flex justify-center pt-2.5 pb-1 shrink-0">
              <span className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-600" aria-hidden="true" />
            </div>

            {/* Header */}
            <div className="px-4 sm:px-5 pt-2.5 sm:pt-4 pb-3 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-9 h-9 rounded-2xl bg-amber-100 dark:bg-amber-950/70 text-amber-600 dark:text-amber-300 flex items-center justify-center shrink-0">
                  <Coins className="w-[18px] h-[18px]" />
                </span>
                <div className="min-w-0">
                  <h3
                    id="currency-selection-modal-title"
                    className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white leading-tight truncate"
                  >
                    Currency Selection
                  </h3>
                  <p className="text-[12.5px] sm:text-[13px] font-medium text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                    {isFiltering
                      ? `${filteredCountries.length} of ${totalCount} countries`
                      : `All ${totalCount} countries`}
                  </p>
                </div>
              </div>

              <button
                type="button"
                data-glass="control"
                onClick={onClose}
                aria-label="Close currency selection"
                className="min-w-[40px] min-h-[40px] rounded-xl text-slate-700 dark:text-slate-200 hover:text-slate-950 dark:hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Search Bar */}
            <div className="px-4 sm:px-5 pb-3 shrink-0 border-b border-slate-100 dark:border-slate-800">
              <div className="relative w-full">
                <Search className="w-4 h-4 text-slate-600 dark:text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  ref={searchInputRef}
                  type="text"
                  inputMode="search"
                  maxLength={UI_INPUT_LIMITS.currencySearchChars}
                  data-glass="search"
                  enterKeyHint="search"
                  autoComplete="off"
                  spellCheck={false}
                  value={searchQuery}
                  onChange={(e) =>
                    setSearchQuery(clampChars(e.target.value, UI_INPUT_LIMITS.currencySearchChars))
                  }
                  onPaste={(e) =>
                    handleClampedPaste(
                      e,
                      searchQuery,
                      (raw) => clampChars(raw, UI_INPUT_LIMITS.currencySearchChars),
                      setSearchQuery
                    )
                  }
                  placeholder="Search country, currency, or code (e.g. USD, India)..."
                  aria-label="Search 196 countries and currencies"
                  className="w-full min-h-[44px] bg-white/75 dark:bg-slate-800/85 backdrop-blur-[10px] border border-slate-400 dark:border-slate-600 rounded-2xl pl-10 pr-11 py-2 text-sm sm:text-[15px] font-medium text-slate-950 dark:text-slate-100 placeholder:text-slate-600 dark:placeholder:text-slate-400 focus:outline-none focus:border-blue-600 dark:focus:border-sky-400 focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/50 transition-colors"
                />
                {searchQuery.length > 0 && (
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      setSearchQuery('');
                      searchInputRef.current?.focus();
                    }}
                    aria-label="Clear currency search"
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-700/70 flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              {/* Active Selection Summary Strip */}
              {!isFiltering && selectedOption && (
                <div className="mt-2.5 flex items-center justify-between gap-2 text-[12.5px] sm:text-[13px] text-slate-500 dark:text-slate-400 px-1">
                  <span className="truncate">
                    Current:{' '}
                    <span className="font-bold text-slate-800 dark:text-slate-100">
                      {selectedOption.flag} {selectedOption.country}
                    </span>{' '}
                    <span aria-hidden="true">·</span>{' '}
                    <span>{selectedOption.name}</span>
                  </span>
                  <span className="font-mono tabular-nums font-bold text-slate-700 dark:text-slate-200 shrink-0">
                    {selectedOption.symbol} {selectedOption.code}
                  </span>
                </div>
              )}
            </div>

            {/* Scrollable 196 Countries List */}
            <div
              ref={listContainerRef}
              role="listbox"
              aria-label="World countries and currencies"
              className="flex-1 overflow-y-auto overscroll-contain divide-y divide-slate-100 dark:divide-slate-800/80 px-2 sm:px-3 py-1.5 pb-3"
            >
              {filteredCountries.length === 0 ? (
                <div className="py-12 px-4 text-center space-y-2.5">
                  <p className="text-[15px] font-bold text-slate-700 dark:text-slate-200">
                    No matching countries found
                  </p>
                  <p className="text-[13px] text-slate-500 dark:text-slate-400">
                    Try searching by country name, currency name, or 3-letter code.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      searchInputRef.current?.focus();
                    }}
                    className="mt-1 inline-flex items-center justify-center px-4 py-2 min-h-[40px] rounded-xl bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-500 text-white text-[13px] font-bold transition-colors cursor-pointer"
                  >
                    Clear search
                  </button>
                </div>
              ) : (
                filteredCountries.map((option) => {
                  const isSelected = option.countryCode === selectedOption.countryCode;
                  return (
                    <button
                      key={option.countryCode}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onClick={() => {
                        onSelect(option);
                        onClose();
                      }}
                      className={`w-full min-h-[54px] px-3 py-2.5 rounded-2xl flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-blue-50/90 dark:bg-blue-950/60 text-blue-950 dark:text-blue-100'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/75 active:bg-slate-100 dark:active:bg-slate-800 text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <span
                          className="text-2xl leading-none shrink-0 select-none"
                          aria-hidden="true"
                        >
                          {option.flag}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="text-[15px] font-bold leading-snug truncate">
                            {option.country}
                          </div>
                          <div className="text-[12.5px] sm:text-[13px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                            <span>{option.name}</span>
                            <span className="mx-1.5" aria-hidden="true">
                              ·
                            </span>
                            <span className="font-mono tabular-nums font-semibold">
                              {option.code}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2.5 shrink-0">
                        <span
                          className={`font-mono tabular-nums text-[15px] font-extrabold ${
                            isSelected ? 'text-blue-600 dark:text-sky-400' : 'text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {option.symbol}
                        </span>
                        <span
                          className={`w-5 h-5 rounded-full flex items-center justify-center ${
                            isSelected ? 'bg-blue-600 dark:bg-sky-500 text-white' : 'text-transparent'
                          }`}
                          aria-hidden="true"
                        >
                          <Check className="w-3.5 h-3.5 stroke-[2.6]" />
                        </span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
