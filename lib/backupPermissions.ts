import { createClient } from '@/utils/supabase/client';
import { invalidateCacheKey, runDedupedSync } from './cacheFirst';

export interface BackupPermissions {
  calculatorHistory: boolean;
  notes: boolean;
  tasks: boolean;
}

export const DEFAULT_BACKUP_PERMISSIONS: BackupPermissions = {
  calculatorHistory: true,
  notes: true,
  tasks: true,
};

const BACKUP_PERMS_STORAGE_PREFIX = 'calculator-max-backup-perms-';
const l1BackupPermsCache = new Map<string, BackupPermissions>();

function getStorageKey(userId?: string | null): string {
  return `${BACKUP_PERMS_STORAGE_PREFIX}${userId ? userId.trim() : 'guest'}`;
}

export function getBackupPermissions(userId?: string | null): BackupPermissions {
  if (typeof window === 'undefined') {
    return { ...DEFAULT_BACKUP_PERMISSIONS };
  }
  const key = getStorageKey(userId);
  const cached = l1BackupPermsCache.get(key);
  if (cached) {
    return cached;
  }
  try {
    const raw = localStorage.getItem(key);
    if (!raw) {
      const defaults = { ...DEFAULT_BACKUP_PERMISSIONS };
      l1BackupPermsCache.set(key, defaults);
      return defaults;
    }
    const parsed = JSON.parse(raw);
    const normalized: BackupPermissions = {
      calculatorHistory:
        typeof parsed?.calculatorHistory === 'boolean' ? parsed.calculatorHistory : true,
      notes: typeof parsed?.notes === 'boolean' ? parsed.notes : true,
      tasks: typeof parsed?.tasks === 'boolean' ? parsed.tasks : true,
    };
    l1BackupPermsCache.set(key, normalized);
    return normalized;
  } catch {
    return { ...DEFAULT_BACKUP_PERMISSIONS };
  }
}

export function saveBackupPermissionsLocal(
  perms: BackupPermissions,
  userId?: string | null
): BackupPermissions {
  const normalized: BackupPermissions = {
    calculatorHistory: Boolean(perms.calculatorHistory),
    notes: Boolean(perms.notes),
    tasks: Boolean(perms.tasks),
  };

  const key = getStorageKey(userId);
  l1BackupPermsCache.set(key, normalized);

  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(key, JSON.stringify(normalized));
      window.dispatchEvent(
        new CustomEvent('calcmax:backup-permissions-changed', {
          detail: { userId: userId || null, permissions: normalized },
        })
      );
    } catch {
      // Ignore storage quota warnings
    }
  }

  return normalized;
}

export async function fetchBackupPermissionsFromCloud(
  userId?: string | null,
  options?: { force?: boolean }
): Promise<BackupPermissions> {
  const local = getBackupPermissions(userId);
  if (!userId || typeof window === 'undefined') {
    return local;
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return local;
  }

  return runDedupedSync(
    `backup-perms:${userId}`,
    async () => {
      try {
        const supabase = createClient();
        const {
          data: { session },
        } = await supabase.auth.getSession();

        const headers: Record<string, string> = {};
        if (session?.access_token) {
          headers['Authorization'] = `Bearer ${session.access_token}`;
        }

        const res = await fetch('/api/backup-settings', {
          method: 'GET',
          headers,
          cache: 'no-store',
        });

        if (res.ok) {
          const json = await res.json();
          if (json?.permissions) {
            return saveBackupPermissionsLocal(json.permissions, userId);
          }
        }
      } catch {
        // Fallback to local permissions if offline or endpoint unreachable
      }

      return getBackupPermissions(userId);
    },
    {
      force: options?.force,
      staleMs: 60_000,
      fallback: () => getBackupPermissions(userId),
    }
  );
}

export interface BackupUpdateResult {
  permissions: BackupPermissions;
  confirmed: boolean;
  syncedWithCloud: boolean;
}

export async function updateBackupPermissionsInCloud(
  perms: BackupPermissions,
  userId?: string | null
): Promise<BackupUpdateResult> {
  const normalized: BackupPermissions = {
    calculatorHistory: Boolean(perms.calculatorHistory),
    notes: Boolean(perms.notes),
    tasks: Boolean(perms.tasks),
  };

  if (!userId || typeof window === 'undefined') {
    const savedLocal = saveBackupPermissionsLocal(normalized, userId);
    return {
      permissions: savedLocal,
      confirmed: true,
      syncedWithCloud: false,
    };
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      permissions: getBackupPermissions(userId),
      confirmed: false,
      syncedWithCloud: false,
    };
  }

  try {
    const supabase = createClient();
    const {
      data: { session },
    } = await supabase.auth.getSession();

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (session?.access_token) {
      headers['Authorization'] = `Bearer ${session.access_token}`;
    }

    const res = await fetch('/api/backup-settings', {
      method: 'POST',
      headers,
      body: JSON.stringify(normalized),
    });

    if (!res.ok) {
      return {
        permissions: getBackupPermissions(userId),
        confirmed: false,
        syncedWithCloud: false,
      };
    }

    const json = await res.json().catch(() => null);
    if (!json?.ok || !json?.permissions) {
      return {
        permissions: getBackupPermissions(userId),
        confirmed: false,
        syncedWithCloud: false,
      };
    }

    const savedLocal = saveBackupPermissionsLocal(json.permissions, userId);
    invalidateCacheKey(`backup-perms:${userId}`);
    return {
      permissions: savedLocal,
      confirmed: true,
      syncedWithCloud: Boolean(json.syncedWithCloud),
    };
  } catch {
    return {
      permissions: getBackupPermissions(userId),
      confirmed: false,
      syncedWithCloud: false,
    };
  }
}
