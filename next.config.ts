/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: false,
  compress: true,
  poweredByHeader: false,
  productionBrowserSourceMaps: false,
  distDir: process.env.NODE_ENV === 'production' && !process.env.VERCEL ? 'build' : '.next',
  images: {
    formats: ['image/avif', 'image/webp'],
    minimumCacheTTL: 31536000,
  },
  experimental: {
    webpackMemoryOptimizations: true,
    webpackBuildWorker: false,
    cpus: 1,
    workerThreads: false,
    optimizePackageImports: [
      'lucide-react',
      'recharts',
      'motion',
      '@supabase/supabase-js',
      '@supabase/ssr',
    ],
  },
  allowedDevOrigins: [
    'ais-dev-e6ozjhcsj3jcjn2wushno5-901334434410.asia-southeast1.run.app',
    'ais-pre-e6ozjhcsj3jcjn2wushno5-901334434410.asia-southeast1.run.app',
  ],
  eslint: {
    ignoreDuringBuilds: true,
  },
  typescript: {
    ignoreBuildErrors: true,
  },
  webpack(config: any, { dev }: { dev: boolean }) {
    if (!dev) {
      // Disable persistent webpack pack-file caching & source maps during production builds
      // to prevent large in-memory serialization buffers and OOM crashes.
      config.cache = false;
      config.devtool = false;
      config.parallelism = 1;
    } else if (config.cache) {
      // Bound dev-mode webpack cache to a single generation to curb RSS growth over time
      config.cache = {
        type: 'memory',
        maxGenerations: 1,
      };
    }
    return config;
  },
  async headers() {
    const csp = [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' data: https://fonts.gstatic.com",
      "img-src 'self' data: blob: https:",
      "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://api.frankfurter.app https://open.er-api.com",
      "worker-src 'self'",
      "manifest-src 'self'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'self' https://aistudio.google.com https://*.google.com https://*.googleusercontent.com",
    ].join('; ');

    const isNonProduction = process.env.NODE_ENV !== 'production';

    const baseSecurityHeaders = [
      {
        key: 'Strict-Transport-Security',
        value: 'max-age=63072000; includeSubDomains; preload',
      },
      {
        key: 'X-Content-Type-Options',
        value: 'nosniff',
      },
      {
        key: 'Referrer-Policy',
        value: 'strict-origin-when-cross-origin',
      },
      {
        key: 'Permissions-Policy',
        value: 'camera=(), microphone=(), geolocation=(), interest-cohort=()',
      },
      {
        key: 'Cross-Origin-Opener-Policy',
        value: 'same-origin-allow-popups',
      },
      {
        key: 'Content-Security-Policy',
        value: csp,
      },
      ...(isNonProduction
        ? [
            {
              key: 'Cache-Control',
              value: 'no-store, no-cache, must-revalidate, proxy-revalidate',
            },
          ]
        : []),
    ];

    return [
      {
        source: '/sw.js',
        headers: [
          {
            key: 'Content-Type',
            value: 'application/javascript; charset=utf-8',
          },
          {
            key: 'Cache-Control',
            value: 'no-cache, no-store, must-revalidate',
          },
          {
            key: 'Service-Worker-Allowed',
            value: '/',
          },
        ],
      },
      {
        source: '/manifest.webmanifest',
        headers: [
          {
            key: 'Content-Type',
            value: 'application/manifest+json; charset=utf-8',
          },
          {
            key: 'Cache-Control',
            value: 'no-store, no-cache, must-revalidate, proxy-revalidate',
          },
        ],
      },
      {
        source: '/manifest.json',
        headers: [
          {
            key: 'Content-Type',
            value: 'application/manifest+json; charset=utf-8',
          },
          {
            key: 'Cache-Control',
            value: 'no-store, no-cache, must-revalidate, proxy-revalidate',
          },
        ],
      },
      ...(isNonProduction
        ? [
            {
              source: '/_next/static/:path*',
              headers: [
                {
                  key: 'Cache-Control',
                  value: 'no-store, no-cache, must-revalidate, proxy-revalidate',
                },
              ],
            },
          ]
        : [
            {
              source: '/_next/static/:path*',
              headers: [
                {
                  key: 'Cache-Control',
                  value: 'public, max-age=31536000, immutable',
                },
              ],
            },
            {
              source: '/:asset(icon\\.svg|pwa-192x192\\.png|pwa-512x512\\.png|pwa-maskable-512x512\\.png|apple-touch-icon\\.png|empty_state_calc\\.jpg)',
              headers: [
                {
                  key: 'Cache-Control',
                  value: 'public, max-age=31536000, immutable',
                },
              ],
            },
          ]),
      {
        source: '/(.*)',
        headers: baseSecurityHeaders,
      },
    ];
  },
};

export default nextConfig;
