import { NextRequest, NextResponse } from 'next/server';
import { createClient as createSsrClient } from '@/utils/supabase/server';
import { assertOwnerMatch, checkRateLimit, requireAuth } from '@/lib/security';
import { createUserScopedSupabaseClient } from '@/lib/supabaseServer';

export const dynamic = 'force-dynamic';

function isValidHttpsPushEndpoint(raw: string): boolean {
  if (!raw || raw.length > 2000) return false;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuth(req, 'api/push/subscribe');
    if (!auth.ok) return auth.response;

    const rate = checkRateLimit(`push:sub:${auth.actor.uid}`, 30, 60_000);
    if (!rate.allowed) {
      return NextResponse.json({ error: 'Rate limit exceeded.' }, { status: 429 });
    }

    const body = await req.json().catch(() => null);
    if (body && typeof body === 'object') {
      const ownerErr = await assertOwnerMatch(
        req,
        auth.actor,
        (body as Record<string, unknown>).userId ?? (body as Record<string, unknown>).user_id,
        'api/push/subscribe'
      );
      if (ownerErr) return ownerErr;
    }

    const endpoint = typeof body?.endpoint === 'string' ? body.endpoint.trim() : '';
    const p256dh = typeof body?.keys?.p256dh === 'string' ? body.keys.p256dh.trim() : '';
    const authSecret = typeof body?.keys?.auth === 'string' ? body.keys.auth.trim() : '';

    if (!isValidHttpsPushEndpoint(endpoint) || !p256dh || !authSecret || p256dh.length > 512 || authSecret.length > 512) {
      return NextResponse.json({ error: 'Invalid push subscription payload.' }, { status: 400 });
    }

    const supabase = auth.actor.token
      ? createUserScopedSupabaseClient(auth.actor.token)
      : await createSsrClient();
    if (!supabase) {
      return NextResponse.json({ stored: false, reason: 'unavailable' }, { status: 200 });
    }

    const { error } = await supabase.from('push_subscriptions').upsert(
      {
        user_id: auth.actor.uid,
        endpoint,
        p256dh,
        auth: authSecret,
        user_agent: (req.headers.get('user-agent') || '').slice(0, 255),
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id,endpoint' }
    );

    if (error) {
      return NextResponse.json(
        {
          stored: false,
          reason: error.code === '42P01' || error.code === 'PGRST205' ? 'table_pending_migration' : error.message,
        },
        { status: 200 }
      );
    }

    return NextResponse.json({ stored: true });
  } catch {
    return NextResponse.json(
      { error: 'Failed to save push subscription.' },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const auth = await requireAuth(req, 'api/push/subscribe');
    if (!auth.ok) return auth.response;

    const rate = checkRateLimit(`push:del:${auth.actor.uid}`, 30, 60_000);
    if (!rate.allowed) {
      return NextResponse.json({ error: 'Rate limit exceeded.' }, { status: 429 });
    }

    const body = await req.json().catch(() => null);
    if (body && typeof body === 'object') {
      const ownerErr = await assertOwnerMatch(
        req,
        auth.actor,
        (body as Record<string, unknown>).userId ?? (body as Record<string, unknown>).user_id,
        'api/push/subscribe'
      );
      if (ownerErr) return ownerErr;
    }

    const endpoint = typeof body?.endpoint === 'string' ? body.endpoint.trim() : '';
    if (!endpoint) {
      return NextResponse.json({ error: 'Missing subscription endpoint.' }, { status: 400 });
    }

    const supabase = auth.actor.token
      ? createUserScopedSupabaseClient(auth.actor.token)
      : await createSsrClient();
    if (supabase) {
      await supabase
        .from('push_subscriptions')
        .delete()
        .eq('user_id', auth.actor.uid)
        .eq('endpoint', endpoint);
    }

    return NextResponse.json({ removed: true });
  } catch {
    return NextResponse.json(
      { error: 'Failed to remove push subscription.' },
      { status: 500 }
    );
  }
}
