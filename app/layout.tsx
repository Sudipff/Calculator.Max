import './globals.css';
import type { Metadata, Viewport } from 'next';
import PwaRuntime from '../components/PwaRuntime';
import ScrollGlassController from '../components/ScrollGlassController';
import NotificationBanner from '../components/NotificationBanner';
import { ThemeProvider } from '../components/ThemeProvider';
import MotionProvider from '../components/MotionProvider';

export const metadata: Metadata = {
  title: 'Calculator Max • All Calculators, Notes & Tasks',
  description: 'Calculator Max with Scientific Calculator, EMI, Wishlist Savings Goal Planner, Notes, Tasks Manager, and Offline Cloud Sync',
  manifest: '/manifest.webmanifest?v=12',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'Calculator Max',
  },
  icons: {
    icon: [
      { url: '/icon.svg', type: 'image/svg+xml' },
      { url: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' },
      { url: '/pwa-512x512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: [{ url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
  other: {
    'mobile-web-app-capable': 'yes',
    'msapplication-navbutton-color': '#eaf0f8',
    'window-layout-in-display-cutout-mode': 'ShortEdges',
  },
  formatDetection: {
    telephone: false,
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  minimumScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: 'cover',
  interactiveWidget: 'overlays-content',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#eaf0f8' },
    { media: '(prefers-color-scheme: dark)', color: '#080d1a' },
  ],
};

const themeInitScript = `
(function() {
  try {
    var userSet = localStorage.getItem('calculator-max-user-theme-set') === 'true';
    var saved = localStorage.getItem('calculator-max-theme');
    var theme = (userSet && (saved === 'light' || saved === 'dark')) ? saved : 'light';
    var tc = theme === 'dark' ? '#080d1a' : '#eaf0f8';
    document.documentElement.dataset.theme = theme;
    document.documentElement.dataset.edgeToEdge = 'true';
    document.documentElement.dataset.displayCutoutMode = 'ShortEdges';
    document.documentElement.classList.toggle('dark', theme === 'dark');
    document.documentElement.style.colorScheme = theme;
    document.documentElement.style.backgroundColor = tc;
    localStorage.setItem('calculator-max-theme', theme);
    var metas = document.querySelectorAll('meta[name="theme-color"], meta[name="msapplication-navbutton-color"]');
    if (metas.length > 0) {
      metas.forEach(function(m) {
        m.removeAttribute('media');
        m.setAttribute('content', tc);
      });
    } else {
      var meta = document.createElement('meta');
      meta.name = 'theme-color';
      meta.content = tc;
      document.head.appendChild(meta);
    }
  } catch (e) {
    document.documentElement.dataset.theme = 'light';
    document.documentElement.dataset.edgeToEdge = 'true';
    document.documentElement.dataset.displayCutoutMode = 'ShortEdges';
    document.documentElement.classList.remove('dark');
    document.documentElement.style.backgroundColor = '#eaf0f8';
  }
  /* TEMPORARY: Glassmorphism Lab pre-paint hydration — safe to remove with GlassmorphismLabSection */
  try {
    var savedGlassRaw = localStorage.getItem('calcmax-glass-tuning-v2');
    if (savedGlassRaw) {
      var savedGlass = JSON.parse(savedGlassRaw);
      if (savedGlass && typeof savedGlass.opacity === 'number' && isFinite(savedGlass.opacity)) {
        var clampedOpacity = Math.min(1, Math.max(0, Math.round(savedGlass.opacity * 100) / 100));
        document.documentElement.style.setProperty('--glass-chrome-opacity', String(clampedOpacity));
      }
      if (savedGlass && typeof savedGlass.blur === 'number' && isFinite(savedGlass.blur)) {
        var clampedBlur = Math.min(32, Math.max(0, Math.round(savedGlass.blur)));
        document.documentElement.style.setProperty('--glass-chrome-blur', clampedBlur + 'px');
      }
    }
  } catch (e) {}
  try {
    if (sessionStorage.getItem('calcmax_app_update_applied')) {
      document.documentElement.dataset.skipStartupSplash = 'true';
    }
  } catch (e) {}
  try {
    var hostname = (window.location && window.location.hostname ? window.location.hostname : '').toLowerCase();
    var isDevPreviewHost =
      hostname === 'localhost' ||
      hostname === '127.0.0.1' ||
      hostname === '::1' ||
      hostname === '0.0.0.0' ||
      hostname.indexOf('ais-dev-') === 0 ||
      hostname.indexOf('ais-pre-') === 0 ||
      hostname.slice(-6) === '.local';

    var RECOVERY_KEY = 'calcmax_chunk_recovery_ts';
    var RECOVERY_COOLDOWN_MS = 15000;
    var recoveryInFlight = false;

    var purgeCachesAndDevWorkers = function(unregisterAll) {
      var tasks = [];
      try {
        if ('caches' in window) {
          tasks.push(
            caches.keys().then(function(keys) {
              return Promise.all(keys.map(function(k) { return caches.delete(k); }));
            }).catch(function() {})
          );
        }
      } catch (e) {}
      try {
        if (unregisterAll && 'serviceWorker' in navigator) {
          tasks.push(
            navigator.serviceWorker.getRegistrations().then(function(regs) {
              return Promise.all(regs.map(function(r) { return r.unregister().catch(function() {}); }));
            }).catch(function() {})
          );
        }
      } catch (e) {}
      return Promise.all(tasks);
    };

    var isStaleChunkErrorText = function(text) {
      if (!text) return false;
      var s = String(text).toLowerCase();
      return (
        s.indexOf("unexpected token '<'") !== -1 ||
        s.indexOf('unexpected token <') !== -1 ||
        s.indexOf('chunkloaderror') !== -1 ||
        s.indexOf('loading chunk') !== -1 ||
        s.indexOf('loading css chunk') !== -1 ||
        s.indexOf('failed to fetch dynamically imported module') !== -1 ||
        s.indexOf('importing a module script failed') !== -1 ||
        s.indexOf('error loading dynamically imported module') !== -1
      );
    };

    var triggerSilentRecovery = function() {
      if (recoveryInFlight) return;
      try {
        var now = Date.now();
        var prev = Number(sessionStorage.getItem(RECOVERY_KEY) || '0');
        if (prev && (now - prev) < RECOVERY_COOLDOWN_MS) {
          return;
        }
        sessionStorage.setItem(RECOVERY_KEY, String(now));
      } catch (e) {
        return;
      }
      recoveryInFlight = true;
      purgeCachesAndDevWorkers(isDevPreviewHost).finally(function() {
        window.location.reload();
      });
    };

    window.addEventListener('error', function(event) {
      try {
        var msg = event && (event.message || (event.error && event.error.message) || '');
        if (isStaleChunkErrorText(msg)) {
          triggerSilentRecovery();
          return;
        }
        var target = event && event.target;
        if (target && target !== window) {
          var tag = (target.tagName || '').toUpperCase();
          var src = target.src || target.href || '';
          if ((tag === 'SCRIPT' || tag === 'LINK') && src.indexOf('/_next/static/') !== -1) {
            triggerSilentRecovery();
          }
        }
      } catch (e) {}
    }, true);

    window.addEventListener('unhandledrejection', function(event) {
      try {
        var reason = event && event.reason;
        var text = typeof reason === 'string'
          ? reason
          : (reason && ((reason.name || '') + ' ' + (reason.message || ''))) || '';
        if (isStaleChunkErrorText(text)) {
          triggerSilentRecovery();
        }
      } catch (e) {}
    });

    if (isDevPreviewHost) {
      purgeCachesAndDevWorkers(true);
    } else if ('caches' in window) {
      caches.keys().then(function(keys) {
        var deletedStale = false;
        var promises = [];
        keys.forEach(function(key) {
          if (key.indexOf('calculator-max-pwa-v12') !== 0) {
            deletedStale = true;
            promises.push(caches.delete(key));
          } else {
            promises.push(
              caches.open(key).then(function(cache) {
                return Promise.all([
                  cache.delete('/manifest.webmanifest', { ignoreSearch: true }),
                  cache.delete('/manifest.json', { ignoreSearch: true })
                ]);
              })
            );
          }
        });
        Promise.all(promises).then(function() {
          var alreadyReset = localStorage.getItem('calcmax_sw_hard_reset_v12') === '1';
          if (!alreadyReset) {
            localStorage.setItem('calcmax_sw_hard_reset_v12', '1');
            if ('serviceWorker' in navigator) {
              navigator.serviceWorker.getRegistrations().then(function(regs) {
                regs.forEach(function(r) {
                  if (r.waiting) r.waiting.postMessage({ type: 'SKIP_WAITING' });
                  r.update().catch(function() {});
                });
              });
            }
            if (deletedStale) {
              window.location.reload();
            }
          }
        });
      });
    }
  } catch (e) {}
  try {
    window.__deferredPWAInstallPrompt = window.__deferredPWAInstallPrompt || null;
    window.addEventListener('beforeinstallprompt', function(e) {
      e.preventDefault();
      window.__deferredPWAInstallPrompt = e;
      window.dispatchEvent(new CustomEvent('calcmax:pwa-prompt-ready'));
    });
    window.addEventListener('appinstalled', function() {
      window.__deferredPWAInstallPrompt = null;
      window.dispatchEvent(new CustomEvent('calcmax:pwa-installed'));
    });
  } catch (e) {}
})();
`;

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      data-theme="light"
      data-edge-to-edge="true"
      data-display-cutout-mode="ShortEdges"
      suppressHydrationWarning
      className="h-full w-full max-w-full m-0 p-0 overflow-x-clip overflow-y-visible bg-[#eaf0f8]"
    >
      <head>
        <meta name="google-site-verification" content="sBlRqa8QMWy3a5OWfUJ5TIzNLT2KncwoxVcztjcKKEM" />
        <link rel="icon" type="image/svg+xml" href="/icon.svg" />
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body className="min-h-full w-full max-w-full m-0 p-0 overflow-x-clip overflow-y-visible bg-transparent antialiased transition-colors duration-200">
        <ThemeProvider>
          <MotionProvider>
            {children}
            <ScrollGlassController />
            <PwaRuntime />
            <NotificationBanner />
          </MotionProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}

