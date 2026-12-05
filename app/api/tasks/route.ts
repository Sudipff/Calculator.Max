import { NextRequest, NextResponse } from 'next/server';
import { assertOwnerMatch, checkRateLimit, getClientIp, requireAuth } from '@/lib/security';
import { validateResourceId, validateTaskOrListPayload } from '@/lib/validation';
import { checkServerStorageQuotaForInsert } from '@/lib/serverStorageQuota';
import { createUserScopedSupabaseClient, verifyRowOwnership } from '@/lib/supabaseServer';
import { logSecurityEvent } from '@/lib/auditLog';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuth(req, 'api/tasks');
    if (!auth.ok) return auth.response;

    const ownerErr = await assertOwnerMatch(
      req,
      auth.actor,
      req.nextUrl.searchParams.get('userId') ?? req.nextUrl.searchParams.get('user_id'),
      'api/tasks'
    );
    if (ownerErr) return ownerErr;

    const rate = checkRateLimit(`tasks:get:${auth.actor.uid}`, 120, 60_000);
    if (!rate.allowed) {
      return NextResponse.json({ error: 'Rate limit exceeded.' }, { status: 429 });
    }

    const supabase = createUserScopedSupabaseClient(auth.actor.token);
    if (!supabase) {
      return NextResponse.json({ tasks: [], lists: [] });
    }

    const [tasksRes, listsRes] = await Promise.all([
      supabase
        .from('tasks')
        .select('*')
        .eq('user_id', auth.actor.uid)
        .order('created_at', { ascending: false }),
      supabase
        .from('task_lists')
        .select('*')
        .eq('user_id', auth.actor.uid)
        .order('created_at', { ascending: true }),
    ]);

    return NextResponse.json({
      tasks: tasksRes.data || [],
      lists: listsRes.data || [],
    });
  } catch {
    return NextResponse.json({ tasks: [], lists: [], error: 'Failed to load tasks.' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuth(req, 'api/tasks');
    if (!auth.ok) return auth.response;

    const rate = checkRateLimit(`tasks:post:${auth.actor.uid}`, 100, 60_000);
    if (!rate.allowed) {
      return NextResponse.json({ error: 'Rate limit exceeded.' }, { status: 429 });
    }

    const rawBody = await req.json().catch(() => null);
    if (rawBody && typeof rawBody === 'object') {
      const ownerErr = await assertOwnerMatch(
        req,
        auth.actor,
        (rawBody as Record<string, unknown>).userId ?? (rawBody as Record<string, unknown>).user_id,
        'api/tasks'
      );
      if (ownerErr) return ownerErr;
    }

    const validated = validateTaskOrListPayload(rawBody);
    if (!validated.valid) {
      return NextResponse.json({ error: validated.error }, { status: 400 });
    }

    const supabase = createUserScopedSupabaseClient(auth.actor.token);
    if (!supabase) {
      return NextResponse.json({ error: 'Database service unavailable.' }, { status: 503 });
    }

    if (validated.kind === 'list') {
      const list = validated.data;
      const listOwnership = await verifyRowOwnership(supabase, 'task_lists', list.id, auth.actor.uid);
      if (listOwnership.exists && !listOwnership.owned) {
        await logSecurityEvent({
          userUid: auth.actor.uid,
          actorRole: auth.actor.role,
          action: 'ownership_violation_blocked',
          resource: 'api/tasks',
          status: 'denied',
          ipAddress: getClientIp(req),
          details: `Attempted to modify task list owned by another user (${list.id})`,
        });
        return NextResponse.json(
          { error: 'Forbidden: You do not own this task list.' },
          { status: 403 }
        );
      }

      const listRow = {
        id: list.id,
        user_id: auth.actor.uid,
        name: list.name,
        color: list.color,
        is_default: list.isDefault,
        updated_at: new Date().toISOString(),
      };

      const incomingBytes = new TextEncoder().encode(JSON.stringify(listRow)).length;
      const quota = await checkServerStorageQuotaForInsert(
        supabase,
        auth.actor.uid,
        incomingBytes,
        'task_lists',
        list.id
      );
      if (!quota.allowed) {
        return NextResponse.json(
          {
            success: false,
            storageFull: true,
            usedBytes: quota.usedBytes,
            limitBytes: quota.limitBytes,
            error: 'Cloud storage quota exceeded. Free up storage or upgrade your plan.',
          },
          { status: 413 }
        );
      }

      const { data, error } = listOwnership.exists
        ? await supabase
            .from('task_lists')
            .update({
              name: listRow.name,
              color: listRow.color,
              is_default: listRow.is_default,
              updated_at: listRow.updated_at,
            })
            .eq('id', list.id)
            .eq('user_id', auth.actor.uid)
            .select()
            .single()
        : await supabase.from('task_lists').insert(listRow).select().single();

      if (error) {
        const isQuotaErr = /quota exceeded/i.test(error.message || '');
        return NextResponse.json(
          { error: error.message, storageFull: isQuotaErr },
          { status: isQuotaErr ? 413 : 400 }
        );
      }
      return NextResponse.json({ success: true, list: data });
    }

    const task = validated.data;

    // Verify ownership of the target task, plus any referenced parent task or custom list
    const [taskOwnership, parentOwnership, refListOwnership] = await Promise.all([
      verifyRowOwnership(supabase, 'tasks', task.id, auth.actor.uid),
      task.parentId
        ? verifyRowOwnership(supabase, 'tasks', task.parentId, auth.actor.uid)
        : Promise.resolve({ exists: false, owned: true }),
      task.listId
        ? verifyRowOwnership(supabase, 'task_lists', task.listId, auth.actor.uid)
        : Promise.resolve({ exists: false, owned: true }),
    ]);

    if (
      (taskOwnership.exists && !taskOwnership.owned) ||
      (parentOwnership.exists && !parentOwnership.owned) ||
      (refListOwnership.exists && !refListOwnership.owned)
    ) {
      await logSecurityEvent({
        userUid: auth.actor.uid,
        actorRole: auth.actor.role,
        action: 'ownership_violation_blocked',
        resource: 'api/tasks',
        status: 'denied',
        ipAddress: getClientIp(req),
        details: `Attempted cross-user task mutation (${task.id})`,
      });
      return NextResponse.json(
        { error: 'Forbidden: You can only modify your own tasks and lists.' },
        { status: 403 }
      );
    }

    const taskRow = {
      id: task.id,
      user_id: auth.actor.uid,
      list_id: task.listId,
      parent_id: task.parentId,
      title: task.title,
      description: task.description,
      completed: task.completed,
      is_starred: task.isStarred,
      source_history: task.sourceHistory,
      due_date: task.dueDate,
      reminder_at: task.reminderAt,
      updated_at: new Date().toISOString(),
    };

    const incomingBytes = new TextEncoder().encode(JSON.stringify(taskRow)).length;
    const quota = await checkServerStorageQuotaForInsert(
      supabase,
      auth.actor.uid,
      incomingBytes,
      'tasks',
      task.id
    );
    if (!quota.allowed) {
      return NextResponse.json(
        {
          success: false,
          storageFull: true,
          usedBytes: quota.usedBytes,
          limitBytes: quota.limitBytes,
          error: 'Cloud storage quota exceeded. Free up storage or upgrade your plan.',
        },
        { status: 413 }
      );
    }

    const persistTask = async (payload: Record<string, unknown>) => {
      if (taskOwnership.exists) {
        const { id: _id, user_id: _uid, ...updateFields } = payload;
        void _id;
        void _uid;
        return supabase
          .from('tasks')
          .update(updateFields)
          .eq('id', task.id)
          .eq('user_id', auth.actor.uid)
          .select()
          .single();
      }
      return supabase.from('tasks').insert(payload).select().single();
    };

    let { data, error } = await persistTask(taskRow);

    if (
      error &&
      (error.code === 'PGRST204' ||
        error.code === '42703' ||
        String(error.message || '').toLowerCase().includes('source_history'))
    ) {
      const { source_history: _omittedSource, ...legacyRow } = taskRow;
      void _omittedSource;
      const retry = await persistTask(legacyRow);
      data = retry.data;
      error = retry.error;
    }

    if (error) {
      const isQuotaErr = /quota exceeded/i.test(error.message || '');
      return NextResponse.json(
        { error: error.message, storageFull: isQuotaErr },
        { status: isQuotaErr ? 413 : 400 }
      );
    }
    return NextResponse.json({ success: true, task: data });
  } catch {
    return NextResponse.json({ error: 'Failed to save task.' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const auth = await requireAuth(req, 'api/tasks');
    if (!auth.ok) return auth.response;

    const ownerErr = await assertOwnerMatch(
      req,
      auth.actor,
      req.nextUrl.searchParams.get('userId') ?? req.nextUrl.searchParams.get('user_id'),
      'api/tasks'
    );
    if (ownerErr) return ownerErr;

    const rate = checkRateLimit(`tasks:del:${auth.actor.uid}`, 80, 60_000);
    if (!rate.allowed) {
      return NextResponse.json({ error: 'Rate limit exceeded.' }, { status: 429 });
    }

    const url = new URL(req.url);
    const id = validateResourceId(url.searchParams.get('id'), 100);
    const isList = url.searchParams.get('isList') === 'true';

    if (!id) {
      return NextResponse.json({ error: 'Invalid or missing id parameter' }, { status: 400 });
    }

    const supabase = createUserScopedSupabaseClient(auth.actor.token);
    if (!supabase) {
      return NextResponse.json({ error: 'Database service unavailable.' }, { status: 503 });
    }

    const { error } = isList
      ? await supabase.from('task_lists').delete().eq('id', id).eq('user_id', auth.actor.uid)
      : await supabase.from('tasks').delete().eq('id', id).eq('user_id', auth.actor.uid);

    if (error) {
      return NextResponse.json({ success: false, error: error.message }, { status: 400 });
    }

    return NextResponse.json({ success: true, message: 'Deleted successfully' });
  } catch {
    return NextResponse.json({ error: 'Failed to delete task.' }, { status: 500 });
  }
}
