import { NextRequest, NextResponse } from 'next/server';
import { assertOwnerMatch, checkRateLimit, getClientIp, requireAuth } from '@/lib/security';
import { validateNotePayload, validateResourceId } from '@/lib/validation';
import { checkServerStorageQuotaForInsert } from '@/lib/serverStorageQuota';
import { createUserScopedSupabaseClient, verifyRowOwnership } from '@/lib/supabaseServer';
import { logSecurityEvent } from '@/lib/auditLog';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuth(req, 'api/notes');
    if (!auth.ok) return auth.response;

    const ownerErr = await assertOwnerMatch(
      req,
      auth.actor,
      req.nextUrl.searchParams.get('userId') ?? req.nextUrl.searchParams.get('user_id'),
      'api/notes'
    );
    if (ownerErr) return ownerErr;

    const rate = checkRateLimit(`notes:get:${auth.actor.uid}`, 120, 60_000);
    if (!rate.allowed) {
      return NextResponse.json({ error: 'Rate limit exceeded.' }, { status: 429 });
    }

    const supabase = createUserScopedSupabaseClient(auth.actor.token);
    if (!supabase) {
      return NextResponse.json({ notes: [] });
    }

    const { data, error } = await supabase
      .from('notes')
      .select('*')
      .eq('user_id', auth.actor.uid)
      .order('updated_at', { ascending: false });

    if (error) {
      return NextResponse.json({ notes: [], warning: error.message });
    }

    return NextResponse.json({ notes: data || [] });
  } catch {
    return NextResponse.json({ notes: [], error: 'Failed to load notes.' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuth(req, 'api/notes');
    if (!auth.ok) return auth.response;

    const rate = checkRateLimit(`notes:post:${auth.actor.uid}`, 100, 60_000);
    if (!rate.allowed) {
      return NextResponse.json({ error: 'Rate limit exceeded.' }, { status: 429 });
    }

    const body = await req.json().catch(() => null);
    if (body && typeof body === 'object') {
      const ownerErr = await assertOwnerMatch(
        req,
        auth.actor,
        (body as Record<string, unknown>).userId ?? (body as Record<string, unknown>).user_id,
        'api/notes'
      );
      if (ownerErr) return ownerErr;
    }

    const validated = validateNotePayload(body);
    if (!validated.valid) {
      return NextResponse.json({ error: validated.error }, { status: 400 });
    }

    const note = validated.data;
    const supabase = createUserScopedSupabaseClient(auth.actor.token);
    if (!supabase) {
      return NextResponse.json({ error: 'Database service unavailable.' }, { status: 503 });
    }

    // Strict ownership verification before modifying or creating a note by ID
    const ownership = await verifyRowOwnership(supabase, 'notes', note.id, auth.actor.uid);
    if (ownership.exists && !ownership.owned) {
      await logSecurityEvent({
        userUid: auth.actor.uid,
        actorRole: auth.actor.role,
        action: 'ownership_violation_blocked',
        resource: 'api/notes',
        status: 'denied',
        ipAddress: getClientIp(req),
        details: `Attempted to modify note owned by another user (${note.id})`,
      });
      return NextResponse.json(
        { error: 'Forbidden: You do not own this note.' },
        { status: 403 }
      );
    }

    const noteRow = {
      id: note.id,
      user_id: auth.actor.uid,
      title: note.title,
      content: note.content,
      color: note.color,
      is_pinned: note.isPinned,
      is_checklist: note.isChecklist,
      checklist_items: note.checklistItems,
      labels: note.labels,
      reminder_at: note.reminderAt,
      is_emergency: note.isEmergency,
      source_history: note.sourceHistory,
      updated_at: new Date().toISOString(),
    };

    const incomingBytes = new TextEncoder().encode(JSON.stringify(noteRow)).length;
    const quota = await checkServerStorageQuotaForInsert(
      supabase,
      auth.actor.uid,
      incomingBytes,
      'notes',
      note.id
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

    const persistNote = async (payload: Record<string, unknown>) => {
      if (ownership.exists) {
        const { id: _id, user_id: _uid, ...updateFields } = payload;
        void _id;
        void _uid;
        return supabase
          .from('notes')
          .update(updateFields)
          .eq('id', note.id)
          .eq('user_id', auth.actor.uid)
          .select()
          .single();
      }
      return supabase.from('notes').insert(payload).select().single();
    };

    let { data, error } = await persistNote(noteRow);

    if (
      error &&
      (error.code === 'PGRST204' ||
        error.code === '42703' ||
        String(error.message || '').toLowerCase().includes('source_history'))
    ) {
      const { source_history: _omittedSource, ...legacyRow } = noteRow;
      void _omittedSource;
      const retry = await persistNote(legacyRow);
      data = retry.data;
      error = retry.error;
    }

    if (error) {
      const isQuotaErr = /quota exceeded/i.test(error.message || '');
      return NextResponse.json(
        { success: false, storageFull: isQuotaErr, error: error.message },
        { status: isQuotaErr ? 413 : 400 }
      );
    }

    return NextResponse.json({ success: true, note: data });
  } catch {
    return NextResponse.json({ error: 'Failed to save note.' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const auth = await requireAuth(req, 'api/notes');
    if (!auth.ok) return auth.response;

    const ownerErr = await assertOwnerMatch(
      req,
      auth.actor,
      req.nextUrl.searchParams.get('userId') ?? req.nextUrl.searchParams.get('user_id'),
      'api/notes'
    );
    if (ownerErr) return ownerErr;

    const rate = checkRateLimit(`notes:del:${auth.actor.uid}`, 80, 60_000);
    if (!rate.allowed) {
      return NextResponse.json({ error: 'Rate limit exceeded.' }, { status: 429 });
    }

    const url = new URL(req.url);
    const id = validateResourceId(url.searchParams.get('id'), 100);
    if (!id) {
      return NextResponse.json({ error: 'Invalid or missing note id' }, { status: 400 });
    }

    const supabase = createUserScopedSupabaseClient(auth.actor.token);
    if (!supabase) {
      return NextResponse.json({ error: 'Database service unavailable.' }, { status: 503 });
    }

    const { error } = await supabase
      .from('notes')
      .delete()
      .eq('id', id)
      .eq('user_id', auth.actor.uid);

    if (error) {
      return NextResponse.json({ success: false, error: error.message }, { status: 400 });
    }

    return NextResponse.json({ success: true, message: 'Note deleted permanently' });
  } catch {
    return NextResponse.json({ error: 'Failed to delete note.' }, { status: 500 });
  }
}
