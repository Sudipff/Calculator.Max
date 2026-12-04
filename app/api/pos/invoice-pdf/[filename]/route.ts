import { NextRequest, NextResponse } from 'next/server';
import {
  buildPosInvoicePdfDoc,
  decodePosInvoicePdfPayload,
} from '@/lib/posStorage';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ filename: string }> }
) {
  const { filename } = await context.params;
  const safeFilename = (filename || 'Invoice.pdf').replace(/[^a-zA-Z0-9._-]/g, '_');
  const finalFilename = safeFilename.toLowerCase().endsWith('.pdf')
    ? safeFilename
    : `${safeFilename}.pdf`;

  const token = req.nextUrl.searchParams.get('d') || '';
  const decoded = token ? decodePosInvoicePdfPayload(token) : null;

  if (!decoded) {
    return NextResponse.json(
      { error: 'Invalid or missing invoice PDF payload' },
      { status: 400 }
    );
  }

  const doc = buildPosInvoicePdfDoc(
    decoded.invoice,
    decoded.profile,
    decoded.paperWidth
  );
  const pdfArrayBuffer = doc.output('arraybuffer');

  return new NextResponse(pdfArrayBuffer, {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${finalFilename}"`,
      'Cache-Control': 'public, max-age=31536000, immutable',
    },
  });
}
