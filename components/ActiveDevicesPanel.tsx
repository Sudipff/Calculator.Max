'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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

interface CachedActiveDevices {
  sessions: ActiveDeviceSession[];
  updatedAt: string;
}

const CACHE_KEY_PREFIX = 'calcmax_active_devices_cache_v1:';
const MANUAL_REFRESH_COOLDOWN_MS = 2500;
const ACTION_DEBOUNCE_MS = 250;

// In-memory cache prevents any flicker or reload when toggling the accordion
const memorySessionsCache = new Map<string, CachedActiveDevices>();

function readCachedSessions(uid?: string | null): CachedActiveDevices | null {
  if (!uid || uid === 'demo-user-pro') return null;

  const mem = memorySessionsCache.get(uid);
  if (mem) return mem;

  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(`${CACHE_KEY_PREFIX}${uid}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedActiveDevices>;
    if (!Array.isArray(parsed?.sessions)) return null;
    const entry: CachedActiveDevices = {
      sessions: parsed.sessions,
      updatedAt:
        typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
    };
    memorySessionsCache.set(uid, entry);
    return entry;
  } catch {
    return null;
  }
}

function writeCachedSessions(uid: string | null | undefined, sessions: ActiveDeviceSession[]): string {
  const updatedAt = new Date().toISOString();
  if (!uid || uid === 'demo-user-pro') return updatedAt;

  const entry: CachedActiveDevices = { sessions, updatedAt };
  memorySessionsCache.set(uid, entry);

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(`${CACHE_KEY_PREFIX}${uid}`, JSON.stringify(entry));
    } catch {
      // Ignore storage quota or private mode restrictions
    }
  }
  return updatedAt;
}

function clearCachedSessions(uid?: string | null): void {
  if (!uid) return;
  memorySessionsCache.delete(uid);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(`${CACHE_KEY_PREFIX}${uid}`);
    } catch {
      // Ignore storage errors
    }
  }
}

function DeviceTypeIcon({ type, isCurrent }: { type: DeviceCategory; isCurrent: boolean }) {
  const iconClass = isCurrent
    ? 'w-5 h-5 text-emerald-600 dark:text-emerald-400'
    : 'w-5 h-5 text-slate-600 dark:text-slate-300';
  if (type === 'mobile') return <Smartphone className={iconClass} />;
  if (type === 'tablet') return <Tablet className={iconClass} />;
  return <Laptop className={iconClass} />;
}

export default function ActiveDevicesPanel({
  currentUser,
  onRemoteRevokedCurrent,
}: ActiveDevicesPanelProps) {
  const supabase = useMemo(() => createClient(), []);
  const uid: string | null = currentUser?.id ?? null;
  const isDemoUser = !uid || uid === 'demo-user-pro';

  const initialCache = !isDemoUser ? readCachedSessions(uid) : null;

  const [sessions, setSessions] = useState<ActiveDeviceSession[]>(
    () => initialCache?.sessions ?? []
  );
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string | null>(
    () => initialCache?.updatedAt ?? null
  );
  const [loading, setLoading] = useState<boolean>(() => !isDemoUser && initialCache === null);
  const [refreshing, setRefreshing] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [revokingOthers, setRevokingOthers] = useState(false);
  const [confirmRevokeOthers, setConfirmRevokeOthers] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cooldownUntilMs, setCooldownUntilMs] = useState<number>(0);

  // Request coordination refs (prevent overlapping requests, rapid double-clicks, and rate limiting)
  const mountedRef = useRef(true);
  const fetchInFlightRef = useRef<Promise<void> | null>(null);
  const debouncedFetchTimerRef = useRef<number | null>(null);
  const rateLimitUntilRef = useRef<number>(0);
  const revokeTimersRef = useRef<Map<string, number>>(new Map());
  const pendingRevokeIdsRef = useRef<Set<string>>(new Set());
  const revokeOthersTimerRef = useRef<number | null>(null);
  const revokeOthersInFlightRef = useRef<boolean>(false);

  useEffect(() => {
    mountedRef.current = true;
    const revokeTimers = revokeTimersRef.current;
    return () => {
      mountedRef.current = false;
      if (debouncedFetchTimerRef.current !== null) {
        window.clearTimeout(debouncedFetchTimerRef.current);
      }
      if (revokeOthersTimerRef.current !== null) {
        window.clearTimeout(revokeOthersTimerRef.current);
      }
      revokeTimers.forEach((timerId) => window.clearTimeout(timerId));
      revokeTimers.clear();
    };
  }, []);

  // Automatically clear button cooldown visual once rate-limit/refresh cooldown expires
  useEffect(() => {
    if (cooldownUntilMs <= Date.now()) return;
    const remaining = cooldownUntilMs - Date.now();
    const timer = window.setTimeout(() => {
      if (mountedRef.current) setCooldownUntilMs(0);
    }, remaining + 50);
    return () => window.clearTimeout(timer);
  }, [cooldownUntilMs]);

  const applyRateLimitBackoff = useCallback((res: Response, data: any) => {
    const headerSec = Number(res.headers.get('retry-after') || '0');
    const bodySec = Number(data?.retryAfterSeconds || 0);
    const waitSec = Math.max(5, Math.min(300, Math.ceil(Math.max(headerSec, bodySec, 15))));
    const until = Date.now() + waitSec * 1000;
    rateLimitUntilRef.current = until;
    if (mountedRef.current) {
      setCooldownUntilMs(until);
    }
    return waitSec;
  }, []);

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
    async (options?: { silent?: boolean }) => {
      const silent = options?.silent ?? false;

      if (isDemoUser || !uid) {
        setSessions([]);
        setLastUpdatedAt(null);
        setLoading(false);
        return;
      }

      const now = Date.now();
      if (now < rateLimitUntilRef.current) {
        if (!silent) {
          const waitSec = Math.max(1, Math.ceil((rateLimitUntilRef.current - now) / 1000));
          setError(`Please wait ${waitSec}s before refreshing again.`);
        }
        return;
      }

      if (fetchInFlightRef.current) {
        return fetchInFlightRef.current;
      }

      const run = (async () => {
        try {
          if (!silent) {
            setRefreshing(true);
            setCooldownUntilMs(Date.now() + MANUAL_REFRESH_COOLDOWN_MS);
          }
          setError(null);
          const headers = await getAuthHeaders();
          const res = await fetch('/api/auth/sessions', {
            method: 'GET',
            headers,
            cache: 'no-store',
          });
          const data = await res.json().catch(() => ({}));
          if (!mountedRef.current) return;

          if (res.status === 429) {
            const waitSec = applyRateLimitBackoff(res, data);
            setError(`Too many requests. Please wait ${waitSec}s before refreshing.`);
            return;
          }

          if (res.status === 401 && data?.revoked) {
            setSessions([]);
            clearCachedSessions(uid);
            if (onRemoteRevokedCurrent) {
              await onRemoteRevokedCurrent();
            }
            return;
          }

          if (!res.ok) {
            setError(data?.error || 'Could not load active device sessions.');
            return;
          }

          const nextSessions = Array.isArray(data?.sessions) ? data.sessions : [];
          const syncedAt = writeCachedSessions(uid, nextSessions);
          setSessions(nextSessions);
          setLastUpdatedAt(syncedAt);
        } catch {
          if (mountedRef.current && !silent) {
            setError('Unable to reach the session service right now.');
          }
        } finally {
          fetchInFlightRef.current = null;
          if (mountedRef.current) {
            setLoading(false);
            setRefreshing(false);
          }
        }
      })();

      fetchInFlightRef.current = run;
      return run;
    },
    [applyRateLimitBackoff, getAuthHeaders, isDemoUser, onRemoteRevokedCurrent, uid]
  );

  // Hydrate strictly from local cache; only fetch automatically if no cache exists yet.
  // Once cached, updates happen ONLY when the user manually triggers Refresh or signs out a device.
  useEffect(() => {
    if (isDemoUser || !uid) {
      setSessions([]);
      setLastUpdatedAt(null);
      setLoading(false);
      return;
    }

    const cached = readCachedSessions(uid);
    if (cached !== null) {
      setSessions(cached.sessions);
      setLastUpdatedAt(cached.updatedAt);
      setLoading(false);
      return;
    }

    setLoading(true);
    void fetchSessions({ silent: true });
  }, [isDemoUser, uid, fetchSessions]);

  const executeRevokeSession = useCallback(
    async (target: ActiveDeviceSession) => {
      if (pendingRevokeIdsRef.current.has(target.id)) return;
      const now = Date.now();
      if (now < rateLimitUntilRef.current) {
        const waitSec = Math.max(1, Math.ceil((rateLimitUntilRef.current - now) / 1000));
        setError(`Rate limit active. Please wait ${waitSec}s before signing out another device.`);
        return;
      }

      pendingRevokeIdsRef.current.add(target.id);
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
        if (!mountedRef.current) return;

        if (res.status === 429) {
          const waitSec = applyRateLimitBackoff(res, data);
          setError(`Too many sign-out requests. Please wait ${waitSec}s and try again.`);
          return;
        }

        if (!res.ok) {
          setError(data?.error || 'Could not sign out that device.');
          return;
        }

        setSessions((prev) => {
          const next = prev.filter((item) => item.id !== target.id);
          const syncedAt = writeCachedSessions(uid, next);
          setLastUpdatedAt(syncedAt);
          return next;
        });
        showNotification(`Signed out ${target.deviceName}.`, 'success');

        if (data?.revokedCurrentDevice && onRemoteRevokedCurrent) {
          clearCachedSessions(uid);
          await onRemoteRevokedCurrent();
        }
      } catch {
        if (mountedRef.current) {
          setError('Failed to terminate the device session.');
        }
      } finally {
        pendingRevokeIdsRef.current.delete(target.id);
        if (mountedRef.current) {
          setRevokingId((prev) => (prev === target.id ? null : prev));
        }
      }
    },
    [applyRateLimitBackoff, getAuthHeaders, onRemoteRevokedCurrent, uid]
  );

  const handleRevokeSession = (target: ActiveDeviceSession) => {
    if (pendingRevokeIdsRef.current.has(target.id) || revokeOthersInFlightRef.current) return;
    const existingTimer = revokeTimersRef.current.get(target.id);
    if (existingTimer !== undefined) {
      window.clearTimeout(existingTimer);
    }
    setRevokingId(target.id);
    const timer = window.setTimeout(() => {
      revokeTimersRef.current.delete(target.id);
      void executeRevokeSession(target);
    }, ACTION_DEBOUNCE_MS);
    revokeTimersRef.current.set(target.id, timer);
  };

  const executeRevokeAllOtherSessions = useCallback(async () => {
    if (revokeOthersInFlightRef.current) return;
    const now = Date.now();
    if (now < rateLimitUntilRef.current) {
      const waitSec = Math.max(1, Math.ceil((rateLimitUntilRef.current - now) / 1000));
      setError(`Rate limit active. Please wait ${waitSec}s and try again.`);
      return;
    }

    revokeOthersInFlightRef.current = true;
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
      if (!mountedRef.current) return;

      if (res.status === 429) {
        const waitSec = applyRateLimitBackoff(res, data);
        setError(`Too many sign-out requests. Please wait ${waitSec}s and try again.`);
        return;
      }

      if (!res.ok) {
        setError(data?.error || 'Could not sign out other devices.');
        return;
      }

      setSessions((prev) => {
        const next = prev.filter((item) => item.isCurrent);
        const syncedAt = writeCachedSessions(uid, next);
        setLastUpdatedAt(syncedAt);
        return next;
      });
      setConfirmRevokeOthers(false);
      const count = Number(data?.revokedCount || 0);
      showNotification(
        count > 0
          ? `Signed out ${count} other active ${count === 1 ? 'device' : 'devices'}.`
          : 'All other devices are signed out.',
        'success'
      );
    } catch {
      if (mountedRef.current) {
        setError('Failed to sign out other devices.');
      }
    } finally {
      revokeOthersInFlightRef.current = false;
      if (mountedRef.current) {
        setRevokingOthers(false);
      }
    }
  }, [applyRateLimitBackoff, getAuthHeaders, uid]);

  const handleRevokeAllOtherSessions = () => {
    if (revokeOthersInFlightRef.current) return;
    if (revokeOthersTimerRef.current !== null) {
      window.clearTimeout(revokeOthersTimerRef.current);
    }
    setRevokingOthers(true);
    revokeOthersTimerRef.current = window.setTimeout(() => {
      revokeOthersTimerRef.current = null;
      void executeRevokeAllOtherSessions();
    }, ACTION_DEBOUNCE_MS);
  };

  const handleManualRefresh = () => {
    if (refreshing || cooldownUntilMs > Date.now()) return;
    if (debouncedFetchTimerRef.current !== null) {
      window.clearTimeout(debouncedFetchTimerRef.current);
    }
    setRefreshing(true);
    debouncedFetchTimerRef.current = window.setTimeout(() => {
      debouncedFetchTimerRef.current = null;
      void fetchSessions({ silent: false });
    }, ACTION_DEBOUNCE_MS);
  };

  if (isDemoUser) {
    return (
      <div className="pt-3.5 border-t border-slate-200/80 dark:border-slate-800">
        <div className="flex items-center gap-2 text-base sm:text-[17px] font-bold text-slate-800 dark:text-slate-100">
          <Laptop className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
          <span>Active Devices</span>
        </div>
        <p className="mt-1.5 text-sm sm:text-[15px] text-slate-500 dark:text-slate-400 leading-relaxed">
          Sign in with your account to stay logged in across multiple devices simultaneously and manage active sessions remotely.
        </p>
      </div>
    );
  }

  const otherDevicesCount = sessions.filter((s) => !s.isCurrent).length;
  const isRefreshDisabled = refreshing || cooldownUntilMs > Date.now();

  return (
    <div className="pt-4 border-t border-slate-200/80 dark:border-slate-800 space-y-3.5">
      {/* Header row */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h5 className="text-base sm:text-[17px] font-bold text-slate-800 dark:text-slate-100">
              Active Devices
            </h5>
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-xs sm:text-[13px] font-bold bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20">
              {loading ? '...' : `${sessions.length} ${sessions.length === 1 ? 'device' : 'devices'}`}
            </span>
          </div>
          <p className="text-sm sm:text-[15px] text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
            Stay signed in across multiple devices at once. Tap Refresh to check for new sessions.
            {lastUpdatedAt && (
              <span className="ml-1.5 text-slate-400 dark:text-slate-500">
                · Updated {formatRelativeSessionTime(lastUpdatedAt)}
              </span>
            )}
          </p>
        </div>

        <button
          type="button"
          onClick={handleManualRefresh}
          disabled={isRefreshDisabled}
          aria-label="Refresh active devices"
          className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
        >
          <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
          <span className="hidden sm:inline">{refreshing ? 'Refreshing...' : 'Refresh'}</span>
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
            className="flex items-start gap-2.5 px-3.5 py-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 text-sm text-rose-700 dark:text-rose-300"
          >
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
            <span>{error}</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Sessions list */}
      {loading ? (
        <div className="space-y-2.5">
          <div className="h-16 rounded-xl bg-slate-200/60 dark:bg-slate-800/70 animate-pulse" />
        </div>
      ) : sessions.length === 0 ? (
        <div className="px-4 py-3.5 rounded-xl bg-white dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/80 text-sm sm:text-[15px] text-slate-500 dark:text-slate-400 flex items-center gap-2.5">
          <ShieldCheck className="w-5 h-5 text-emerald-500 shrink-0" />
          <span>No active device sessions cached. Tap Refresh to check.</span>
        </div>
      ) : (
        <div className="space-y-2.5">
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
                  className={`flex items-center justify-between gap-3 px-3.5 py-3 rounded-xl border transition-colors ${
                    session.isCurrent
                      ? 'bg-emerald-50/70 dark:bg-emerald-950/25 border-emerald-200/90 dark:border-emerald-800/60'
                      : 'bg-white dark:bg-slate-800/80 border-slate-200/90 dark:border-slate-700/80'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${
                        session.isCurrent
                          ? 'bg-emerald-500/12 border-emerald-500/25'
                          : 'bg-slate-100 dark:bg-slate-700/70 border-slate-200/80 dark:border-slate-600/60'
                      }`}
                    >
                      <DeviceTypeIcon type={session.deviceType} isCurrent={session.isCurrent} />
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[15px] sm:text-base font-bold text-slate-800 dark:text-slate-100 truncate">
                          {session.deviceName}
                        </span>
                        {session.isCurrent && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-bold bg-emerald-600 text-white shrink-0">
                            <CheckCircle2 className="w-3 h-3" />
                            This device
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2.5 flex-wrap text-[13px] sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5 opacity-75" />
                          {session.isCurrent
                            ? 'Active now'
                            : formatRelativeSessionTime(session.lastActiveAt)}
                        </span>
                        {session.ipAddress && session.ipAddress !== 'unknown' && (
                          <span className="inline-flex items-center gap-1">
                            <Globe className="w-3.5 h-3.5 opacity-75" />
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
                      onClick={() => handleRevokeSession(session)}
                      disabled={isBusy || revokingOthers}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-900/50 border border-rose-200 dark:border-rose-800/70 text-[13.5px] sm:text-sm font-bold text-rose-700 dark:text-rose-300 transition-colors cursor-pointer disabled:opacity-50 shrink-0"
                    >
                      {isBusy ? (
                        <RefreshCw className="w-4 h-4 animate-spin" />
                      ) : (
                        <LogOut className="w-4 h-4" />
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
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-white dark:bg-slate-800 hover:bg-rose-50 dark:hover:bg-rose-950/30 border border-slate-200 dark:border-slate-700 hover:border-rose-200 dark:hover:border-rose-800 text-sm sm:text-[15px] font-bold text-rose-600 dark:text-rose-400 transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>
                Sign Out All Other {otherDevicesCount === 1 ? 'Device' : `Devices (${otherDevicesCount})`}
              </span>
            </button>
          ) : (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-rose-50/90 dark:bg-rose-950/35 border border-rose-200 dark:border-rose-800/70">
              <p className="text-sm sm:text-[15px] font-semibold text-rose-800 dark:text-rose-200">
                Sign out {otherDevicesCount} other {otherDevicesCount === 1 ? 'device' : 'devices'}? This device will stay signed in.
              </p>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setConfirmRevokeOthers(false)}
                  disabled={revokingOthers}
                  className="px-3.5 py-2 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleRevokeAllOtherSessions}
                  disabled={revokingOthers}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-sm font-bold cursor-pointer disabled:opacity-50"
                >
                  {revokingOthers && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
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
