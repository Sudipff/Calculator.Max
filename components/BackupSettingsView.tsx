'use client';

import React, { useEffect, useState } from 'react';
import { ArrowLeft, Calculator, CheckSquare, FileText } from 'lucide-react';
import { motion } from 'motion/react';
import {
  DEFAULT_BACKUP_PERMISSIONS,
  fetchBackupPermissionsFromCloud,
  getBackupPermissions,
  updateBackupPermissionsInCloud,
  type BackupPermissions,
} from '@/lib/backupPermissions';
import { flushOfflineCalculationsQueue } from '@/lib/historyStorage';
import { flushOfflineSyncQueue } from '@/lib/notesTasksStorage';
import { showNotification } from '@/lib/notifications';
import { GPU_STYLE, SPRING_SNAPPY } from '@/lib/motion';

interface BackupSettingsViewProps {
  currentUser: any;
  onBack: () => void;
}

interface BackupToggleSpec {
  key: keyof BackupPermissions;
  title: string;
  toastSubject: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
  iconBgClass: string;
}

const BACKUP_ITEMS: BackupToggleSpec[] = [
  {
    key: 'calculatorHistory',
    title: 'Calculator History',
    toastSubject: 'History backup',
    description: 'Automatically back up calculator activity',
    icon: Calculator,
    iconBgClass: 'bg-gradient-to-br from-blue-500 to-indigo-600 text-white shadow-sm shadow-blue-500/30',
  },
  {
    key: 'notes',
    title: 'Notes',
    toastSubject: 'Notes backup',
    description: 'Securely back up all your saved notes',
    icon: FileText,
    iconBgClass: 'bg-gradient-to-br from-amber-500 to-orange-500 text-white shadow-sm shadow-amber-500/30',
  },
  {
    key: 'tasks',
    title: 'Tasks',
    toastSubject: 'Task backup',
    description: 'Prevent data loss for your task lists',
    icon: CheckSquare,
    iconBgClass: 'bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-sm shadow-emerald-500/30',
  },
];

export default function BackupSettingsView({
  currentUser,
  onBack,
}: BackupSettingsViewProps) {
  const userId = currentUser?.id || null;
  const [permissions, setPermissions] = useState<BackupPermissions>(() =>
    getBackupPermissions(userId)
  );
  const [pendingKeys, setPendingKeys] = useState<
    Partial<Record<keyof BackupPermissions, boolean>>
  >({});

  useEffect(() => {
    let active = true;
    setPermissions(getBackupPermissions(userId));

    if (userId) {
      void fetchBackupPermissionsFromCloud(userId).then((cloudPerms) => {
        if (active) {
          setPermissions(cloudPerms);
        }
      });
    }

    return () => {
      active = false;
    };
  }, [userId]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onBack();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onBack]);

  const handleToggle = async (key: keyof BackupPermissions) => {
    if (pendingKeys[key]) return;
    const nextValue = !permissions[key];
    const nextPerms: BackupPermissions = {
      ...(permissions || DEFAULT_BACKUP_PERMISSIONS),
      [key]: nextValue,
    };
    const spec = BACKUP_ITEMS.find((item) => item.key === key);
    const subject = spec?.toastSubject || 'Backup';

    setPendingKeys((prev) => ({ ...prev, [key]: true }));
    try {
      const result = await updateBackupPermissionsInCloud(nextPerms, userId);
      if (!result.confirmed) {
        showNotification({
          id: `backup-prefs-${key}`,
          message: `Could not update ${subject.toLowerCase()} — check connection`,
          type: 'error',
          duration: 2400,
        });
        return;
      }

      setPermissions(result.permissions);
      showNotification({
        id: `backup-prefs-${key}`,
        message: `${subject} ${result.permissions[key] ? 'on' : 'off'}`,
        type: result.permissions[key] ? 'success' : 'info',
        duration: 2000,
      });

      if (result.permissions[key] && userId) {
        if (key === 'calculatorHistory') {
          void flushOfflineCalculationsQueue(userId);
        } else {
          void flushOfflineSyncQueue(userId);
        }
      }
    } finally {
      setPendingKeys((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
  };

  const activeBackupCount = BACKUP_ITEMS.filter((item) => permissions[item.key]).length;

  return (
    <div
      aria-label="Backup Management Settings"
      className="w-full pb-8 space-y-4 sm:space-y-5"
    >
      {/* Top Header Bar: Back Button + "Backup Settings" Title */}
      <div
        data-glass="header"
        className="sticky top-0 z-40 w-full pt-[max(0.625rem,env(safe-area-inset-top))] pb-3 bg-transparent transition-colors"
      >
        <div className="w-full max-w-5xl mx-auto px-3 sm:px-6 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            data-glass="back-btn"
            onClick={onBack}
            aria-label="Back to Subscription"
            title="Back to Subscription"
            className="min-w-[42px] min-h-[42px] rounded-2xl bg-white/60 border border-white/85 text-slate-800 flex items-center justify-center shadow-2xs transition-colors cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h2 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight truncate">
            Backup Settings
          </h2>
        </div>

        <span className="px-2.5 py-1 rounded-full text-[11px] font-extrabold tracking-wide bg-emerald-50/80 text-emerald-700 border border-emerald-200 whitespace-nowrap shrink-0 tabular-nums">
          {activeBackupCount}/{BACKUP_ITEMS.length} Active
        </span>
        </div>
      </div>

      {/* Independent Backup Permission Toggle Cards */}
      <section aria-labelledby="backup-permissions-heading" className="w-full max-w-5xl mx-auto px-3 sm:px-6 space-y-2.5">
        <div className="flex items-center justify-between gap-2 px-0.5">
          <h4
            id="backup-permissions-heading"
            className="text-xs sm:text-sm font-black uppercase tracking-wider text-slate-900"
          >
            Backup Permissions
          </h4>
          <span className="text-[11px] font-medium text-slate-500 whitespace-nowrap">
            Auto Cloud Sync
          </span>
        </div>

        <div className="w-full space-y-2.5 sm:space-y-3">
          {BACKUP_ITEMS.map((item) => {
            const isEnabled = permissions[item.key];
            const Icon = item.icon;
            return (
              <div
                key={item.key}
                data-glass="list-item"
                className="w-full bg-white/60 rounded-2xl border border-white/80 shadow-[0_2px_14px_rgba(15,23,42,0.04)] px-3.5 py-3.5 sm:px-5 sm:py-4 flex items-center justify-between gap-3 sm:gap-4"
              >
                <div className="flex items-center gap-3 sm:gap-3.5 min-w-0 flex-1">
                  <span
                    className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${item.iconBgClass}`}
                  >
                    <Icon className="w-5 h-5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <span className="block text-sm sm:text-[15px] font-bold text-slate-900 leading-snug">
                      {item.title}
                    </span>
                    <span className="block text-xs text-slate-500 leading-relaxed mt-0.5">
                      {item.description}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
                  <span
                    className={`text-[11px] font-extrabold uppercase tracking-wide ${
                      isEnabled ? 'text-emerald-600' : 'text-slate-400'
                    }`}
                  >
                    {isEnabled ? 'On' : 'Off'}
                  </span>
                  <button
                    type="button"
                    data-motion-control="true"
                    role="switch"
                    aria-checked={isEnabled}
                    aria-busy={Boolean(pendingKeys[item.key])}
                    aria-label={`Toggle ${item.title} backup`}
                    disabled={Boolean(pendingKeys[item.key])}
                    onClick={() => void handleToggle(item.key)}
                    className={`relative w-12 h-7 rounded-full transition-colors shrink-0 ${
                      pendingKeys[item.key] ? 'opacity-60 cursor-wait' : 'cursor-pointer'
                    } ${
                      isEnabled ? 'bg-emerald-500' : 'bg-slate-300'
                    }`}
                  >
                    <motion.span
                      animate={{ x: isEnabled ? 20 : 0 }}
                      transition={SPRING_SNAPPY}
                      style={GPU_STYLE}
                      className="absolute top-0.5 left-0.5 w-6 h-6 rounded-full bg-white shadow-xs"
                    />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
