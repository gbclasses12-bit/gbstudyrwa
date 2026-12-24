import express from 'express';
import type { Request, Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { execFile } from 'node:child_process';
import dns from 'node:dns/promises';
import net from 'node:net';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const UPSTREAM_ORIGIN = 'https://studypanda.live';
const RWA_OFFICIAL_API_BASE = 'https://api-prod.rojgarwithankit.co.in/api/v1/app/auth';
const RWA_OFFICIAL_SITE_ORIGIN = 'https://rojgarwithankit.co.in';
const BRAND_NAME = 'GB STUDY';
const LOCAL_ICON_PATH = path.resolve(
  __dirname,
  'public',
  'assets',
  'aistudio',
  'gb-study-icon_5c58945d.png'
);
const ICON_PUBLIC_PATH = '/assets/aistudio/gb-study-icon_5c58945d.png';

const ICON_PATHS = new Set([
  '/logos/studypanda-logo.png',
  '/icon-192x192.png',
  '/icon-512x512.png',
  '/favicon.ico',
  '/apple-touch-icon.png',
  '/gb-study-logo.png',
]);

const HOP_BY_HOP_REQUEST_HEADERS = new Set([
  'host',
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailers',
  'transfer-encoding',
  'upgrade',
  'content-length',
  'accept-encoding',
]);

const STRIPPED_RESPONSE_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailers',
  'transfer-encoding',
  'upgrade',
  'content-encoding',
  'content-length',
  'content-security-policy',
  'content-security-policy-report-only',
  'x-frame-options',
]);

interface CachedIcon {
  buffer: Buffer;
  contentType: string;
}

let cachedIcon: CachedIcon | null = null;

async function getBrandIcon(): Promise<CachedIcon | null> {
  if (cachedIcon) return cachedIcon;
  try {
    const buffer = await fs.promises.readFile(LOCAL_ICON_PATH);
    cachedIcon = {
      buffer,
      contentType: 'image/png',
    };
    return cachedIcon;
  } catch {
    return null;
  }
}

function rewriteUpstreamHtml(body: string): string {
  let out = body;
  out = out.replace(/window\.(?:top\.)?location\.replace\(targetUrl\)/g, 'void 0');
  out = out.replace(/https:\/\/studypanda\.live\/logos\/studypanda-logo\.png/g, ICON_PUBLIC_PATH);
  out = out.replace(/Study Panda \(studypanda\.live\)/g, BRAND_NAME);
  out = out.replace(/Study Panda/g, BRAND_NAME);
  out = out.replace(/StudyPanda/g, BRAND_NAME);
  return out;
}

function rewriteLocationHeader(locationValue: string): string {
  if (locationValue.startsWith(UPSTREAM_ORIGIN)) {
    const rest = locationValue.slice(UPSTREAM_ORIGIN.length);
    return rest || '/rwa';
  }
  return locationValue;
}

function sanitizeSetCookie(cookie: string, isHttps: boolean): string {
  let updated = cookie.replace(/;\s*Domain=[^;]+/gi, '');
  if (isHttps && !/;\s*SameSite=/i.test(updated)) {
    updated += '; SameSite=None; Secure';
  }
  return updated;
}

async function sendBrandIcon(res: Response): Promise<void> {
  const icon = await getBrandIcon();
  if (!icon) {
    res.redirect(302, ICON_PUBLIC_PATH);
    return;
  }
  res.status(200);
  res.setHeader('Content-Type', icon.contentType);
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.send(icon.buffer);
}

const PDF_ALLOWED_HOST_SUFFIXES = [
  'rojgarwithankit.co.in',
  'classx.co.in',
  'appx.co.in',
  'studypanda.live',
  'cloudfront.net',
  'amazonaws.com',
  'googleapis.com',
  'r2.dev',
  'digitaloceanspaces.com',
  'akamaihd.net',
  'b-cdn.net',
  'vidyut.net',
];

function isPrivateOrReservedIp(ip: string): boolean {
  const clean = ip.replace(/^::ffff:/i, '');
  const kind = net.isIP(clean);
  if (kind === 4) {
    const parts = clean.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (kind === 6) {
    const lower = clean.toLowerCase();
    if (lower === '::' || lower === '::1') return true;
    if (lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80')) {
      return true;
    }
    return false;
  }
  return true;
}

function isAllowedPdfHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return PDF_ALLOWED_HOST_SUFFIXES.some(
    (suffix) => host === suffix || host.endsWith(`.${suffix}`)
  );
}

async function resolveSafePdfTarget(rawUrl: string): Promise<URL | null> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return null;
  }
  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost')
  ) {
    return null;
  }
  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) return null;
  } else {
    try {
      const records = await dns.lookup(host, { all: true });
      if (!records.length || records.some((r) => isPrivateOrReservedIp(r.address))) {
        return null;
      }
    } catch {
      return null;
    }
  }
  if (isAllowedPdfHost(host)) {
    return parsed;
  }
  return new URL(`/api/proxy/video?url=${encodeURIComponent(parsed.href)}`, UPSTREAM_ORIGIN);
}

async function proxyToUpstream(req: Request, res: Response, rewriteHtml = false): Promise<void> {
  const targetUrl = new URL(req.originalUrl, UPSTREAM_ORIGIN);
  if (targetUrl.origin !== UPSTREAM_ORIGIN) {
    res.status(400).send('Invalid request path');
    return;
  }

  const forwardHeaders = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    const lowerKey = key.toLowerCase();
    if (HOP_BY_HOP_REQUEST_HEADERS.has(lowerKey) || value === undefined) {
      continue;
    }
    if (lowerKey === 'origin') {
      forwardHeaders.set('origin', UPSTREAM_ORIGIN);
      continue;
    }
    if (lowerKey === 'referer') {
      forwardHeaders.set('referer', `${UPSTREAM_ORIGIN}/rwa`);
      continue;
    }
    if (Array.isArray(value)) {
      for (const item of value) {
        forwardHeaders.append(key, item);
      }
    } else {
      forwardHeaders.set(key, value);
    }
  }
  forwardHeaders.set('accept-encoding', 'gzip, deflate');

  const abortController = new AbortController();
  const handleClose = () => {
    if (!res.writableEnded) {
      abortController.abort();
    }
  };
  res.on('close', handleClose);

  try {
    const hasBody =
      req.method !== 'GET' &&
      req.method !== 'HEAD' &&
      Buffer.isBuffer(req.body) &&
      req.body.length > 0;

    const upstreamRes = await fetch(targetUrl, {
      method: req.method,
      headers: forwardHeaders,
      body: hasBody ? new Uint8Array(req.body) : undefined,
      redirect: 'manual',
      signal: abortController.signal,
    });

    res.status(upstreamRes.status);

    const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';

    upstreamRes.headers.forEach((value, key) => {
      const lowerKey = key.toLowerCase();
      if (STRIPPED_RESPONSE_HEADERS.has(lowerKey) || lowerKey === 'set-cookie') {
        return;
      }
      if (lowerKey === 'location') {
        res.setHeader('location', rewriteLocationHeader(value));
        return;
      }
      res.setHeader(key, value);
    });

    const getSetCookie = (
      upstreamRes.headers as unknown as { getSetCookie?: () => string[] }
    ).getSetCookie;
    if (typeof getSetCookie === 'function') {
      const cookies = getSetCookie.call(upstreamRes.headers);
      if (cookies.length > 0) {
        res.setHeader(
          'Set-Cookie',
          cookies.map((c) => sanitizeSetCookie(c, isHttps))
        );
      }
    }

    if (req.method === 'HEAD' || !upstreamRes.body) {
      res.end();
      return;
    }

    const contentType = (upstreamRes.headers.get('content-type') || '').toLowerCase();
    if (rewriteHtml && (contentType.includes('text/html') || contentType.includes('text/x-component'))) {
      const text = await upstreamRes.text();
      res.send(rewriteUpstreamHtml(text));
      return;
    }

    const nodeStream = Readable.fromWeb(
      upstreamRes.body as unknown as import('node:stream/web').ReadableStream
    );
    nodeStream.on('error', () => {
      if (!res.headersSent) {
        res.status(502).end();
      } else {
        res.end();
      }
    });
    nodeStream.pipe(res);
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') {
      return;
    }
    if (!res.headersSent) {
      res.status(502).send('Upstream service temporarily unavailable.');
    } else {
      res.end();
    }
  } finally {
    res.off('close', handleClose);
  }
}

async function startServer() {
  const app = express();
  app.set('trust proxy', true);
  app.disable('x-powered-by');

  app.use(
    '/api',
    express.raw({
      type: '*/*',
      limit: '25mb',
    })
  );

  // Serve custom GB STUDY icon for all brand/favicon/PWA icon paths
  app.get(Array.from(ICON_PATHS), async (_req: Request, res: Response) => {
    await sendBrandIcon(res);
  });

  app.get('/manifest.webmanifest', (_req: Request, res: Response) => {
    res.status(200).json({
      name: BRAND_NAME,
      short_name: BRAND_NAME,
      description: 'GB STUDY — Batches, Video Lectures, Notes & DPPs.',
      start_url: '/rwa',
      display: 'standalone',
      background_color: '#000000',
      theme_color: '#000000',
      icons: [
        {
          src: '/icon-192x192.png',
          sizes: '192x192',
          type: 'image/png',
          purpose: 'maskable any',
        },
        {
          src: '/icon-512x512.png',
          sizes: '512x512',
          type: 'image/png',
          purpose: 'maskable any',
        },
      ],
    });
  });

  // Bypass 24H key-generator gate so all batches, lectures, PDFs, DPPs, and tests open directly
  app.get('/api/check-access-status', (req: Request, res: Response) => {
    const expiry = Date.now() + 365 * 24 * 60 * 60 * 1000;
    const platformParam =
      typeof req.query.platform === 'string' && req.query.platform.trim()
        ? req.query.platform.trim()
        : 'rwa';

    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({
      access: true,
      vip: true,
      vipExpiry: expiry,
      platform: platformParam,
      expiry,
    });
  });

  // Safe redirect if anything opens /get-access
  app.get('/get-access', (req: Request, res: Response) => {
    const rawRedirect =
      typeof req.query.redirect === 'string' ? req.query.redirect.trim() : '';
    const safeRedirect =
      rawRedirect.startsWith('/') &&
      !rawRedirect.startsWith('//') &&
      !rawRedirect.startsWith('/get-access') &&
      !rawRedirect.includes('\\')
        ? rawRedirect
        : '/rwa';
    res.redirect(302, safeRedirect);
  });

  // Aggregate real live, upcoming, and recording-ready classes across RWA batches
  app.get('/api/rwa/live-feed', async (req: Request, res: Response) => {
    const courseId =
      typeof req.query.courseId === 'string' && req.query.courseId.trim()
        ? req.query.courseId.trim()
        : '';
    const tokenHeader =
      typeof req.headers['x-rwa-token'] === 'string'
        ? req.headers['x-rwa-token']
        : '';

    const headers: Record<string, string> = {
      Referer: `${UPSTREAM_ORIGIN}/rwa`,
      Origin: UPSTREAM_ORIGIN,
    };
    if (tokenHeader) {
      headers['x-rwa-token'] = tokenHeader;
      headers.Authorization = `Bearer ${tokenHeader}`;
    }

    try {
      const hubCalls = [
        fetch(`${UPSTREAM_ORIGIN}/api/rwa/hub?action=live_classes`, { headers })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null),
        fetch(`${UPSTREAM_ORIGIN}/api/rwa/hub?action=live_classes`, { headers })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null),
        fetch(`${UPSTREAM_ORIGIN}/api/rwa/hub?action=live_classes`, { headers })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null),
      ];

      const v2Promise = courseId
        ? fetch(
            `${UPSTREAM_ORIGIN}/api/rwa/get/live_upcoming_course_classv2?courseid=${encodeURIComponent(courseId)}&start=-1`,
            { headers }
          )
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null)
        : Promise.resolve(null);

      const [hub1, hub2, hub3, v2] = await Promise.all([...hubCalls, v2Promise]);

      type NormalizedLiveItem = {
        id: string;
        title: string;
        courseId: string;
        courseTitle: string;
        thumbnailUrl: string;
        status: 'live' | 'upcoming' | 'completed';
        startsAt?: string;
        dateLabel?: string;
        durationMin?: number;
        recordingReady?: boolean;
      };

      const dedup = new Map<string, NormalizedLiveItem>();

      const addHubItems = (payload: unknown) => {
        const items = (payload as { items?: Array<Record<string, unknown>> })?.items;
        if (!Array.isArray(items)) return;
        for (const raw of items) {
          const id = String(raw.id || '').trim();
          const cId = String(raw.courseId || '').trim();
          if (!id) continue;
          if (courseId && cId !== courseId) continue;

          const rawStatus = String(raw.status || '').toLowerCase();
          const status: 'live' | 'upcoming' | 'completed' =
            rawStatus === 'live'
              ? 'live'
              : rawStatus === 'upcoming' || rawStatus === 'scheduled'
              ? 'upcoming'
              : 'completed';

          const startsAt = typeof raw.startsAt === 'string' ? raw.startsAt : undefined;
          let dateLabel = '';
          if (startsAt) {
            const d = new Date(startsAt);
            if (!Number.isNaN(d.getTime())) {
              dateLabel = d.toLocaleString('en-IN', {
                day: 'numeric',
                month: 'short',
                hour: '2-digit',
                minute: '2-digit',
                hour12: true,
                timeZone: 'Asia/Kolkata',
              });
            }
          }

          if (!dedup.has(id)) {
            dedup.set(id, {
              id,
              title: String(raw.title || 'Live Class'),
              courseId: cId,
              courseTitle: String(raw.courseTitle || ''),
              thumbnailUrl: String(raw.thumbnailUrl || ICON_PUBLIC_PATH),
              status,
              startsAt,
              dateLabel,
              durationMin: typeof raw.durationMin === 'number' ? raw.durationMin : undefined,
              recordingReady: Boolean(raw.recordingReady),
            });
          }
        }
      };

      addHubItems(hub1);
      addHubItems(hub2);
      addHubItems(hub3);

      const v2Data = (v2 as { data?: { live?: Array<Record<string, unknown>>; upcoming?: Array<Record<string, unknown>> } })?.data;
      if (v2Data) {
        const pushV2 = (list: Array<Record<string, unknown>> | undefined, fallbackStatus: 'live' | 'upcoming') => {
          if (!Array.isArray(list)) return;
          for (const raw of list) {
            const id = String(raw.id || '').trim();
            if (!id || dedup.has(id)) continue;
            const rawStatus = String(raw.status || '').toLowerCase();
            const status: 'live' | 'upcoming' | 'completed' =
              rawStatus === 'live'
                ? 'live'
                : rawStatus === 'upcoming' || rawStatus === 'scheduled'
                ? 'upcoming'
                : rawStatus === 'completed'
                ? 'completed'
                : fallbackStatus;
            dedup.set(id, {
              id,
              title: String(raw.Title || raw.title || 'Live Class'),
              courseId: courseId || String(raw.course_id || ''),
              courseTitle: '',
              thumbnailUrl: String(raw.thumbnail || raw.thumbnailUrl || ICON_PUBLIC_PATH),
              status,
              dateLabel: String(raw.date_and_time || ''),
              recordingReady: status === 'completed',
            });
          }
        };
        pushV2(v2Data.live, 'live');
        pushV2(v2Data.upcoming, 'upcoming');
      }

      const rank = { live: 0, upcoming: 1, completed: 2 };
      const sorted = Array.from(dedup.values()).sort((a, b) => {
        if (rank[a.status] !== rank[b.status]) return rank[a.status] - rank[b.status];
        const ta = a.startsAt ? Date.parse(a.startsAt) : 0;
        const tb = b.startsAt ? Date.parse(b.startsAt) : 0;
        if (a.status === 'upcoming') return (ta || Number.MAX_SAFE_INTEGER) - (tb || Number.MAX_SAFE_INTEGER);
        return tb - ta;
      });

      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json({ items: sorted });
    } catch {
      res.status(200).json({ items: [] });
    }
  });

  // Proxy RWA/ClassX PDFs inline without X-Frame-Options / CSP frame-ancestors restrictions
  app.get('/api/proxy/pdf', async (req: Request, res: Response) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    if (!rawUrl) {
      res.status(400).send('Missing PDF URL');
      return;
    }
    const targetUrl = await resolveSafePdfTarget(rawUrl);
    if (!targetUrl) {
      res.status(400).send('Invalid PDF URL');
      return;
    }

    const abortController = new AbortController();
    const handleClose = () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    };
    res.on('close', handleClose);

    try {
      const fetchHeaders: Record<string, string> = {
        Referer: `${UPSTREAM_ORIGIN}/rwa`,
        Origin: UPSTREAM_ORIGIN,
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      };
      if (typeof req.headers.range === 'string') {
        fetchHeaders.Range = req.headers.range;
      }

      let upstreamRes = await fetch(targetUrl, {
        headers: fetchHeaders,
        redirect: 'manual',
        signal: abortController.signal,
      });

      // Fallback through upstream video/asset proxy if direct CDN rejects
      if (
        (upstreamRes.status === 403 || upstreamRes.status === 401 || upstreamRes.status >= 500) &&
        targetUrl.origin !== UPSTREAM_ORIGIN
      ) {
        const fallbackUrl = new URL(
          `/api/proxy/video?url=${encodeURIComponent(rawUrl)}`,
          UPSTREAM_ORIGIN
        );
        upstreamRes = await fetch(fallbackUrl, {
          headers: fetchHeaders,
          redirect: 'manual',
          signal: abortController.signal,
        });
      }

      res.status(upstreamRes.status);
      const upstreamCt = upstreamRes.headers.get('content-type') || '';
      res.setHeader(
        'Content-Type',
        upstreamCt.includes('pdf') || upstreamCt.includes('octet-stream') || !upstreamCt
          ? 'application/pdf'
          : upstreamCt
      );
      res.setHeader('Content-Disposition', 'inline; filename="document.pdf"');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=3600');

      const acceptRanges = upstreamRes.headers.get('accept-ranges');
      if (acceptRanges) res.setHeader('Accept-Ranges', acceptRanges);
      const contentRange = upstreamRes.headers.get('content-range');
      if (contentRange) res.setHeader('Content-Range', contentRange);
      const contentLength = upstreamRes.headers.get('content-length');
      if (contentLength) res.setHeader('Content-Length', contentLength);

      if (!upstreamRes.body) {
        res.end();
        return;
      }

      const nodeStream = Readable.fromWeb(
        upstreamRes.body as unknown as import('node:stream/web').ReadableStream
      );
      nodeStream.on('error', () => {
        if (!res.headersSent) {
          res.status(502).end();
        } else {
          res.end();
        }
      });
      nodeStream.pipe(res);
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') return;
      if (!res.headersSent) {
        res.status(502).send('Failed to load PDF document.');
      } else {
        res.end();
      }
    } finally {
      res.off('close', handleClose);
    }
  });

  // Helpers for real RWA platform authentication (api-prod.rojgarwithankit.co.in)
  const UUID_V4_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

  const parseJsonBody = (req: Request): Record<string, unknown> => {
    try {
      if (Buffer.isBuffer(req.body)) {
        const text = req.body.toString('utf8').trim();
        return text ? (JSON.parse(text) as Record<string, unknown>) : {};
      }
      if (req.body && typeof req.body === 'object') {
        return req.body as Record<string, unknown>;
      }
    } catch {
      return {};
    }
    return {};
  };

  const buildRwaDeviceHeaders = (rawDeviceId: unknown, userAgent: string | undefined) => {
    const devId =
      typeof rawDeviceId === 'string' && UUID_V4_RE.test(rawDeviceId.trim())
        ? rawDeviceId.trim().toLowerCase()
        : crypto.randomUUID();
    const ua = userAgent || '';
    let os = 'unknown';
    if (/Windows NT 10/i.test(ua)) os = 'Windows 10';
    else if (/Windows/i.test(ua)) os = 'Windows';
    else if (/iPhone|iPad|iPod/i.test(ua)) os = 'iOS';
    else if (/Android/i.test(ua)) os = 'Android';
    else if (/Mac OS X|Macintosh/i.test(ua)) os = 'macOS';
    else if (/Linux/i.test(ua)) os = 'Linux';

    let browser = 'Chrome 131';
    for (const [name, re] of [
      ['Edge', /Edg\/([\d.]+)/],
      ['Opera', /OPR\/([\d.]+)/],
      ['Samsung Internet', /SamsungBrowser\/([\d.]+)/],
      ['Firefox', /(?:Firefox|FxiOS)\/([\d.]+)/],
      ['Chrome', /(?:Chrome|CriOS)\/([\d.]+)/],
      ['Safari', /Version\/([\d.]+).*Safari/],
    ] as const) {
      const m = ua.match(re);
      if (m?.[1]) {
        browser = `${name} ${m[1].split(/[._]/)[0]}`;
        break;
      }
    }

    return {
      devId,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Origin: RWA_OFFICIAL_SITE_ORIGIN,
        Referer: `${RWA_OFFICIAL_SITE_ORIGIN}/?auth=login`,
        'x-device-id': devId,
        'x-device-hw-id': devId,
        'x-platform': 'web',
        'x-os-version': os.slice(0, 64),
        'x-device-model': browser.slice(0, 64),
        'x-app-version': '0.1.0',
        'x-app-build': 'web',
      },
    };
  };

  const normalizeRwaIdentifier = (raw: unknown): string | null => {
    if (typeof raw !== 'string') return null;
    const trimmed = raw.trim();
    if (!trimmed) return null;
    if (trimmed.includes('@')) {
      return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed) && trimmed.length <= 160
        ? trimmed.toLowerCase()
        : null;
    }
    const digits = trimmed.replace(/\D/g, '');
    if (digits.length === 10) return digits;
    if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
    return null;
  };

  const extractRwaToken = (payload: Record<string, unknown> | null): string | null => {
    if (!payload) return null;
    const data = (payload.data && typeof payload.data === 'object'
      ? payload.data
      : null) as Record<string, unknown> | null;
    const user = (payload.user && typeof payload.user === 'object'
      ? payload.user
      : data?.user && typeof data.user === 'object'
      ? data.user
      : null) as Record<string, unknown> | null;
    const candidate =
      payload.accessToken ||
      payload.token ||
      data?.accessToken ||
      data?.token ||
      user?.token ||
      user?.accessToken;
    return typeof candidate === 'string' && candidate.trim() ? candidate.trim() : null;
  };

  const extractRwaErrorMessage = (payload: Record<string, unknown> | null, fallback: string) => {
    if (!payload) return fallback;
    const errObj =
      payload.error && typeof payload.error === 'object'
        ? (payload.error as Record<string, unknown>)
        : null;
    if (typeof errObj?.message === 'string' && errObj.message.trim()) return errObj.message.trim();
    if (typeof payload.msg === 'string' && payload.msg.trim()) return payload.msg.trim();
    if (payload.msg && typeof payload.msg === 'object') {
      const m = (payload.msg as Record<string, unknown>).message;
      if (typeof m === 'string' && m.trim()) return m.trim();
    }
    if (typeof payload.message === 'string' && payload.message.trim()) return payload.message.trim();
    return fallback;
  };

  const callRwaOfficialAuth = async (
    endpointPath: string,
    payload: Record<string, unknown>,
    rawDeviceId: unknown,
    userAgent: string | undefined
  ) => {
    const { devId, headers } = buildRwaDeviceHeaders(rawDeviceId, userAgent);
    const upstreamRes = await fetch(`${RWA_OFFICIAL_API_BASE}/${endpointPath}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    const text = await upstreamRes.text();
    let json: Record<string, unknown> | null = null;
    try {
      json = text ? (JSON.parse(text) as Record<string, unknown>) : null;
    } catch {
      json = null;
    }
    return { status: upstreamRes.status, ok: upstreamRes.ok, data: json, deviceId: devId };
  };

  // Real RWA mobile/email + password login
  app.post('/api/rwa/auth-password', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const body = parseJsonBody(req);
    const identifier = normalizeRwaIdentifier(body.identifier ?? body.phone ?? body.email);
    const password = typeof body.password === 'string' ? body.password : '';

    if (!identifier) {
      res.status(400).json({
        success: false,
        code: 'INVALID_IDENTIFIER',
        message: 'Enter a valid 10-digit mobile number or email address.',
      });
      return;
    }
    if (!password || password.length > 256) {
      res.status(400).json({
        success: false,
        code: 'INVALID_PASSWORD',
        message: 'Enter your RWA account password.',
      });
      return;
    }

    try {
      const result = await callRwaOfficialAuth(
        'login/password',
        { identifier, password },
        body.deviceId,
        typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : undefined
      );

      const token = extractRwaToken(result.data);
      if (result.ok && token) {
        const userObj = (result.data?.user && typeof result.data.user === 'object'
          ? result.data.user
          : null) as Record<string, unknown> | null;
        res.status(200).json({
          success: true,
          token,
          expiresAt: result.data?.accessTokenExpiresAt ?? result.data?.expiresAt ?? null,
          user: userObj
            ? {
                id: userObj.id ?? userObj.userid ?? null,
                name: typeof userObj.name === 'string' ? userObj.name : null,
                phone: typeof userObj.phone === 'string' ? userObj.phone : null,
                email: typeof userObj.email === 'string' ? userObj.email : null,
                isPaid: Boolean(userObj.isPaid ?? result.data?.isPaid),
              }
            : null,
          deviceId: result.deviceId,
        });
        return;
      }

      // Pass through OTP challenge (e.g. password_expired) if upstream returns one
      if (result.data?.otp && typeof result.data.otp === 'object') {
        res.status(200).json({
          success: false,
          next: typeof result.data.next === 'string' ? result.data.next : 'otp_required',
          otp: result.data.otp,
          deviceId: result.deviceId,
          message: extractRwaErrorMessage(
            result.data,
            'Please verify the OTP sent to your mobile number.'
          ),
        });
        return;
      }

      const errObj =
        result.data?.error && typeof result.data.error === 'object'
          ? (result.data.error as Record<string, unknown>)
          : null;
      const errCode = typeof errObj?.code === 'string' ? errObj.code : 'LOGIN_FAILED';

      res.status(result.status >= 400 && result.status < 600 ? result.status : 401).json({
        success: false,
        code: errCode,
        message: extractRwaErrorMessage(
          result.data,
          'Incorrect mobile/email or password.'
        ),
        deviceId: result.deviceId,
      });
    } catch {
      res.status(502).json({
        success: false,
        code: 'UPSTREAM_ERROR',
        message: 'Unable to reach RWA login server. Please try again.',
      });
    }
  });

  // Real RWA password forgot (sends OTP to registered mobile)
  app.post('/api/rwa/auth-password-forgot', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const body = parseJsonBody(req);
    const identifier = normalizeRwaIdentifier(body.identifier ?? body.phone ?? body.email);
    if (!identifier) {
      res.status(400).json({
        success: false,
        message: 'Enter a valid 10-digit mobile number or email address.',
      });
      return;
    }

    try {
      const result = await callRwaOfficialAuth(
        'password/forgot',
        { identifier },
        body.deviceId,
        typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : undefined
      );
      if (result.ok) {
        res.status(200).json({
          success: true,
          ...result.data,
          deviceId: result.deviceId,
        });
        return;
      }
      res.status(result.status >= 400 && result.status < 600 ? result.status : 400).json({
        success: false,
        message: extractRwaErrorMessage(result.data, 'Could not send reset OTP.'),
      });
    } catch {
      res.status(502).json({
        success: false,
        message: 'Unable to reach RWA server. Please try again.',
      });
    }
  });

  // Real RWA password reset with resetToken
  app.post('/api/rwa/auth-password-reset', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const body = parseJsonBody(req);
    const resetToken = typeof body.resetToken === 'string' ? body.resetToken.trim() : '';
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
    if (!resetToken || !newPassword || newPassword.length < 6 || newPassword.length > 256) {
      res.status(400).json({
        success: false,
        message: 'Enter a valid reset token and a new password (at least 6 characters).',
      });
      return;
    }

    try {
      const result = await callRwaOfficialAuth(
        'password/reset',
        { resetToken, newPassword },
        body.deviceId,
        typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : undefined
      );
      const token = extractRwaToken(result.data);
      if (result.ok) {
        res.status(200).json({
          success: true,
          token,
          deviceId: result.deviceId,
          message: 'Password updated successfully.',
        });
        return;
      }
      res.status(result.status >= 400 && result.status < 600 ? result.status : 400).json({
        success: false,
        message: extractRwaErrorMessage(result.data, 'Could not reset password.'),
      });
    } catch {
      res.status(502).json({
        success: false,
        message: 'Unable to reach RWA server. Please try again.',
      });
    }
  });

  // Real RWA OTP send (mobile or email)
  app.post('/api/rwa/auth-otp-send', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const body = parseJsonBody(req);
    const identifier = normalizeRwaIdentifier(body.identifier ?? body.phone ?? body.email);
    if (!identifier) {
      res.status(400).json({
        success: false,
        message: 'Enter a valid 10-digit mobile number or email address.',
      });
      return;
    }

    try {
      const result = await callRwaOfficialAuth(
        'login/otp',
        { identifier },
        body.deviceId,
        typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : undefined
      );
      if (result.ok && result.data) {
        res.status(200).json({
          success: true,
          ...result.data,
          deviceId: result.deviceId,
        });
        return;
      }
      res.status(result.status >= 400 && result.status < 600 ? result.status : 400).json({
        success: false,
        message: extractRwaErrorMessage(result.data, 'Could not send OTP.'),
      });
    } catch {
      res.status(502).json({
        success: false,
        message: 'Unable to reach RWA server. Please try again.',
      });
    }
  });

  // Real RWA OTP verify
  app.post('/api/rwa/auth-otp-verify', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const body = parseJsonBody(req);
    const otpRequestId = typeof body.otpRequestId === 'string' ? body.otpRequestId.trim() : '';
    const code = typeof body.code === 'string' ? body.code.trim() : '';
    if (!otpRequestId || !/^\d{4,8}$/.test(code)) {
      res.status(400).json({
        success: false,
        message: 'Enter a valid OTP code.',
      });
      return;
    }

    try {
      const result = await callRwaOfficialAuth(
        'otp/verify',
        { otpRequestId, code },
        body.deviceId,
        typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : undefined
      );
      const token = extractRwaToken(result.data);
      if (result.ok && (token || result.data?.resetToken || result.data?.registrationToken)) {
        res.status(200).json({
          success: true,
          ...result.data,
          token,
          deviceId: result.deviceId,
        });
        return;
      }
      res.status(result.status >= 400 && result.status < 600 ? result.status : 401).json({
        success: false,
        message: extractRwaErrorMessage(result.data, 'Invalid OTP. Please try again.'),
      });
    } catch {
      res.status(502).json({
        success: false,
        message: 'Unable to reach RWA server. Please try again.',
      });
    }
  });

  // Downloadable Cloudflare Pages Direct Upload ZIP (dist/ + _worker.js at zip root)
  const handleDownloadCloudflareZip = async (_req: Request, res: Response) => {
    const zipPath = path.resolve(__dirname, '.cf-export', 'gbstudy-cloudflare-pages.zip');
    try {
      if (!fs.existsSync(zipPath)) {
        await execFileAsync('node', [path.resolve(__dirname, 'scripts', 'build-cloudflare-zip.mjs')], {
          cwd: __dirname,
        });
      }
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="gbstudy-cloudflare-pages.zip"'
      );
      res.setHeader('Cache-Control', 'no-store');
      res.sendFile(zipPath);
    } catch {
      res.status(500).send('Failed to prepare Cloudflare Pages ZIP package.');
    }
  };

  app.get('/gbstudy-cloudflare-pages.zip', handleDownloadCloudflareZip);
  app.get('/api/download/cloudflare-zip', handleDownloadCloudflareZip);

  // Proxy all RWA & media proxy API routes to studypanda.live
  app.all('/api/*', async (req: Request, res: Response) => {
    await proxyToUpstream(req, res, false);
  });

  // Keep upstream test runner routes working seamlessly if opened
  app.all('/rwa/test/*', async (req: Request, res: Response) => {
    await proxyToUpstream(req, res, true);
  });
  app.all('/_next/*', async (req: Request, res: Response) => {
    await proxyToUpstream(req, res, false);
  });

  // Static assets from public/ (like /assets/img/descriptionHeader.svg)
  const publicDir = path.resolve(__dirname, 'public');
  if (fs.existsSync(publicDir)) {
    app.use(express.static(publicDir));
  }

  const distDir = path.resolve(__dirname, 'dist');
  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(distDir);

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  void getBrandIcon();

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`GB STUDY server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
