import { NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';

const PREVIOUS_RELEASE_VERSION = 'v2.4.0';
const LATEST_RELEASE_VERSION = 'v2.5.0';
const LATEST_RELEASE_TITLE = 'Calculator Max';
const LATEST_RELEASE_NOTES = [
  'Enhanced frosted liquid-glass bottom navigation capsule with locked 5-column stability.',
  'Streamlined logout flow that returns smoothly to Profile Settings after the falling animation.',
  'Accelerated parallel update detection and instant cache refresh on app update.',
  'Three-dot selection menu integration for Select All, Share, and Delete across History, Notes, and Tasks.',
];

const TRACKED_VERSION_FILES = [
  'public/sw.js',
  'app/layout.tsx',
  'app/page.tsx',
  'app/globals.css',
  'components/FloatingBottomNav.tsx',
  'components/ProfileSettingsView.tsx',
];

function getDeploymentVersion(): string {
  const envVersion =
    process.env.VERCEL_GIT_COMMIT_SHA ||
    process.env.VERCEL_DEPLOYMENT_ID ||
    process.env.NEXT_DEPLOYMENT_ID ||
    process.env.BUILD_ID;

  let buildIdToken = envVersion && envVersion.trim() ? envVersion.trim().slice(0, 16) : '';

  for (const dir of ['.next', 'build']) {
    try {
      const buildIdPath = path.join(process.cwd(), dir, 'BUILD_ID');
      if (fs.existsSync(buildIdPath)) {
        const id = fs.readFileSync(buildIdPath, 'utf8').trim();
        if (id) {
          buildIdToken = id.slice(0, 16);
          break;
        }
      }
    } catch {
      // Ignore filesystem read errors in edge/restricted runtimes
    }
  }

  let latestMtimeSec = 0;
  for (const relPath of TRACKED_VERSION_FILES) {
    try {
      const fullPath = path.join(process.cwd(), relPath);
      if (fs.existsSync(fullPath)) {
        const stat = fs.statSync(fullPath);
        const sec = Math.floor(stat.mtimeMs / 1000);
        if (sec > latestMtimeSec) {
          latestMtimeSec = sec;
        }
      }
    } catch {
      // Ignore stat errors
    }
  }

  const baseId = buildIdToken || (process.env.NODE_ENV || 'prod');
  const mtimeTag = latestMtimeSec > 0 ? `-${latestMtimeSec.toString(36)}` : '';
  return `v12-${baseId}${mtimeTag}`;
}

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET() {
  const version = getDeploymentVersion();
  return NextResponse.json(
    {
      cachePrefix: 'calculator-max-pwa-v12',
      version,
      currentVersion: PREVIOUS_RELEASE_VERSION,
      releaseVersion: LATEST_RELEASE_VERSION,
      releaseTitle: LATEST_RELEASE_TITLE,
      releaseNotes: LATEST_RELEASE_NOTES,
      timestamp: Date.now(),
    },
    {
      headers: {
        'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
        Pragma: 'no-cache',
        Expires: '0',
      },
    }
  );
}
