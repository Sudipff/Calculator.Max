const ADVANCE_INVOICE_DELETE_KEY = 'calc_pos_advance_invoice_delete_v1';

function getScopedPrefKey(prefix: string, userId?: string | null): string {
  const scope = userId && userId.trim() ? userId.trim() : 'guest';
  return `${prefix}:${scope}`;
}

export function getPosAdvanceInvoiceDeleteEnabled(userId?: string | null): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const scoped = localStorage.getItem(getScopedPrefKey(ADVANCE_INVOICE_DELETE_KEY, userId));
    if (scoped !== null) return scoped === 'true';
    return localStorage.getItem(ADVANCE_INVOICE_DELETE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setPosAdvanceInvoiceDeleteEnabled(
  enabled: boolean,
  userId?: string | null
): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(getScopedPrefKey(ADVANCE_INVOICE_DELETE_KEY, userId), String(enabled));
    localStorage.setItem(ADVANCE_INVOICE_DELETE_KEY, String(enabled));
    window.dispatchEvent(
      new CustomEvent('calcmax:pos-advance-delete-changed', {
        detail: { enabled },
      })
    );
  } catch {
    // ignore storage restrictions
  }
}
