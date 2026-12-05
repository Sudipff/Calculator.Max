import { NextRequest, NextResponse } from 'next/server';
import { assertOwnerMatch, checkRateLimit, requireAuth } from '@/lib/security';
import { getUserCalculations } from '@/lib/db/users';
import { createUserScopedSupabaseClient } from '@/lib/supabaseServer';
import {
  SubscriptionPlanId,
  TEN_MB_LIMIT_BYTES,
  getPlanLimitBytes,
  isValidPlanId,
} from '@/lib/subscriptionPlans';

export const dynamic = 'force-dynamic';

const DEFAULT_SEEDED_TASK_LIST_IDS = new Set([
  'default-my-tasks',
  'default-work',
  'default-shopping',
]);

function getUtf8ByteLength(payload: unknown): number {
  try {
    const str = typeof payload === 'string' ? payload : JSON.stringify(payload ?? '');
    return Buffer.byteLength(str, 'utf8');
  } catch {
    return 0;
  }
}

function projectCanonicalCalculationRows(rows: any[]): unknown[] {
  return rows.map((c) => ({
    type: c?.type || '',
    details: c?.details || '',
    result: c?.result || '',
  }));
}

function projectCanonicalNoteRows(rows: any[]): unknown[] {
  return rows.map((n) => ({
    id: n?.id || '',
    title: n?.title || '',
    content: n?.content || '',
    color: n?.color || 'default',
    is_pinned: Boolean(n?.is_pinned),
    is_checklist: Boolean(n?.is_checklist),
    checklist_items: Array.isArray(n?.checklist_items) ? n.checklist_items : [],
    labels: Array.isArray(n?.labels) ? n.labels : [],
    reminder_at: n?.reminder_at || null,
    is_emergency: Boolean(n?.is_emergency),
  }));
}

function projectCanonicalTaskRows(rows: any[]): unknown[] {
  return rows.map((t) => ({
    id: t?.id || '',
    list_id: t?.list_id || null,
    parent_id: t?.parent_id || null,
    title: t?.title || '',
    description: t?.description || '',
    completed: Boolean(t?.completed),
    is_starred: Boolean(t?.is_starred),
    priority: t?.priority || (t?.is_starred ? 'high' : 'medium'),
    due_date: t?.due_date || null,
    reminder_at: t?.reminder_at || null,
  }));
}

function projectCanonicalCustomListRows(rows: any[]): unknown[] {
  return rows
    .filter((l) => l?.id && !DEFAULT_SEEDED_TASK_LIST_IDS.has(String(l.id)))
    .map((l) => ({
      id: l.id,
      name: l.name || '',
      color: l.color || 'blue',
      is_default: Boolean(l.is_default),
    }));
}

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req, 'api/storage');
  if (!auth.ok) return auth.response;

  const ownerErr = await assertOwnerMatch(
    req,
    auth.actor,
    req.nextUrl.searchParams.get('userId') ?? req.nextUrl.searchParams.get('user_id'),
    'api/storage'
  );
  if (ownerErr) return ownerErr;

  const rate = checkRateLimit(`storage:get:${auth.actor.uid}`, 90, 60_000);
  if (!rate.allowed) {
    return NextResponse.json({ error: 'Rate limit exceeded.' }, { status: 429 });
  }

  const uid = auth.actor.uid;
  const token = auth.actor.token;

  let calculationsBytes = 0;
  let notesBytes = 0;
  let tasksBytes = 0;
  let calculationsCount = 0;
  let notesCount = 0;
  let tasksCount = 0;
  let planId: SubscriptionPlanId = 'starter';
  let limitBytes = TEN_MB_LIMIT_BYTES;
  let countryRegion = 'India';
  let hasCloudPlan = false;

  try {
    const supabase = createUserScopedSupabaseClient(token);
    if (supabase) {

      // 1. Query cloud tables & RPC plan/subscription status in parallel
      const [rpcRes, calcRes, notesRes, tasksRes, listsRes, subRes] = await Promise.all([
        supabase.rpc('get_user_storage_usage'),
        supabase.from('calculations').select('*').eq('user_id', uid),
        supabase.from('notes').select('*').eq('user_id', uid),
        supabase.from('tasks').select('*').eq('user_id', uid),
        supabase.from('task_lists').select('*').eq('user_id', uid),
        supabase.from('user_subscriptions').select('*').eq('user_id', uid).maybeSingle(),
      ]);

      const rpcData = !rpcRes.error && rpcRes.data && typeof rpcRes.data === 'object' ? rpcRes.data : null;
      if (rpcData) {
        if (isValidPlanId(rpcData.plan_id)) {
          planId = rpcData.plan_id;
          limitBytes = Math.max(
            Number(rpcData.limit_bytes) || 0,
            getPlanLimitBytes(planId)
          );
          hasCloudPlan = true;
        }
        if (rpcData.country_region) countryRegion = String(rpcData.country_region);
      }

      const calcRows = Array.isArray(calcRes.data) ? calcRes.data : [];
      const noteRows = Array.isArray(notesRes.data) ? notesRes.data : [];
      const taskRows = Array.isArray(tasksRes.data) ? tasksRes.data : [];
      const listRows = Array.isArray(listsRes.data) ? listsRes.data : [];

      const topLevelTaskRows = taskRows.filter((t) => !t?.parent_id);
      calculationsCount = calcRows.length;
      notesCount = noteRows.length;
      tasksCount = topLevelTaskRows.length;

      calculationsBytes =
        calcRows.length > 0 ? getUtf8ByteLength(projectCanonicalCalculationRows(calcRows)) : 0;
      notesBytes =
        noteRows.length > 0 ? getUtf8ByteLength(projectCanonicalNoteRows(noteRows)) : 0;

      const customListRows = tasksCount > 0 ? projectCanonicalCustomListRows(listRows) : [];
      tasksBytes =
        (taskRows.length > 0 ? getUtf8ByteLength(projectCanonicalTaskRows(taskRows)) : 0) +
        (customListRows.length > 0 ? getUtf8ByteLength(customListRows) : 0);

      if (subRes.data && isValidPlanId(subRes.data.plan_id)) {
        planId = subRes.data.plan_id;
        limitBytes = Math.max(
          Number(subRes.data.storage_limit_bytes) || 0,
          getPlanLimitBytes(planId)
        );
        hasCloudPlan = true;
      }
      if (subRes.data?.country_region) {
        countryRegion = String(subRes.data.country_region);
      }
    }
  } catch {
    // Fallback to Drizzle / PostgreSQL calculation measurement
  }

  if (calculationsCount === 0 && calculationsBytes === 0) {
    try {
      const dbCalcs = await getUserCalculations(uid, token);
      if (Array.isArray(dbCalcs) && dbCalcs.length > 0) {
        calculationsCount = dbCalcs.length;
        calculationsBytes = getUtf8ByteLength(projectCanonicalCalculationRows(dbCalcs));
      }
    } catch {
      // ignore
    }
  }

  const usedBytes = calculationsBytes + notesBytes + tasksBytes;

  return NextResponse.json(
    {
      usedBytes,
      limitBytes,
      breakdown: {
        calculationsBytes,
        notesBytes,
        tasksBytes,
      },
      counts: {
        calculations: calculationsCount,
        notes: notesCount,
        tasks: tasksCount,
      },
      planId,
      hasCloudPlan,
      countryRegion,
      syncedWithCloud: true,
      syncedAt: new Date().toISOString(),
    },
    {
      headers: { 'Cache-Control': 'no-store' },
    }
  );
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req, 'api/storage');
  if (!auth.ok) return auth.response;

  const rate = checkRateLimit(`storage:post:${auth.actor.uid}`, 30, 60_000);
  if (!rate.allowed) {
    return NextResponse.json({ error: 'Rate limit exceeded.' }, { status: 429 });
  }

  const uid = auth.actor.uid;
  const token = auth.actor.token;
  const body = await req.json().catch(() => ({}));

  if (body && typeof body === 'object') {
    const ownerErr = await assertOwnerMatch(
      req,
      auth.actor,
      (body as Record<string, unknown>).userId ?? (body as Record<string, unknown>).user_id,
      'api/storage'
    );
    if (ownerErr) return ownerErr;
  }

  const nextPlan: SubscriptionPlanId = isValidPlanId(body.planId) ? body.planId : 'starter';
  const nextCountry =
    typeof body.countryRegion === 'string' ? body.countryRegion.slice(0, 80) : undefined;

  // Upgrades to paid plans (pro, team, enterprise) require processing through /api/payments/checkout.
  if (nextPlan !== 'starter') {
    return NextResponse.json(
      {
        error: 'Payment gateway processing is required to upgrade to a paid plan.',
        requiresPayment: true,
      },
      { status: 402 }
    );
  }

  const nextLimitBytes = getPlanLimitBytes(nextPlan);

  try {
    const supabase = createUserScopedSupabaseClient(token);
    if (supabase) {

      const payload: Record<string, unknown> = {
        user_id: uid,
        plan_id: nextPlan,
        storage_limit_bytes: nextLimitBytes,
        status: 'active',
        updated_at: new Date().toISOString(),
      };
      if (nextCountry) {
        payload.country_region = nextCountry;
      }

      await supabase.from('user_subscriptions').upsert(payload, { onConflict: 'user_id' });
    }
  } catch {
    // Non-blocking if table not yet created in Supabase
  }

  return NextResponse.json({
    ok: true,
    planId: nextPlan,
    countryRegion: nextCountry,
    limitBytes: nextLimitBytes,
    syncedAt: new Date().toISOString(),
  });
}
