'use client';

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Download, FileSpreadsheet, FileText, Loader2, X } from 'lucide-react';
import { useTheme } from '@/components/ThemeProvider';

export type DownloadFileKind = 'pdf' | 'csv' | 'excel' | 'file';

export interface DownloadConfirmConfig {
  title: string;
  subtitle?: string;
  fileKind?: DownloadFileKind;
  fileName?: string;
  summary?: string;
  description?: string;
  confirmLabel?: string;
  onConfirm: () => void | Promise<void>;
}

interface DownloadConfirmModalProps {
  config: DownloadConfirmConfig | null;
  onClose: () => void;
}

export default function DownloadConfirmModal({
  config,
  onClose,
}: DownloadConfirmModalProps) {
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === 'dark';
  const [mounted, setMounted] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!config) {
      setBusy(false);
      return;
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [config, busy, onClose]);

  if (!mounted) return null;

  const fileKind = config?.fileKind ?? 'file';
  const badgeText =
    fileKind === 'pdf'
      ? 'PDF'
      : fileKind === 'csv'
        ? 'CSV'
        : fileKind === 'excel'
          ? 'EXCEL'
          : 'FILE';

  const IconComponent =
    fileKind === 'pdf'
      ? FileText
      : fileKind === 'csv' || fileKind === 'excel'
        ? FileSpreadsheet
        : Download;

  const iconToneClass =
    fileKind === 'pdf'
      ? isDark
        ? 'bg-rose-500/15 text-rose-400 border-rose-500/30'
        : 'bg-rose-50 text-rose-600 border-rose-200/80'
      : fileKind === 'excel' || fileKind === 'csv'
        ? isDark
          ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
          : 'bg-emerald-50 text-emerald-600 border-emerald-200/80'
        : isDark
          ? 'bg-blue-500/15 text-blue-400 border-blue-500/30'
          : 'bg-blue-50 text-blue-600 border-blue-200/80';

  const handleConfirmClick = async () => {
    if (!config || busy) return;
    try {
      setBusy(true);
      await config.onConfirm();
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <AnimatePresence>
      {config && (
        <motion.div
          key="download-confirmation-backdrop"
          id="download-confirmation-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
          style={{ willChange: 'opacity' }}
          data-glass="backdrop"
          className="fixed inset-0 z-[100050] flex items-center justify-center p-4 bg-slate-950/40 backdrop-blur-xl"
          onClick={() => {
            if (!busy) onClose();
          }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="download-confirm-title"
        >
          <motion.div
            data-glass="modal"
            initial={{ opacity: 0, scale: 0.94, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 10 }}
            transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
            onClick={(e) => e.stopPropagation()}
            className={`rounded-3xl shadow-2xl border max-w-md w-full p-6 relative overflow-hidden isolate ${
              isDark
                ? 'bg-slate-900/90 border-slate-700/80 text-white'
                : 'bg-white/85 border-white/85 text-slate-900'
            }`}
          >
            <div className="flex items-start gap-3.5">
              <div
                className={`w-11 h-11 rounded-2xl border flex items-center justify-center shrink-0 shadow-xs ${iconToneClass}`}
              >
                <IconComponent className="w-5 h-5" />
              </div>

              <div className="flex-1 min-w-0">
                <h3
                  id="download-confirm-title"
                  className={`text-lg font-bold leading-tight ${
                    isDark ? 'text-white' : 'text-slate-900'
                  }`}
                >
                  {config.title}
                </h3>
                <p
                  className={`text-xs font-medium mt-0.5 ${
                    isDark ? 'text-slate-400' : 'text-slate-500'
                  }`}
                >
                  {config.subtitle || 'Confirm download to save this file to your device'}
                </p>
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={onClose}
                className={`p-1.5 rounded-xl transition-colors cursor-pointer shrink-0 disabled:opacity-50 ${
                  isDark
                    ? 'text-slate-400 hover:text-slate-200 hover:bg-slate-800'
                    : 'text-slate-400 hover:text-slate-600 hover:bg-slate-100'
                }`}
                aria-label="Close dialog"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {(config.fileName || config.summary) && (
              <div
                className={`mt-4 rounded-2xl p-3.5 border space-y-1.5 ${
                  isDark
                    ? 'bg-slate-950/60 border-slate-800'
                    : 'bg-slate-50 border-slate-200/80'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`text-[11px] font-bold uppercase tracking-wider font-mono px-2 py-0.5 rounded-md border ${
                      isDark
                        ? 'text-slate-200 bg-slate-800 border-slate-700'
                        : 'text-slate-700 bg-white border-slate-200'
                    }`}
                  >
                    {badgeText}
                  </span>
                  {config.summary && (
                    <span
                      className={`text-[11px] font-semibold truncate ${
                        isDark ? 'text-slate-400' : 'text-slate-500'
                      }`}
                    >
                      {config.summary}
                    </span>
                  )}
                </div>
                {config.fileName && (
                  <p
                    className={`text-xs font-mono font-semibold break-all ${
                      isDark ? 'text-slate-200' : 'text-slate-800'
                    }`}
                  >
                    {config.fileName}
                  </p>
                )}
              </div>
            )}

            <p
              className={`mt-3 text-xs leading-relaxed ${
                isDark ? 'text-slate-300' : 'text-slate-600'
              }`}
            >
              {config.description ||
                'Are you sure you want to download this file to your device?'}
            </p>

            <div
              className={`mt-6 flex items-center justify-end gap-2.5 pt-3 border-t ${
                isDark ? 'border-slate-800' : 'border-slate-100'
              }`}
            >
              <button
                type="button"
                disabled={busy}
                onClick={onClose}
                className={`px-4 py-2.5 rounded-xl border font-bold text-xs shadow-xs transition-colors cursor-pointer disabled:opacity-50 ${
                  isDark
                    ? 'border-slate-700 text-slate-200 bg-slate-800 hover:bg-slate-700'
                    : 'border-slate-200 text-slate-700 bg-white hover:bg-slate-50'
                }`}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleConfirmClick()}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs shadow-sm transition-colors cursor-pointer disabled:opacity-60 min-w-[104px]"
              >
                {busy ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Preparing...</span>
                  </>
                ) : (
                  <>
                    <Download className="w-3.5 h-3.5" />
                    <span>{config.confirmLabel || 'Download'}</span>
                  </>
                )}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
