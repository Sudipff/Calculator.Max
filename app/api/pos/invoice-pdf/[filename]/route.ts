import { NextRequest, NextResponse } from 'next/server';
import {
  buildPosInvoicePdfDoc,
  decodePosInvoicePdfPayload,
} from '@/lib/posStorage';
import { buildRateLimitHeaders, checkRateLimit, getClientIp } from '@/lib/security';

function resolveSafePdfFilename(filename: string): string {
  const safeFilename = (filename || 'Invoice.pdf').replace(/[^a-zA-Z0-9._-]/g, '_');
  return safeFilename.toLowerCase().endsWith('.pdf')
    ? safeFilename
    : `${safeFilename}.pdf`;
}

export async function HEAD(
  req: NextRequest,
  context: { params: Promise<{ filename: string }> }
) {
  const ip = getClientIp(req);
  const rate = checkRateLimit(`pos:pdf:${ip}`, 60, 60_000);
  if (!rate.allowed) {
    return new NextResponse(null, {
      status: 429,
      headers: buildRateLimitHeaders(rate.limit, 0, rate.resetAt),
    });
  }

  const { filename } = await context.params;
  const finalFilename = resolveSafePdfFilename(filename);
  const token = req.nextUrl.searchParams.get('d') || '';
  const decoded = token ? decodePosInvoicePdfPayload(token) : null;

  if (!decoded) {
    return new NextResponse(null, { status: 400 });
  }

  return new NextResponse(null, {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${finalFilename}"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ filename: string }> }
) {
  const ip = getClientIp(req);
  const rate = checkRateLimit(`pos:pdf:${ip}`, 60, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: 'Too many PDF requests. Please slow down.' },
      { status: 429, headers: buildRateLimitHeaders(rate.limit, 0, rate.resetAt) }
    );
  }

  const { filename } = await context.params;
  const finalFilename = resolveSafePdfFilename(filename);

  const token = req.nextUrl.searchParams.get('d') || '';
  const decoded = token ? decodePosInvoicePdfPayload(token) : null;

  if (!decoded) {
    return NextResponse.json(
      { error: 'Invalid or missing invoice PDF payload' },
      { status: 400 }
    );
  }

  const doc = await buildPosInvoicePdfDoc(
    decoded.invoice,
    decoded.profile,
    decoded.paperWidth
  );
  const pdfArrayBuffer = doc.output('arraybuffer');

  return new NextResponse(pdfArrayBuffer, {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Length': String(pdfArrayBuffer.byteLength),
      'Content-Disposition': `inline; filename="${finalFilename}"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
