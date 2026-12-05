import { NextRequest, NextResponse } from 'next/server';
import {
  buildRateLimitHeaders,
  checkRateLimit,
  clearSessionCookie,
  getClientIp,
  requireAuth,
} from '@/lib/security';
import { logSecurityEvent } from '@/lib/auditLog';
import { sanitizeDeviceId } from '@/lib/deviceSession';
import {
  listActiveDeviceSessions,
  registerOrHeartbeatDeviceSession,
  revokeOtherDeviceSessions,
  revokeSingleDeviceSession,
} from '@/lib/sessionStore';

export const dynamic = 'force-dynamic';

/**
 * GET /api/auth/sessions
 * Lists all active (non-revoked) device sessions belonging strictly to the authenticated user.
 */
export async function GET(req: NextRequest) {
  const auth = await requireAuth(req, 'api/auth/sessions');
  if (!auth.ok) return auth.response;

  const ip = getClientIp(req);
  const rate = checkRateLimit(`auth:sessions:get:${auth.actor.uid}:${ip}`, 60, 60_000);
  const rateHeaders = buildRateLimitHeaders(rate.limit, rate.remaining, rate.resetAt);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: 'Too many requests. Please wait a moment and try again.' },
      { status: 429, headers: rateHeaders }
    );
  }

  const currentDeviceId = sanitizeDeviceId(
    req.headers.get('x-device-id') || req.nextUrl.searchParams.get('deviceId') || auth.actor.deviceId
  );

  // Ensure the current device is reflected if it hasn't been registered yet (without reviving a revoked session)
  if (currentDeviceId) {
    const heartbeat = await registerOrHeartbeatDeviceSession({
      uid: auth.actor.uid,
      deviceId: currentDeviceId,
      mode: 'heartbeat',
      userAgent: req.headers.get('user-agent'),
      ipAddress: ip,
      accessToken: auth.actor.token,
    });
    if (heartbeat.revoked) {
      const res = NextResponse.json(
        {
          sessions: [],
          revoked: true,
          error: 'This device session has been terminated remotely.',
        },
        { status: 401, headers: rateHeaders }
      );
      clearSessionCookie(res, req);
      return res;
    }
  }

  const { sessions, storageMode, tableMissing } = await listActiveDeviceSessions({
    uid: auth.actor.uid,
    currentDeviceId,
    accessToken: auth.actor.token,
  });

  return NextResponse.json(
    {
      sessions,
      currentDeviceId,
      storageMode,
      ...(tableMissing ? { tableMissing: true } : {}),
    },
    { headers: rateHeaders }
  );
}

/**
 * POST /api/auth/sessions
 * Registers a device session on login (`mode: "login"`) or performs a lightweight heartbeat
 * (`mode: "heartbeat"`) to update last_active_at and check for remote revocation.
 */
export async function POST(req: NextRequest) {
  const auth = await requireAuth(req, 'api/auth/sessions');
  if (!auth.ok) return auth.response;

  const ip = getClientIp(req);
  const rate = checkRateLimit(`auth:sessions:post:${auth.actor.uid}:${ip}`, 60, 60_000);
  const rateHeaders = buildRateLimitHeaders(rate.limit, rate.remaining, rate.resetAt);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: 'Too many session updates. Please wait a moment.' },
      { status: 429, headers: rateHeaders }
    );
  }

  const body = await req.json().catch(() => ({}));
  const payload = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  const deviceId = sanitizeDeviceId(
    payload.deviceId || req.headers.get('x-device-id') || auth.actor.deviceId
  );

  if (!deviceId) {
    return NextResponse.json(
      { error: 'A valid device identifier is required.' },
      { status: 400, headers: rateHeaders }
    );
  }

  const mode: 'login' | 'heartbeat' = payload.mode === 'login' ? 'login' : 'heartbeat';
  const result = await registerOrHeartbeatDeviceSession({
    uid: auth.actor.uid,
    deviceId,
    mode,
    userAgent: req.headers.get('user-agent'),
    ipAddress: ip,
    accessToken: auth.actor.token,
  });

  if (result.revoked) {
    const res = NextResponse.json(
      {
        revoked: true,
        session: null,
        storageMode: result.storageMode,
      },
      { status: 200, headers: rateHeaders }
    );
    clearSessionCookie(res, req);
    return res;
  }

  return NextResponse.json(
    {
      revoked: false,
      session: result.session,
      storageMode: result.storageMode,
    },
    { headers: rateHeaders }
  );
}

/**
 * DELETE /api/auth/sessions
 * Remotely terminates a specific device session (`sessionId` or `deviceId`)
 * or all other device sessions (`scope: "others"`) for the authenticated user.
 */
export async function DELETE(req: NextRequest) {
  const auth = await requireAuth(req, 'api/auth/sessions');
  if (!auth.ok) return auth.response;

  const ip = getClientIp(req);
  const rate = checkRateLimit(`auth:sessions:delete:${auth.actor.uid}:${ip}`, 30, 5 * 60_000);
  const rateHeaders = buildRateLimitHeaders(rate.limit, rate.remaining, rate.resetAt);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: 'Too many session termination requests. Please try again shortly.' },
      { status: 429, headers: rateHeaders }
    );
  }

  const body = await req.json().catch(() => ({}));
  const payload = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};

  const scope = String(payload.scope || req.nextUrl.searchParams.get('scope') || '').trim();
  const currentDeviceId = sanitizeDeviceId(
    payload.currentDeviceId || req.headers.get('x-device-id') || auth.actor.deviceId
  );

  if (scope === 'others') {
    if (!currentDeviceId) {
      return NextResponse.json(
        { error: 'Current device identifier is required to sign out other devices.' },
        { status: 400, headers: rateHeaders }
      );
    }

    const { revokedCount, storageMode } = await revokeOtherDeviceSessions({
      uid: auth.actor.uid,
      currentDeviceId,
      accessToken: auth.actor.token,
    });

    await logSecurityEvent({
      userUid: auth.actor.uid,
      actorRole: auth.actor.role,
      action: 'auth_revoke_other_sessions',
      resource: 'api/auth/sessions',
      status: 'success',
      ipAddress: ip,
      details: `Remotely terminated ${revokedCount} other device session(s)`,
    });

    return NextResponse.json(
      {
        success: true,
        revokedCount,
        storageMode,
      },
      { headers: rateHeaders }
    );
  }

  const targetSessionId =
    typeof payload.sessionId === 'string'
      ? payload.sessionId.trim()
      : req.nextUrl.searchParams.get('sessionId')?.trim() || null;
  const targetDeviceId = sanitizeDeviceId(
    payload.deviceId || req.nextUrl.searchParams.get('deviceId')
  );

  if (!targetSessionId && !targetDeviceId) {
    return NextResponse.json(
      { error: 'Missing sessionId or deviceId to terminate.' },
      { status: 400, headers: rateHeaders }
    );
  }

  const outcome = await revokeSingleDeviceSession({
    uid: auth.actor.uid,
    sessionId: targetSessionId,
    deviceId: targetDeviceId,
    accessToken: auth.actor.token,
  });

  if (!outcome.revoked) {
    return NextResponse.json(
      { error: 'Active session not found for your account.' },
      { status: 404, headers: rateHeaders }
    );
  }

  await logSecurityEvent({
    userUid: auth.actor.uid,
    actorRole: auth.actor.role,
    action: 'auth_revoke_device_session',
    resource: 'api/auth/sessions',
    status: 'success',
    ipAddress: ip,
    details: 'Remotely terminated a specific device session',
  });

  const res = NextResponse.json(
    {
      success: true,
      revokedSessionId: targetSessionId,
      revokedDeviceId: outcome.targetDeviceId,
      revokedCurrentDevice: Boolean(currentDeviceId && outcome.targetDeviceId === currentDeviceId),
      storageMode: outcome.storageMode,
    },
    { headers: rateHeaders }
  );

  if (currentDeviceId && outcome.targetDeviceId === currentDeviceId) {
    clearSessionCookie(res, req);
  }

  return res;
}
