'use client';

export type SocialPlatformId =
  | 'youtube'
  | 'youtube_music'
  | 'instagram'
  | 'facebook'
  | 'tiktok'
  | 'x'
  | 'linkedin'
  | 'reddit'
  | 'threads'
  | 'telegram'
  | 'whatsapp';

export interface SocialDeepLinkTarget {
  platform: SocialPlatformId;
  platformLabel: string;
  webUrl: string;
  androidIntentUrl: string;
  iosSchemeUrl: string | null;
}

const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'youtu.be',
  'music.youtube.com',
]);

const INSTAGRAM_HOSTS = new Set([
  'instagram.com',
  'instagr.am',
]);

const FACEBOOK_HOSTS = new Set([
  'facebook.com',
  'fb.watch',
  'fb.com',
]);

const TIKTOK_HOSTS = new Set([
  'tiktok.com',
  'vm.tiktok.com',
  'vt.tiktok.com',
]);

const X_HOSTS = new Set([
  'x.com',
  'twitter.com',
]);

const LINKEDIN_HOSTS = new Set([
  'linkedin.com',
  'lnkd.in',
]);

const REDDIT_HOSTS = new Set([
  'reddit.com',
  'redd.it',
]);

const THREADS_HOSTS = new Set([
  'threads.net',
  'threads.com',
]);

const TELEGRAM_HOSTS = new Set([
  't.me',
  'telegram.me',
  'telegram.dog',
]);

const WHATSAPP_HOSTS = new Set([
  'wa.me',
  'api.whatsapp.com',
  'chat.whatsapp.com',
]);

function normalizeHost(hostname: string): string {
  return hostname
    .toLowerCase()
    .replace(/^(?:www|m|mobile|l|lm)\./, '');
}

function buildAndroidIntentUrl(
  host: string,
  pathAndQuery: string,
  packageName: string,
  fallbackWebUrl: string
): string {
  const cleanHost = host.replace(/^https?:\/\//i, '');
  const cleanPath = pathAndQuery.startsWith('/') ? pathAndQuery : `/${pathAndQuery}`;
  const encodedFallback = encodeURIComponent(fallbackWebUrl);
  return `intent://${cleanHost}${cleanPath}#Intent;scheme=https;package=${packageName};S.browser_fallback_url=${encodedFallback};end`;
}

function buildYouTubeIosScheme(parsed: URL, normalizedHost: string): string | null {
  if (normalizedHost === 'music.youtube.com') {
    const pathAndQuery = `${parsed.pathname}${parsed.search}`;
    return `youtubemusic://music.youtube.com${pathAndQuery}`;
  }

  if (normalizedHost === 'youtu.be') {
    const videoId = parsed.pathname.replace(/^\/+/, '').split('/')[0];
    if (!videoId) return null;
    const params = new URLSearchParams(parsed.search);
    params.set('v', videoId);
    return `youtube://www.youtube.com/watch?${params.toString()}`;
  }

  // Standard youtube.com paths: /watch?v=..., /shorts/<id>, /live/<id>, /@handle, /channel/..., /playlist?list=...
  const pathAndQuery = `${parsed.pathname}${parsed.search}`;
  return `youtube://www.youtube.com${pathAndQuery === '/' ? '' : pathAndQuery}`;
}

function buildInstagramIosScheme(parsed: URL): string | null {
  const segments = parsed.pathname.split('/').filter(Boolean);
  if (segments.length === 0) return null;

  const first = segments[0].toLowerCase();
  const nonProfileRoots = new Set([
    'p',
    'reel',
    'reels',
    'tv',
    'stories',
    'explore',
    'accounts',
    'direct',
    'share',
    's',
  ]);

  if (!nonProfileRoots.has(first)) {
    // Direct profile link -> opens exact user profile in Instagram app on iOS
    return `instagram://user?username=${encodeURIComponent(segments[0])}`;
  }

  // For /p/<code>, /reel/<code>, /stories/... Instagram iOS relies on Universal Links
  // (using https:// directly triggers the native app to the exact post/reel when installed).
  return null;
}

function buildXIosScheme(parsed: URL): string | null {
  const segments = parsed.pathname.split('/').filter(Boolean);
  if (segments.length === 0) return null;

  // /<user>/status/<id>
  if (segments.length >= 3 && segments[1].toLowerCase() === 'status' && /^\d+$/.test(segments[2])) {
    return `twitter://status?id=${encodeURIComponent(segments[2])}`;
  }

  // /i/web/status/<id>
  if (
    segments.length >= 4 &&
    segments[0].toLowerCase() === 'i' &&
    segments[1].toLowerCase() === 'web' &&
    segments[2].toLowerCase() === 'status' &&
    /^\d+$/.test(segments[3])
  ) {
    return `twitter://status?id=${encodeURIComponent(segments[3])}`;
  }

  const nonUserRoots = new Set(['i', 'home', 'explore', 'search', 'notifications', 'messages', 'compose', 'hashtag']);
  if (!nonUserRoots.has(segments[0].toLowerCase())) {
    return `twitter://user?screen_name=${encodeURIComponent(segments[0].replace(/^@/, ''))}`;
  }

  return null;
}

function buildLinkedInIosScheme(parsed: URL): string | null {
  const segments = parsed.pathname.split('/').filter(Boolean);
  if (segments.length >= 2 && segments[0].toLowerCase() === 'in') {
    return `linkedin://in/${encodeURIComponent(segments[1])}`;
  }
  if (segments.length >= 2 && segments[0].toLowerCase() === 'company') {
    return `linkedin://company/${encodeURIComponent(segments[1])}`;
  }
  return null;
}

function buildTelegramIosScheme(parsed: URL): string | null {
  const segments = parsed.pathname.split('/').filter(Boolean);
  if (segments.length === 0) return null;

  if (segments[0] === 'joinchat' && segments[1]) {
    return `tg://join?invite=${encodeURIComponent(segments[1])}`;
  }
  if (segments[0].startsWith('+')) {
    return `tg://join?invite=${encodeURIComponent(segments[0].slice(1))}`;
  }
  if (segments[0].toLowerCase() === 's' && segments[1]) {
    const postPart = segments[2] && /^\d+$/.test(segments[2]) ? `&post=${encodeURIComponent(segments[2])}` : '';
    return `tg://resolve?domain=${encodeURIComponent(segments[1])}${postPart}`;
  }
  if (segments[0].toLowerCase() === 'c' && segments[1]) {
    const postPart = segments[2] && /^\d+$/.test(segments[2]) ? `&post=${encodeURIComponent(segments[2])}` : '';
    return `tg://privatepost?channel=${encodeURIComponent(segments[1])}${postPart}`;
  }
  const postPart = segments[1] && /^\d+$/.test(segments[1]) ? `&post=${encodeURIComponent(segments[1])}` : '';
  return `tg://resolve?domain=${encodeURIComponent(segments[0])}${postPart}`;
}

function buildWhatsAppIosScheme(parsed: URL, normalizedHost: string): string | null {
  if (normalizedHost === 'wa.me') {
    const phone = parsed.pathname.replace(/^\/+/, '').split('/')[0].replace(/[^\d]/g, '');
    const text = parsed.searchParams.get('text');
    if (phone) {
      const textQuery = text ? `&text=${encodeURIComponent(text)}` : '';
      return `whatsapp://send?phone=${encodeURIComponent(phone)}${textQuery}`;
    }
    if (text) {
      return `whatsapp://send?text=${encodeURIComponent(text)}`;
    }
    return null;
  }

  if (normalizedHost === 'api.whatsapp.com' && parsed.pathname.startsWith('/send')) {
    const phone = (parsed.searchParams.get('phone') || '').replace(/[^\d]/g, '');
    const text = parsed.searchParams.get('text');
    const parts: string[] = [];
    if (phone) parts.push(`phone=${encodeURIComponent(phone)}`);
    if (text) parts.push(`text=${encodeURIComponent(text)}`);
    return parts.length > 0 ? `whatsapp://send?${parts.join('&')}` : null;
  }

  return null;
}

/**
 * Resolves a validated http/https URL into native deep-link metadata when it targets
 * a supported social media platform (YouTube, Instagram, Facebook, TikTok, X, LinkedIn,
 * Reddit, Threads, Telegram, WhatsApp). Returns null for general non-social web URLs.
 */
export function resolveSocialDeepLink(safeHttpUrl: string): SocialDeepLinkTarget | null {
  let parsed: URL;
  try {
    parsed = new URL(safeHttpUrl);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null;
  }

  const normalizedHost = normalizeHost(parsed.hostname);
  const pathAndQuery = `${parsed.pathname}${parsed.search}${parsed.hash}`;

  // 1. YouTube & YouTube Music
  if (YOUTUBE_HOSTS.has(normalizedHost)) {
    const isMusic = normalizedHost === 'music.youtube.com';
    const intentHost =
      normalizedHost === 'youtu.be' ? 'youtu.be' : parsed.hostname;
    return {
      platform: isMusic ? 'youtube_music' : 'youtube',
      platformLabel: isMusic ? 'YouTube Music' : 'YouTube',
      webUrl: parsed.href,
      androidIntentUrl: buildAndroidIntentUrl(
        intentHost,
        pathAndQuery,
        isMusic ? 'com.google.android.apps.youtube.music' : 'com.google.android.youtube',
        parsed.href
      ),
      iosSchemeUrl: buildYouTubeIosScheme(parsed, normalizedHost),
    };
  }

  // 2. Instagram
  if (INSTAGRAM_HOSTS.has(normalizedHost)) {
    return {
      platform: 'instagram',
      platformLabel: 'Instagram',
      webUrl: parsed.href,
      androidIntentUrl: buildAndroidIntentUrl(
        parsed.hostname,
        pathAndQuery,
        'com.instagram.android',
        parsed.href
      ),
      iosSchemeUrl: buildInstagramIosScheme(parsed),
    };
  }

  // 3. Facebook
  if (FACEBOOK_HOSTS.has(normalizedHost)) {
    return {
      platform: 'facebook',
      platformLabel: 'Facebook',
      webUrl: parsed.href,
      androidIntentUrl: buildAndroidIntentUrl(
        parsed.hostname,
        pathAndQuery,
        'com.facebook.katana',
        parsed.href
      ),
      iosSchemeUrl: `fb://facewebmodal/f?href=${encodeURIComponent(parsed.href)}`,
    };
  }

  // 4. TikTok
  if (TIKTOK_HOSTS.has(normalizedHost)) {
    const videoMatch = parsed.pathname.match(/\/video\/(\d+)/i);
    return {
      platform: 'tiktok',
      platformLabel: 'TikTok',
      webUrl: parsed.href,
      androidIntentUrl: buildAndroidIntentUrl(
        parsed.hostname,
        pathAndQuery,
        'com.zhiliaoapp.musically',
        parsed.href
      ),
      iosSchemeUrl: videoMatch ? `snssdk1233://aweme/detail/${videoMatch[1]}` : null,
    };
  }

  // 5. X / Twitter
  if (X_HOSTS.has(normalizedHost)) {
    return {
      platform: 'x',
      platformLabel: 'X',
      webUrl: parsed.href,
      androidIntentUrl: buildAndroidIntentUrl(
        parsed.hostname,
        pathAndQuery,
        'com.twitter.android',
        parsed.href
      ),
      iosSchemeUrl: buildXIosScheme(parsed),
    };
  }

  // 6. LinkedIn
  if (LINKEDIN_HOSTS.has(normalizedHost)) {
    return {
      platform: 'linkedin',
      platformLabel: 'LinkedIn',
      webUrl: parsed.href,
      androidIntentUrl: buildAndroidIntentUrl(
        parsed.hostname,
        pathAndQuery,
        'com.linkedin.android',
        parsed.href
      ),
      iosSchemeUrl: buildLinkedInIosScheme(parsed),
    };
  }

  // 7. Reddit
  if (REDDIT_HOSTS.has(normalizedHost)) {
    return {
      platform: 'reddit',
      platformLabel: 'Reddit',
      webUrl: parsed.href,
      androidIntentUrl: buildAndroidIntentUrl(
        parsed.hostname,
        pathAndQuery,
        'com.reddit.frontpage',
        parsed.href
      ),
      iosSchemeUrl:
        normalizedHost === 'reddit.com'
          ? `reddit://www.reddit.com${pathAndQuery}`
          : null,
    };
  }

  // 8. Threads
  if (THREADS_HOSTS.has(normalizedHost)) {
    return {
      platform: 'threads',
      platformLabel: 'Threads',
      webUrl: parsed.href,
      androidIntentUrl: buildAndroidIntentUrl(
        parsed.hostname,
        pathAndQuery,
        'com.instagram.barcelona',
        parsed.href
      ),
      iosSchemeUrl: null,
    };
  }

  // 9. Telegram
  if (TELEGRAM_HOSTS.has(normalizedHost)) {
    return {
      platform: 'telegram',
      platformLabel: 'Telegram',
      webUrl: parsed.href,
      androidIntentUrl: buildAndroidIntentUrl(
        parsed.hostname,
        pathAndQuery,
        'org.telegram.messenger',
        parsed.href
      ),
      iosSchemeUrl: buildTelegramIosScheme(parsed),
    };
  }

  // 10. WhatsApp
  if (WHATSAPP_HOSTS.has(normalizedHost)) {
    return {
      platform: 'whatsapp',
      platformLabel: 'WhatsApp',
      webUrl: parsed.href,
      androidIntentUrl: buildAndroidIntentUrl(
        parsed.hostname,
        pathAndQuery,
        'com.whatsapp',
        parsed.href
      ),
      iosSchemeUrl: buildWhatsAppIosScheme(parsed, normalizedHost),
    };
  }

  return null;
}

function triggerWebFallbackAnchor(webUrl: string): void {
  if (typeof document === 'undefined') return;
  const anchor = document.createElement('a');
  anchor.href = webUrl;
  anchor.target = '_blank';
  anchor.rel = 'noopener noreferrer';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
}

function detectMobilePlatform(): { isAndroid: boolean; isIOS: boolean; isInIframe: boolean } {
  if (typeof navigator === 'undefined' || typeof window === 'undefined') {
    return { isAndroid: false, isIOS: false, isInIframe: false };
  }
  const ua = navigator.userAgent || '';
  const isAndroid = /Android/i.test(ua);
  const isIOS =
    /iPhone|iPad|iPod/i.test(ua) ||
    (/Macintosh/i.test(ua) && typeof navigator.maxTouchPoints === 'number' && navigator.maxTouchPoints > 1);
  let isInIframe = false;
  try {
    isInIframe = window.self !== window.top;
  } catch {
    isInIframe = true;
  }
  return { isAndroid, isIOS, isInIframe };
}

/**
 * Attempts native social app deep linking on mobile devices while falling back cleanly
 * to the validated web URL. Returns `true` if navigation was handled programmatically
 * (caller should call `e.preventDefault()`), or `false` to let the anchor's default
 * `<a href={webUrl} target="_blank">` behavior handle Universal Links / desktop navigation.
 */
export function handleSocialDeepLinkClick(safeHttpUrl: string): boolean {
  const target = resolveSocialDeepLink(safeHttpUrl);
  if (!target) return false;

  const { isAndroid, isIOS, isInIframe } = detectMobilePlatform();

  // Android Chrome / WebView supports `intent://...;S.browser_fallback_url=...;end`
  // which opens the exact post/video in the native app and falls back automatically.
  // When embedded inside an iframe, allow `<a target="_blank">` to open the HTTPS URL
  // so Android App Links can intercept cleanly in a top-level tab.
  if (isAndroid && !isInIframe) {
    window.location.href = target.androidIntentUrl;
    return true;
  }

  // iOS: if we have an exact-target custom scheme (YouTube, Facebook, X, Reddit, Telegram, WhatsApp, etc.),
  // try launching the native app first, and fall back to opening the web URL if the app did not foreground.
  // If `iosSchemeUrl` is null (e.g. Instagram reel/post Universal Link), return false so the anchor's
  // native HTTPS link triggers iOS Universal Linking directly into the app.
  if (isIOS && !isInIframe && target.iosSchemeUrl) {
    let appOpened = false;
    let fallbackTimer: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      if (fallbackTimer !== null) {
        clearTimeout(fallbackTimer);
        fallbackTimer = null;
      }
      document.removeEventListener('visibilitychange', handleVisibilityOrLeave);
      window.removeEventListener('pagehide', handlePageLeave);
      window.removeEventListener('blur', handlePageLeave);
    };

    const handlePageLeave = () => {
      appOpened = true;
      cleanup();
    };

    const handleVisibilityOrLeave = () => {
      if (document.visibilityState === 'hidden') {
        appOpened = true;
        cleanup();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityOrLeave);
    window.addEventListener('pagehide', handlePageLeave);
    window.addEventListener('blur', handlePageLeave);

    fallbackTimer = setTimeout(() => {
      cleanup();
      if (!appOpened && document.visibilityState === 'visible') {
        triggerWebFallbackAnchor(target.webUrl);
      }
    }, 950);

    window.location.href = target.iosSchemeUrl;
    return true;
  }

  return false;
}
