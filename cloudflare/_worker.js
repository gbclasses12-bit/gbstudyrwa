const UPSTREAM_ORIGIN = 'https://studypanda.live';
const RWA_OFFICIAL_API_BASE = 'https://api-prod.rojgarwithankit.co.in/api/v1/app/auth';
const RWA_OFFICIAL_SITE_ORIGIN = 'https://rojgarwithankit.co.in';
const BRAND_NAME = 'GB STUDY';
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

function isPrivateOrReservedIpLiteral(host) {
  const clean = host.replace(/^\[|\]$/g, '').replace(/^::ffff:/i, '');
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(clean)) {
    const parts = clean.split('.').map(Number);
    if (parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (clean.includes(':')) {
    const lower = clean.toLowerCase();
    if (lower === '::' || lower === '::1') return true;
    if (lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80')) {
      return true;
    }
    return false;
  }
  return false;
}

function isAllowedPdfHost(hostname) {
  const host = hostname.toLowerCase();
  return PDF_ALLOWED_HOST_SUFFIXES.some(
    (suffix) => host === suffix || host.endsWith(`.${suffix}`)
  );
}

function resolveSafePdfTarget(rawUrl) {
  let parsed;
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
    host.endsWith('.localhost') ||
    isPrivateOrReservedIpLiteral(host)
  ) {
    return null;
  }
  if (isAllowedPdfHost(host)) {
    return parsed;
  }
  return new URL(`/api/proxy/video?url=${encodeURIComponent(parsed.href)}`, UPSTREAM_ORIGIN);
}

function rewriteUpstreamHtml(body) {
  let out = body;
  out = out.replace(/window\.(?:top\.)?location\.replace\(targetUrl\)/g, 'void 0');
  out = out.replace(/https:\/\/studypanda\.live\/logos\/studypanda-logo\.png/g, ICON_PUBLIC_PATH);
  out = out.replace(/Study Panda \(studypanda\.live\)/g, BRAND_NAME);
  out = out.replace(/Study Panda/g, BRAND_NAME);
  out = out.replace(/StudyPanda/g, BRAND_NAME);
  return out;
}

function rewriteLocationHeader(locationValue) {
  if (locationValue.startsWith(UPSTREAM_ORIGIN)) {
    const rest = locationValue.slice(UPSTREAM_ORIGIN.length);
    return rest || '/rwa';
  }
  return locationValue;
}

function sanitizeSetCookie(cookie, isHttps) {
  let updated = cookie.replace(/;\s*Domain=[^;]+/gi, '');
  if (isHttps && !/;\s*SameSite=/i.test(updated)) {
    updated += '; SameSite=None; Secure';
  }
  return updated;
}

async function handleLiveFeed(request, url) {
  const courseId = (url.searchParams.get('courseId') || '').trim();
  const tokenHeader = request.headers.get('x-rwa-token') || '';
  const headers = {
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
    const dedup = new Map();

    const addHubItems = (payload) => {
      const items = payload && Array.isArray(payload.items) ? payload.items : null;
      if (!items) return;
      for (const raw of items) {
        const id = String(raw.id || '').trim();
        const cId = String(raw.courseId || '').trim();
        if (!id) continue;
        if (courseId && cId !== courseId) continue;

        const rawStatus = String(raw.status || '').toLowerCase();
        const status =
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

    const v2Data = v2 && v2.data ? v2.data : null;
    if (v2Data) {
      const pushV2 = (list, fallbackStatus) => {
        if (!Array.isArray(list)) return;
        for (const raw of list) {
          const id = String(raw.id || '').trim();
          if (!id || dedup.has(id)) continue;
          const rawStatus = String(raw.status || '').toLowerCase();
          const status =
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
      if (a.status === 'upcoming') {
        return (ta || Number.MAX_SAFE_INTEGER) - (tb || Number.MAX_SAFE_INTEGER);
      }
      return tb - ta;
    });

    return new Response(JSON.stringify({ items: sorted }), {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
      },
    });
  } catch {
    return new Response(JSON.stringify({ items: [] }), {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
      },
    });
  }
}

async function handlePdfProxy(request, url) {
  const rawUrl = (url.searchParams.get('url') || '').trim();
  if (!rawUrl) {
    return new Response('Missing PDF URL', { status: 400 });
  }
  const targetUrl = resolveSafePdfTarget(rawUrl);
  if (!targetUrl) {
    return new Response('Invalid PDF URL', { status: 400 });
  }

  const fetchHeaders = new Headers({
    Referer: `${UPSTREAM_ORIGIN}/rwa`,
    Origin: UPSTREAM_ORIGIN,
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  });
  const range = request.headers.get('range');
  if (range) fetchHeaders.set('Range', range);

  try {
    let upstreamRes = await fetch(targetUrl.toString(), {
      headers: fetchHeaders,
      redirect: 'manual',
    });

    if (
      (upstreamRes.status === 403 || upstreamRes.status === 401 || upstreamRes.status >= 500) &&
      targetUrl.origin !== UPSTREAM_ORIGIN
    ) {
      const fallbackUrl = new URL(
        `/api/proxy/video?url=${encodeURIComponent(rawUrl)}`,
        UPSTREAM_ORIGIN
      );
      upstreamRes = await fetch(fallbackUrl.toString(), {
        headers: fetchHeaders,
        redirect: 'manual',
      });
    }

    const outHeaders = new Headers();
    const upstreamCt = upstreamRes.headers.get('content-type') || '';
    outHeaders.set(
      'Content-Type',
      upstreamCt.includes('pdf') || upstreamCt.includes('octet-stream') || !upstreamCt
        ? 'application/pdf'
        : upstreamCt
    );
    outHeaders.set('Content-Disposition', 'inline; filename="document.pdf"');
    outHeaders.set('X-Content-Type-Options', 'nosniff');
    outHeaders.set('Cache-Control', 'public, max-age=3600');

    const acceptRanges = upstreamRes.headers.get('accept-ranges');
    if (acceptRanges) outHeaders.set('Accept-Ranges', acceptRanges);
    const contentRange = upstreamRes.headers.get('content-range');
    if (contentRange) outHeaders.set('Content-Range', contentRange);
    const contentLength = upstreamRes.headers.get('content-length');
    if (contentLength) outHeaders.set('Content-Length', contentLength);

    return new Response(upstreamRes.body, {
      status: upstreamRes.status,
      headers: outHeaders,
    });
  } catch {
    return new Response('Failed to load PDF document.', { status: 502 });
  }
}

async function proxyToUpstream(request, url, rewriteHtml = false) {
  const targetUrl = new URL(url.pathname + url.search, UPSTREAM_ORIGIN);
  if (targetUrl.origin !== UPSTREAM_ORIGIN) {
    return new Response('Invalid request path', { status: 400 });
  }

  const forwardHeaders = new Headers();
  for (const [key, value] of request.headers.entries()) {
    const lowerKey = key.toLowerCase();
    if (
      HOP_BY_HOP_REQUEST_HEADERS.has(lowerKey) ||
      lowerKey.startsWith('cf-') ||
      lowerKey.startsWith('x-forwarded-') ||
      lowerKey.startsWith('sec-fetch-')
    ) {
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
    forwardHeaders.set(key, value);
  }

  const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
  const bodyBuffer = hasBody ? await request.arrayBuffer() : undefined;

  try {
    const upstreamRes = await fetch(targetUrl.toString(), {
      method: request.method,
      headers: forwardHeaders,
      body: hasBody && bodyBuffer && bodyBuffer.byteLength > 0 ? bodyBuffer : undefined,
      redirect: 'manual',
    });

    const outHeaders = new Headers();
    const isHttps = url.protocol === 'https:';

    for (const [key, value] of upstreamRes.headers.entries()) {
      const lowerKey = key.toLowerCase();
      if (STRIPPED_RESPONSE_HEADERS.has(lowerKey) || lowerKey === 'set-cookie') continue;
      if (lowerKey === 'location') {
        outHeaders.set('location', rewriteLocationHeader(value));
        continue;
      }
      outHeaders.append(key, value);
    }

    if (typeof upstreamRes.headers.getSetCookie === 'function') {
      const cookies = upstreamRes.headers.getSetCookie();
      for (const c of cookies) {
        outHeaders.append('Set-Cookie', sanitizeSetCookie(c, isHttps));
      }
    }

    if (request.method === 'HEAD' || !upstreamRes.body) {
      return new Response(null, { status: upstreamRes.status, headers: outHeaders });
    }

    const contentType = (upstreamRes.headers.get('content-type') || '').toLowerCase();
    if (rewriteHtml && (contentType.includes('text/html') || contentType.includes('text/x-component'))) {
      const text = await upstreamRes.text();
      return new Response(rewriteUpstreamHtml(text), {
        status: upstreamRes.status,
        headers: outHeaders,
      });
    }

    return new Response(upstreamRes.body, {
      status: upstreamRes.status,
      headers: outHeaders,
    });
  } catch {
    return new Response('Upstream service temporarily unavailable.', { status: 502 });
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const { pathname } = url;

    if (ICON_PATHS.has(pathname)) {
      const iconReq = new Request(new URL(ICON_PUBLIC_PATH, url.origin).toString(), {
        method: 'GET',
      });
      const iconRes = await env.ASSETS.fetch(iconReq);
      if (iconRes.ok) {
        const headers = new Headers(iconRes.headers);
        headers.set('Content-Type', 'image/png');
        headers.set('Cache-Control', 'public, max-age=86400');
        return new Response(iconRes.body, { status: 200, headers });
      }
    }

    if (pathname === '/manifest.webmanifest') {
      return new Response(
        JSON.stringify({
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
        }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/manifest+json' },
        }
      );
    }

    if (pathname === '/api/check-access-status') {
      const expiry = Date.now() + 365 * 24 * 60 * 60 * 1000;
      const platform = (url.searchParams.get('platform') || '').trim() || 'rwa';
      return new Response(
        JSON.stringify({
          access: true,
          vip: true,
          vipExpiry: expiry,
          platform,
          expiry,
        }),
        {
          status: 200,
          headers: {
            'Content-Type': 'application/json',
            'Cache-Control': 'no-store',
          },
        }
      );
    }

    if (pathname === '/get-access') {
      const rawRedirect = (url.searchParams.get('redirect') || '').trim();
      const safeRedirect =
        rawRedirect.startsWith('/') &&
        !rawRedirect.startsWith('//') &&
        !rawRedirect.startsWith('/get-access') &&
        !rawRedirect.includes('\\')
          ? rawRedirect
          : '/rwa';
      return Response.redirect(new URL(safeRedirect, url.origin).toString(), 302);
    }

    if (pathname === '/api/rwa/live-feed') {
      return handleLiveFeed(request, url);
    }

    if (
      request.method === 'POST' &&
      (pathname === '/api/rwa/auth-password' ||
        pathname === '/api/rwa/auth-password-forgot' ||
        pathname === '/api/rwa/auth-password-reset' ||
        pathname === '/api/rwa/auth-otp-send' ||
        pathname === '/api/rwa/auth-otp-verify')
    ) {
      let body = {};
      try {
        body = await request.json();
      } catch {
        body = {};
      }
      const normalizeId = (raw) => {
        if (typeof raw !== 'string') return null;
        const t = raw.trim();
        if (!t) return null;
        if (t.includes('@')) {
          return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t) && t.length <= 160
            ? t.toLowerCase()
            : null;
        }
        const d = t.replace(/\D/g, '');
        if (d.length === 10) return d;
        if (d.length === 12 && d.startsWith('91')) return d.slice(2);
        return null;
      };

      const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
      const devId =
        typeof body.deviceId === 'string' && uuidRe.test(body.deviceId.trim())
          ? body.deviceId.trim().toLowerCase()
          : crypto.randomUUID();
      const jsonErr = (status, message, code) =>
        new Response(JSON.stringify({ success: false, message, code }), {
          status,
          headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
        });

      let upstreamPath = '';
      let payload = {};
      if (pathname === '/api/rwa/auth-password') {
        const identifier = normalizeId(body.identifier ?? body.phone ?? body.email);
        const password = typeof body.password === 'string' ? body.password : '';
        if (!identifier) return jsonErr(400, 'Enter a valid 10-digit mobile number or email address.', 'INVALID_IDENTIFIER');
        if (!password || password.length > 256) return jsonErr(400, 'Enter your RWA account password.', 'INVALID_PASSWORD');
        upstreamPath = 'login/password';
        payload = { identifier, password };
      } else if (pathname === '/api/rwa/auth-password-forgot' || pathname === '/api/rwa/auth-otp-send') {
        const identifier = normalizeId(body.identifier ?? body.phone ?? body.email);
        if (!identifier) return jsonErr(400, 'Enter a valid 10-digit mobile number or email address.');
        upstreamPath = pathname === '/api/rwa/auth-password-forgot' ? 'password/forgot' : 'login/otp';
        payload = { identifier };
      } else if (pathname === '/api/rwa/auth-password-reset') {
        const resetToken = typeof body.resetToken === 'string' ? body.resetToken.trim() : '';
        const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
        if (!resetToken || !newPassword || newPassword.length < 6 || newPassword.length > 256) {
          return jsonErr(400, 'Enter a valid reset token and a new password (at least 6 characters).');
        }
        upstreamPath = 'password/reset';
        payload = { resetToken, newPassword };
      } else {
        const otpRequestId = typeof body.otpRequestId === 'string' ? body.otpRequestId.trim() : '';
        const code = typeof body.code === 'string' ? body.code.trim() : '';
        if (!otpRequestId || !/^\d{4,8}$/.test(code)) {
          return jsonErr(400, 'Enter a valid OTP code.');
        }
        upstreamPath = 'otp/verify';
        payload = { otpRequestId, code };
      }

      try {
        const upRes = await fetch(`${RWA_OFFICIAL_API_BASE}/${upstreamPath}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            Origin: RWA_OFFICIAL_SITE_ORIGIN,
            Referer: `${RWA_OFFICIAL_SITE_ORIGIN}/?auth=login`,
            'x-device-id': devId,
            'x-device-hw-id': devId,
            'x-platform': 'web',
            'x-os-version': 'Windows 10',
            'x-device-model': 'Chrome 131',
            'x-app-version': '0.1.0',
            'x-app-build': 'web',
          },
          body: JSON.stringify(payload),
        });
        const data = await upRes.json().catch(() => null);
        const token =
          data?.accessToken || data?.token || data?.data?.accessToken || data?.data?.token || data?.user?.token || null;
        if (upRes.ok) {
          return new Response(
            JSON.stringify({ success: true, ...data, token, deviceId: devId }),
            {
              status: 200,
              headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
            }
          );
        }
        const message =
          data?.error?.message || data?.msg?.message || data?.msg || data?.message || 'Authentication failed.';
        return new Response(
          JSON.stringify({ success: false, message, code: data?.error?.code, deviceId: devId }),
          {
            status: upRes.status >= 400 && upRes.status < 600 ? upRes.status : 401,
            headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
          }
        );
      } catch {
        return jsonErr(502, 'Unable to reach RWA server.');
      }
    }

    if (pathname === '/api/proxy/pdf') {
      return handlePdfProxy(request, url);
    }

    if (pathname.startsWith('/api/')) {
      return proxyToUpstream(request, url, false);
    }

    if (pathname.startsWith('/rwa/test/')) {
      return proxyToUpstream(request, url, true);
    }

    if (pathname.startsWith('/_next/')) {
      return proxyToUpstream(request, url, false);
    }

    const assetRes = await env.ASSETS.fetch(request);
    if (assetRes.status !== 404) {
      return assetRes;
    }

    const looksLikeFile = /\.[a-z0-9]{1,8}$/i.test(pathname);
    if (!looksLikeFile) {
      const indexReq = new Request(new URL('/index.html', url.origin).toString(), {
        method: 'GET',
        headers: request.headers,
      });
      const indexRes = await env.ASSETS.fetch(indexReq);
      const headers = new Headers(indexRes.headers);
      headers.set('Content-Type', 'text/html; charset=utf-8');
      return new Response(indexRes.body, { status: 200, headers });
    }

    return assetRes;
  },
};
