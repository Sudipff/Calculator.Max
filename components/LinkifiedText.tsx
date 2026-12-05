'use client';

import React, { useMemo } from 'react';
import { Phone } from 'lucide-react';
import { handleSocialDeepLinkClick, resolveSocialDeepLink } from '@/lib/deepLinking';

export interface LinkSegment {
  type: 'text' | 'url' | 'phone';
  text: string;
  href?: string;
}

const TRAILING_PUNCTUATION_RE = /[.,;:!?'"}\]>]+$/;

/**
 * Validates and normalizes an http/https URL. Strictly rejects non-web schemes
 * (e.g., javascript:, data:, vbscript:) so rendered hrefs are always safe.
 */
export function sanitizeHttpUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith('javascript:') ||
    lower.startsWith('data:') ||
    lower.startsWith('vbscript:') ||
    lower.startsWith('file:')
  ) {
    return null;
  }

  const normalized = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : /^www\./i.test(trimmed)
      ? `https://${trimmed}`
      : null;

  if (!normalized) return null;

  try {
    const parsed = new URL(normalized);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    if (!parsed.hostname || !parsed.hostname.includes('.')) {
      return null;
    }
    return parsed.href;
  } catch {
    return null;
  }
}

/**
 * Validates and normalizes a phone string into a safe `tel:` href containing
 * only an optional leading `+` and ASCII digits.
 */
export function sanitizeTelHref(rawPhone: string): string | null {
  const trimmed = rawPhone.trim();
  if (!trimmed) return null;

  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) return null;

  return `tel:${hasPlus ? '+' : ''}${digits}`;
}

/**
 * Strips unbalanced trailing punctuation / closing brackets from a matched URL.
 */
function trimUrlTrailingPunctuation(raw: string): { url: string; trailing: string } {
  let url = raw;
  let trailing = '';

  while (url.length > 0) {
    const punctMatch = url.match(TRAILING_PUNCTUATION_RE);
    if (punctMatch) {
      trailing = punctMatch[0] + trailing;
      url = url.slice(0, url.length - punctMatch[0].length);
      continue;
    }
    if (url.endsWith(')')) {
      const openCount = (url.match(/\(/g) || []).length;
      const closeCount = (url.match(/\)/g) || []).length;
      if (closeCount > openCount) {
        trailing = ')' + trailing;
        url = url.slice(0, -1);
        continue;
      }
    }
    break;
  }

  return { url, trailing };
}

/**
 * Checks whether a regex phone candidate is a genuine phone number rather than
 * a currency value, decimal calculation, ISO date, or invoice/SKU identifier.
 */
function isPlausiblePhoneMatch(fullText: string, start: number, rawMatch: string): boolean {
  const trimmed = rawMatch.trim();
  if (!trimmed) return false;

  // Reject ISO dates like 2026-12-05 or 05-12-2026
  if (/^\d{4}[-/]\d{2}[-/]\d{2}$/.test(trimmed) || /^\d{2}[-/]\d{2}[-/]\d{4}$/.test(trimmed)) {
    return false;
  }

  // Reject decimals like 1234.567890
  if (/\d+\.\d+/.test(trimmed)) {
    return false;
  }

  const prevChar = start > 0 ? fullText[start - 1] : '';
  const nextChar = fullText[start + rawMatch.length] ?? '';

  // Reject if directly attached to a currency sign, decimal point, word char, or invoice hyphen
  if (prevChar && /[₹$€£৳¥.,a-zA-Z0-9_/#-]/.test(prevChar)) {
    return false;
  }
  if (nextChar && /[a-zA-Z0-9_.%]/.test(nextChar)) {
    return false;
  }

  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) {
    return false;
  }

  // Standalone unformatted numbers without leading `+` or separators must be 10–15 digits
  // (prevents short counts/IDs like 1234567 from falsely turning into phone links)
  const hasPlus = trimmed.startsWith('+');
  const hasPhoneSeparators = /[\s().-]/.test(trimmed);
  if (!hasPlus && !hasPhoneSeparators && digits.length < 10) {
    return false;
  }

  // Avoid matching comma-formatted numbers (handled by regex, double-checked here)
  if (trimmed.includes(',')) {
    return false;
  }

  return true;
}

// Combined matcher: URLs (http/https/www) first, then international/formatted/10+ digit phone numbers
const LINK_OR_PHONE_REGEX =
  /(https?:\/\/[^\s<>"'`]+|\bwww\.[^\s<>"'`]+|\+\d{1,3}[\s.-]?(?:\(?\d{2,5}\)?[\s.-]?){1,4}\d{2,5}|\(\d{2,5}\)[\s.-]?\d{3,4}[\s.-]?\d{3,5}|\b\d{3,5}[\s-]\d{3,5}(?:[\s-]\d{2,5})?\b|\b\d{10,15}\b)/gi;

/**
 * Splits plain text into safe, renderable segments of plain text, validated web URLs,
 * and validated phone numbers.
 */
export function parseLinkSegments(text: string): LinkSegment[] {
  if (!text) return [];

  const segments: LinkSegment[] = [];
  let lastIndex = 0;
  LINK_OR_PHONE_REGEX.lastIndex = 0;

  let match: RegExpExecArray | null;
  while ((match = LINK_OR_PHONE_REGEX.exec(text)) !== null) {
    const raw = match[0];
    const start = match.index;

    if (start > lastIndex) {
      segments.push({ type: 'text', text: text.slice(lastIndex, start) });
    }

    if (/^(?:https?:\/\/|www\.)/i.test(raw)) {
      const { url, trailing } = trimUrlTrailingPunctuation(raw);
      const safeHref = sanitizeHttpUrl(url);
      if (safeHref) {
        segments.push({ type: 'url', text: url, href: safeHref });
        if (trailing) {
          segments.push({ type: 'text', text: trailing });
        }
      } else {
        segments.push({ type: 'text', text: raw });
      }
    } else if (isPlausiblePhoneMatch(text, start, raw)) {
      const safeTel = sanitizeTelHref(raw);
      if (safeTel) {
        segments.push({ type: 'phone', text: raw, href: safeTel });
      } else {
        segments.push({ type: 'text', text: raw });
      }
    } else {
      segments.push({ type: 'text', text: raw });
    }

    lastIndex = start + raw.length;
  }

  if (lastIndex < text.length) {
    segments.push({ type: 'text', text: text.slice(lastIndex) });
  }

  return segments;
}

interface LinkifiedTextProps {
  text: string | null | undefined;
  stopPropagation?: boolean;
  className?: string;
  linkClassName?: string;
  phoneClassName?: string;
}

/**
 * Renders text with clickable, validated URLs (`https://`) and phone numbers (`tel:`)
 * using pure React elements (no raw HTML injection).
 */
export function LinkifiedText({
  text,
  stopPropagation = false,
  className,
  linkClassName,
  phoneClassName,
}: LinkifiedTextProps) {
  const segments = useMemo(() => parseLinkSegments(text || ''), [text]);

  if (!text) return null;

  const handleInteractiveStop = (
    e: React.MouseEvent<HTMLAnchorElement> | React.TouchEvent<HTMLAnchorElement> | React.PointerEvent<HTMLAnchorElement>
  ) => {
    if (stopPropagation) {
      e.stopPropagation();
    }
  };

  const defaultUrlClass =
    'underline decoration-[1.5px] decoration-blue-600/75 dark:decoration-sky-400/80 underline-offset-[3px] text-blue-600 dark:text-sky-400 hover:text-blue-700 dark:hover:text-sky-300 font-semibold break-all cursor-pointer';
  const defaultPhoneClass =
    'underline decoration-[1.5px] decoration-emerald-600/75 dark:decoration-emerald-400/80 underline-offset-[3px] text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300 font-semibold whitespace-nowrap cursor-pointer';

  const content = segments.map((seg, idx) => {
    if (seg.type === 'url' && seg.href) {
      const href = seg.href;
      const deepLinkTarget = resolveSocialDeepLink(href);
      return (
        <a
          key={`url-${idx}-${href}`}
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          title={deepLinkTarget ? `Open in ${deepLinkTarget.platformLabel}` : href}
          onClick={(e) => {
            if (stopPropagation) {
              e.stopPropagation();
            }
            if (handleSocialDeepLinkClick(href)) {
              e.preventDefault();
            }
          }}
          onMouseDown={handleInteractiveStop}
          onTouchStart={handleInteractiveStop}
          onPointerDown={handleInteractiveStop}
          className={linkClassName || defaultUrlClass}
        >
          {seg.text}
        </a>
      );
    }

    if (seg.type === 'phone' && seg.href) {
      return (
        <a
          key={`tel-${idx}-${seg.href}`}
          href={seg.href}
          onClick={handleInteractiveStop}
          onMouseDown={handleInteractiveStop}
          onTouchStart={handleInteractiveStop}
          onPointerDown={handleInteractiveStop}
          className={phoneClassName || defaultPhoneClass}
        >
          {seg.text}
        </a>
      );
    }

    return <React.Fragment key={`txt-${idx}`}>{seg.text}</React.Fragment>;
  });

  if (className) {
    return <span className={className}>{content}</span>;
  }

  return <>{content}</>;
}

interface ClickablePhoneLinkProps {
  phone: string | null | undefined;
  stopPropagation?: boolean;
  className?: string;
  showIcon?: boolean;
}

/**
 * Renders a structured phone number field as a direct `tel:` link.
 */
export function ClickablePhoneLink({
  phone,
  stopPropagation = false,
  className,
  showIcon = false,
}: ClickablePhoneLinkProps) {
  const trimmed = (phone || '').trim();
  const href = sanitizeTelHref(trimmed);

  if (!trimmed) return null;
  if (!href) return <span className={className}>{trimmed}</span>;

  const handleStop = (
    e: React.MouseEvent<HTMLAnchorElement> | React.TouchEvent<HTMLAnchorElement> | React.PointerEvent<HTMLAnchorElement>
  ) => {
    if (stopPropagation) {
      e.stopPropagation();
    }
  };

  return (
    <a
      href={href}
      onClick={handleStop}
      onMouseDown={handleStop}
      onTouchStart={handleStop}
      onPointerDown={handleStop}
      aria-label={`Call ${trimmed}`}
      title={`Call ${trimmed}`}
      className={
        className ||
        'inline-flex items-center gap-1 underline decoration-[1.5px] decoration-emerald-600/75 dark:decoration-emerald-400/80 underline-offset-[3px] text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300 font-semibold cursor-pointer'
      }
    >
      {showIcon && <Phone className="w-3.5 h-3.5 shrink-0" />}
      <span>{trimmed}</span>
    </a>
  );
}
