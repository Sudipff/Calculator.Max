'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Globe,
  Laptop,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Tablet,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { createClient } from '@/utils/supabase/client';
import {
  ActiveDeviceSession,
  DeviceCategory,
  formatRelativeSessionTime,
  getOrCreateClientDeviceId,
} from '@/lib/deviceSession';
import { showNotification } from '@/lib/notifications';
import { FAST_FADE_TRANSITION, GPU_STYLE } from '@/lib/motion';

interface ActiveDevicesPanelProps {
  currentUser: any;
  onRemoteRevokedCurrent?: () => Promise<void> | void;
}

function DeviceTypeIcon({ type, isCurrent }: { type: DeviceCategory; isCurrent: boolean }) {
  const iconClass = isCurrent
    ? 'w-4 h-4 text-emerald-600 dark:text-emerald-400'
    : 'w-4 h-4 text-slate-600 dark:text-slate-300';
  if (type === 'mobile') return <Smartphone className={iconClass} />;
  if (type === 'tablet') return <Tablet className={iconClass} />;
  return <Laptop className={iconClass} />;
}

export default function ActiveDevicesPanel({
  currentUser,
  onRemoteRevokedCurrent,
}: ActiveDevicesPanelProps) {
  const supabase = useMemo(() => createClient(), []);
  const [sessions, setSessions] = useState<ActiveDeviceSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [revokingOthers, setRevokingOthers] = useState(false);
  const [confirmRevokeOthers, setConfirmRevokeOthers] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isDemoUser = !currentUser?.id || currentUser.id === 'demo-user-pro';

  const getAuthHeaders = useCallback(async (): Promise<Record<string, string>> => {
    const deviceId = getOrCreateClientDeviceId();
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'x-device-id': deviceId,
    };
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (session?.access_token) {
        headers.Authorization = `Bearer ${session.access_token}`;
      }
    } catch {
      // Fall back to HttpOnly cookie authentication
    }
    return headers;
  }, [supabase]);

  const fetchSessions = useCallback(
    async (silent = false) => {
      if (isDemoUser) {
        setSessions([]);
        setLoading(false);
        return;
      }
      try {
        if (!silent) setRefreshing(true);
        setError(null);
        const headers = await getAuthHeaders();
        const res = await fetch('/api/auth/sessions', {
          method: 'GET',
          headers,
          cache: 'no-store',
        });
        const data = await res.json().catch(() => ({}));

        if (res.status === 401 && data?.revoked) {
          setSessions([]);
          if (onRemoteRevokedCurrent) {
            await onRemoteRevokedCurrent();
          }
          return;
        }

        if (!res.ok) {
          setError(data?.error || 'Could not load active device sessions.');
          return;
        }

        setSessions(Array.isArray(data?.sessions) ? data.sessions : []);
      } catch {
        setError('Unable to reach the session service right now.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [getAuthHeaders, isDemoUser, onRemoteRevokedCurrent]
  );

  useEffect(() => {
    void fetchSessions(true);
  }, [fetchSessions]);

  // Live updates when another device signs in or is terminated
  useEffect(() => {
    if (isDemoUser || !currentUser?.id) return;
    const channel = supabase
      .channel(`active-devices-panel-${currentUser.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'user_active_sessions',
          filter: `user_id=eq.${currentUser.id}`,
        },
        () => {
          void fetchSessions(true);
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [currentUser?.id, isDemoUser, supabase, fetchSessions]);

  const handleRevokeSession = async (target: ActiveDeviceSession) => {
    try {
      setRevokingId(target.id);
      setError(null);
      const headers = await getAuthHeaders();
      const res = await fetch('/api/auth/sessions', {
        method: 'DELETE',
        headers,
        body: JSON.stringify({
          sessionId: target.id,
          deviceId: target.deviceId,
          currentDeviceId: getOrCreateClientDeviceId(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || 'Could not sign out that device.');
        return;
      }

      setSessions((prev) => prev.filter((item) => item.id !== target.id));
      showNotification(`Signed out ${target.deviceName}.`, 'success');

      if (data?.revokedCurrentDevice && onRemoteRevokedCurrent) {
        await onRemoteRevokedCurrent();
      }
    } catch {
      setError('Failed to terminate the device session.');
    } finally {
      setRevokingId(null);
    }
  };

  const handleRevokeAllOtherSessions = async () => {
    try {
      setRevokingOthers(true);
      setError(null);
      const headers = await getAuthHeaders();
      const currentDeviceId = getOrCreateClientDeviceId();
      const res = await fetch('/api/auth/sessions', {
        method: 'DELETE',
        headers,
        body: JSON.stringify({
          scope: 'others',
          currentDeviceId,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || 'Could not sign out other devices.');
        return;
      }

      setSessions((prev) => prev.filter((item) => item.isCurrent));
      setConfirmRevokeOthers(false);
      const count = Number(data?.revokedCount || 0);
      showNotification(
        count > 0
          ? `Signed out ${count} other active ${count === 1 ? 'device' : 'devices'}.`
          : 'All other devices are signed out.',
        'success'
      );
    } catch {
      setError('Failed to sign out other devices.');
    } finally {
      setRevokingOthers(false);
    }
  };

  if (isDemoUser) {
    return (
      <div className="pt-3 border-t border-slate-200/80 dark:border-slate-800">
        <div className="flex items-center gap-2 text-[13px] font-bold text-slate-700 dark:text-slate-200">
          <Laptop className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          <span>Active Devices</span>
        </div>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          Sign in with your account to stay logged in across multiple devices simultaneously and manage active sessions remotely.
        </p>
      </div>
    );
  }

  const otherDevicesCount = sessions.filter((s) => !s.isCurrent).length;

  return (
    <div className="pt-3.5 border-t border-slate-200/80 dark:border-slate-800 space-y-3">
      {/* Header row */}
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h5 className="text-[13.5px] sm:text-sm font-bold text-slate-800 dark:text-slate-100">
              Active Devices
            </h5>
            <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20">
              {loading ? '...' : `${sessions.length} ${sessions.length === 1 ? 'device' : 'devices'}`}
            </span>
          </div>
          <p className="text-[12px] text-slate-500 dark:text-slate-400 mt-0.5">
            Stay signed in across multiple devices at once. Remotely sign out any device below.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void fetchSessions(false)}
          disabled={refreshing}
          aria-label="Refresh active devices"
          className="inline-flex items-center justify-center w-8 h-8 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 transition-colors cursor-pointer disabled:opacity-50 shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {/* Error banner */}
      <AnimatePresence initial={false}>
        {error && (
          <motion.div
            key="active-devices-error"
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={FAST_FADE_TRANSITION}
            style={GPU_STYLE}
            className="flex items-start gap-2 px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 text-xs text-rose-700 dark:text-rose-300"
          >
            <AlertCircle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
            <span>{error}</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Sessions list */}
      {loading ? (
        <div className="space-y-2">
          <div className="h-14 rounded-xl bg-slate-200/60 dark:bg-slate-800/70 animate-pulse" />
        </div>
      ) : sessions.length === 0 ? (
        <div className="px-3.5 py-3 rounded-xl bg-white dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/80 text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
          <span>No other active device sessions found.</span>
        </div>
      ) : (
        <div className="space-y-2">
          <AnimatePresence initial={false}>
            {sessions.map((session) => {
              const isBusy = revokingId === session.id;
              const signedInDate = (() => {
                const parsed = Date.parse(session.createdAt);
                if (Number.isNaN(parsed)) return '';
                return new Date(parsed).toLocaleDateString(undefined, {
                  month: 'short',
                  day: 'numeric',
                });
              })();

              return (
                <motion.div
                  key={session.id}
                  layout
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.97 }}
                  transition={FAST_FADE_TRANSITION}
                  style={GPU_STYLE}
                  className={`flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl border transition-colors ${
                    session.isCurrent
                      ? 'bg-emerald-50/70 dark:bg-emerald-950/25 border-emerald-200/90 dark:border-emerald-800/60'
                      : 'bg-white dark:bg-slate-800/80 border-slate-200/90 dark:border-slate-700/80'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border ${
                        session.isCurrent
                          ? 'bg-emerald-500/12 border-emerald-500/25'
                          : 'bg-slate-100 dark:bg-slate-700/70 border-slate-200/80 dark:border-slate-600/60'
                      }`}
                    >
                      <DeviceTypeIcon type={session.deviceType} isCurrent={session.isCurrent} />
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[13px] font-bold text-slate-800 dark:text-slate-100 truncate">
                          {session.deviceName}
                        </span>
                        {session.isCurrent && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10.5px] font-bold bg-emerald-600 text-white shrink-0">
                            <CheckCircle2 className="w-2.5 h-2.5" />
                            This device
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2 flex-wrap text-[11.5px] text-slate-500 dark:text-slate-400 mt-0.5">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3 h-3 opacity-75" />
                          {session.isCurrent
                            ? 'Active now'
                            : formatRelativeSessionTime(session.lastActiveAt)}
                        </span>
                        {session.ipAddress && session.ipAddress !== 'unknown' && (
                          <span className="inline-flex items-center gap-1">
                            <Globe className="w-3 h-3 opacity-75" />
                            {session.ipAddress}
                          </span>
                        )}
                        {signedInDate && (
                          <span className="hidden sm:inline text-slate-400 dark:text-slate-500">
                            · Signed in {signedInDate}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {!session.isCurrent && (
                    <button
                      type="button"
                      onClick={() => void handleRevokeSession(session)}
                      disabled={isBusy || revokingOthers}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-900/50 border border-rose-200 dark:border-rose-800/70 text-[12px] font-bold text-rose-700 dark:text-rose-300 transition-colors cursor-pointer disabled:opacity-50 shrink-0"
                    >
                      {isBusy ? (
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <LogOut className="w-3.5 h-3.5" />
                      )}
                      <span>{isBusy ? 'Ending...' : 'Sign Out'}</span>
                    </button>
                  )}
                </motion.div>
              );
            })}
          </AnimatePresence>
        </div>
      )}

      {/* Bulk action: Sign out all other devices */}
      {otherDevicesCount > 0 && (
        <div className="pt-1">
          {!confirmRevokeOthers ? (
            <button
              type="button"
              onClick={() => setConfirmRevokeOthers(true)}
              disabled={revokingOthers}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-white dark:bg-slate-800 hover:bg-rose-50 dark:hover:bg-rose-950/30 border border-slate-200 dark:border-slate-700 hover:border-rose-200 dark:hover:border-rose-800 text-xs font-bold text-rose-600 dark:text-rose-400 transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>
                Sign Out All Other {otherDevicesCount === 1 ? 'Device' : `Devices (${otherDevicesCount})`}
              </span>
            </button>
          ) : (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-3 rounded-xl bg-rose-50/90 dark:bg-rose-950/35 border border-rose-200 dark:border-rose-800/70">
              <p className="text-xs font-semibold text-rose-800 dark:text-rose-200">
                Sign out {otherDevicesCount} other {otherDevicesCount === 1 ? 'device' : 'devices'}? This device will stay signed in.
              </p>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setConfirmRevokeOthers(false)}
                  disabled={revokingOthers}
                  className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void handleRevokeAllOtherSessions()}
                  disabled={revokingOthers}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {revokingOthers && <RefreshCw className="w-3 h-3 animate-spin" />}
                  <span>Confirm</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
