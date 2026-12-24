/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import { useCallback, useEffect, useState } from 'react';
import { ToastProvider } from './components/Toast';
import { LayoutShell } from './components/LayoutShell';
import { BatchesPage } from './pages/BatchesPage';
import { CourseDetailPage } from './pages/CourseDetailPage';
import { PlayerPage } from './pages/PlayerPage';
import { MyBatchesPage } from './pages/MyBatchesPage';
import { HistoryPage } from './pages/HistoryPage';
import { LoginPage } from './pages/LoginPage';
import { clearRwaSession, getRwaToken, setRwaSession } from './utils/storage';

export default function App() {
  const [locationKey, setLocationKey] = useState(
    () => window.location.pathname + window.location.search
  );
  const [rwaToken, setRwaToken] = useState<string | null>(() => getRwaToken());
  const [checkingSession, setCheckingSession] = useState<boolean>(() => Boolean(getRwaToken()));

  const navigate = useCallback((to: string) => {
    const nextUrl = to.startsWith('/') ? to : `/${to}`;
    window.history.pushState({}, '', nextUrl);
    setLocationKey(window.location.pathname + window.location.search);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setLocationKey(window.location.pathname + window.location.search);
    };
    const onAuthChange = () => {
      setRwaToken(getRwaToken());
    };
    window.addEventListener('popstate', onPopState);
    window.addEventListener('rwaAuthUpdated', onAuthChange);
    window.addEventListener('storage', onAuthChange);
    return () => {
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('rwaAuthUpdated', onAuthChange);
      window.removeEventListener('storage', onAuthChange);
    };
  }, []);

  // Validate stored RWA session on mount
  useEffect(() => {
    const token = getRwaToken();
    if (!token) {
      setCheckingSession(false);
      return;
    }
    let cancelled = false;
    fetch(`/api/rwa/get/check_session?token=${encodeURIComponent(token)}`, {
      cache: 'no-store',
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled) return;
        if (data?.is_valid === false) {
          clearRwaSession();
          setRwaToken(null);
        } else if (data?.refreshed_token) {
          setRwaSession(String(data.refreshed_token));
          setRwaToken(String(data.refreshed_token));
        }
      })
      .catch(() => {
        // Keep current session on transient network error
      })
      .finally(() => {
        if (!cancelled) setCheckingSession(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const pathname = locationKey.split('?')[0] || '/';

  useEffect(() => {
    if (rwaToken && (pathname === '/' || pathname === '/login')) {
      window.history.replaceState({}, '', '/rwa');
      setLocationKey('/rwa' + window.location.search);
    }
  }, [pathname, rwaToken]);

  if (!rwaToken) {
    return (
      <ToastProvider>
        <LoginPage
          onLoginSuccess={(token) => {
            setRwaToken(token);
            setCheckingSession(false);
            navigate('/rwa');
          }}
        />
      </ToastProvider>
    );
  }

  if (checkingSession) {
    return (
      <ToastProvider>
        <div className="grid min-h-screen w-full place-items-center bg-background">
          <div className="flex flex-col items-center gap-3">
            <div className="h-9 w-9 animate-spin rounded-full border-4 border-muted border-t-[#5a4bda]" />
            <p className="text-sm font-medium text-muted-foreground">Verifying session...</p>
          </div>
        </div>
      </ToastProvider>
    );
  }

  let content: React.ReactNode;
  if (pathname === '/rwa/player') {
    content = <PlayerPage key={locationKey} />;
  } else if (pathname === '/study/mybatches') {
    content = <MyBatchesPage navigate={navigate} />;
  } else if (pathname === '/history') {
    content = <HistoryPage navigate={navigate} />;
  } else if (pathname.startsWith('/rwa/')) {
    const courseId = decodeURIComponent(pathname.slice('/rwa/'.length).split('/')[0] || '');
    content = courseId ? (
      <CourseDetailPage key={courseId} courseId={courseId} navigate={navigate} />
    ) : (
      <BatchesPage navigate={navigate} />
    );
  } else {
    content = <BatchesPage navigate={navigate} />;
  }

  return (
    <ToastProvider>
      <LayoutShell currentPath={pathname} navigate={navigate}>
        {content}
      </LayoutShell>
    </ToastProvider>
  );
}
