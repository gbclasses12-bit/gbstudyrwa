import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  History as HistoryIcon,
  Layers,
  Laptop,
  Menu,
  Moon,
  Sparkles,
  Sun,
  BookmarkCheck,
  LogOut,
  UserCheck,
  X,
} from 'lucide-react';
import {
  applyThemeToDocument,
  clearRwaSession,
  getRwaName,
  getRwaPhone,
  getRwaToken,
  getStoredTheme,
  setStoredTheme,
  type UserTheme,
} from '../utils/storage';
import { useToast } from './Toast';

interface LayoutShellProps {
  currentPath: string;
  navigate: (to: string) => void;
  children: React.ReactNode;
}

export function LayoutShell({ currentPath, navigate, children }: LayoutShellProps) {
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [theme, setTheme] = useState<UserTheme>(() => getStoredTheme());
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [rwaToken, setRwaTokenState] = useState<string | null>(() => getRwaToken());
  const [rwaPhone, setRwaPhoneState] = useState<string | null>(() => getRwaPhone());
  const [rwaName, setRwaNameState] = useState<string | null>(() => getRwaName());
  const themeMenuRef = useRef<HTMLDivElement>(null);
  const { showToast } = useToast();

  useEffect(() => {
    applyThemeToDocument(theme);
    if (theme === 'SYSTEM') {
      const mql = window.matchMedia('(prefers-color-scheme: dark)');
      const handler = (e: MediaQueryListEvent) => {
        document.documentElement.classList.toggle('dark', e.matches);
      };
      mql.addEventListener('change', handler);
      return () => mql.removeEventListener('change', handler);
    }
  }, [theme]);

  useEffect(() => {
    const onOnline = () => showToast('You are back online', 'success');
    const onOffline = () => showToast('You are offline', 'error');
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [showToast]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (themeMenuRef.current && !themeMenuRef.current.contains(e.target as Node)) {
        setThemeMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  useEffect(() => {
    const syncAuth = () => {
      setRwaTokenState(getRwaToken());
      setRwaPhoneState(getRwaPhone());
      setRwaNameState(getRwaName());
    };
    window.addEventListener('rwaAuthUpdated', syncAuth);
    return () => window.removeEventListener('rwaAuthUpdated', syncAuth);
  }, []);

  const handleSelectTheme = (next: UserTheme) => {
    setTheme(next);
    setStoredTheme(next);
    setThemeMenuOpen(false);
  };

  // Full-screen player omits sidebar & header just like the reference
  if (currentPath.startsWith('/rwa/player')) {
    return (
      <div className="min-h-screen w-full max-w-full overflow-x-hidden bg-background">
        {children}
      </div>
    );
  }

  const navItems = [
    {
      label: 'Study',
      href: '/rwa',
      icon: BookOpen,
      active: currentPath === '/rwa' || currentPath === '/',
    },
    {
      label: 'Batches',
      href: '/rwa',
      icon: Layers,
      active: currentPath.startsWith('/rwa/') && !currentPath.startsWith('/rwa/player'),
    },
    {
      label: 'My Batches',
      href: '/study/mybatches',
      icon: BookmarkCheck,
      active: currentPath === '/study/mybatches',
    },
    {
      label: 'History',
      href: '/history',
      icon: HistoryIcon,
      active: currentPath === '/history',
    },
  ];

  const handleLogoutRwa = () => {
    clearRwaSession();
    setRwaTokenState(null);
    setRwaPhoneState(null);
    setRwaNameState(null);
    setSyncModalOpen(false);
    showToast('Logged out successfully', 'info');
  };

  const formatIdentifier = (val: string | null) => {
    if (!val) return '';
    return val.includes('@') ? val : `+91 ${val}`;
  };

  const showBack = currentPath !== '/rwa' && currentPath !== '/';

  return (
    <div className="flex min-h-screen w-full max-w-full overflow-x-hidden bg-background">
      {isMobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/50 xl:hidden"
          onClick={() => setIsMobileMenuOpen(false)}
        />
      )}

      <aside
        className={`z-50 w-64 transform border-r bg-background shadow-md transition-transform duration-200 ease-in-out ${
          isMobileMenuOpen
            ? 'fixed top-0 left-0 h-full translate-x-0'
            : 'fixed top-0 left-0 h-full -translate-x-full'
        } xl:fixed xl:top-0 xl:left-0 xl:z-40 xl:h-screen xl:translate-x-0`}
      >
        <div className="sticky top-0 z-10 flex items-center gap-3 border-b bg-background p-4">
          <div className="h-10 w-10 shrink-0 overflow-hidden rounded-full dark:bg-foreground">
            <img
              src="/assets/aistudio/gb-study-icon_5c58945d.png"
              alt="GB STUDY logo"
              className="h-full w-full object-cover"
            />
          </div>
          <span className="font-semibold text-foreground whitespace-nowrap">GB STUDY</span>
          <Sparkles className="h-5 w-5 shrink-0 text-[#5a4bda]" />
        </div>

        <nav className="h-[calc(100vh-5rem)] space-y-2 overflow-y-auto p-2">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.label}
                type="button"
                onClick={() => {
                  setIsMobileMenuOpen(false);
                  navigate(item.href);
                }}
                className={`flex w-full cursor-pointer items-center gap-3 rounded-lg px-4 py-3 text-left text-sm transition-colors duration-200 ${
                  item.active
                    ? 'bg-foreground/90 font-medium text-background'
                    : 'text-foreground hover:bg-foreground/20'
                }`}
              >
                <Icon
                  className={`h-5 w-5 shrink-0 ${
                    item.active ? 'text-background' : 'text-[#5a4bda]'
                  }`}
                />
                <span>{item.label}</span>
              </button>
            );
          })}

          <div className="my-2 h-px bg-border" />

          <button
            type="button"
            onClick={() => {
              setIsMobileMenuOpen(false);
              setSyncModalOpen(true);
            }}
            className="flex w-full cursor-pointer items-center gap-3 rounded-lg px-4 py-3 text-left text-sm text-foreground transition-colors duration-200 hover:bg-foreground/20"
          >
            <UserCheck className="h-5 w-5 shrink-0 text-[#5a4bda]" />
            <span className="truncate">
              {rwaName || formatIdentifier(rwaPhone) || (rwaToken ? 'RWA Account' : 'Account')}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setIsMobileMenuOpen(false);
              handleLogoutRwa();
            }}
            className="flex w-full cursor-pointer items-center gap-3 rounded-lg px-4 py-3 text-left text-sm text-red-600 transition-colors duration-200 hover:bg-red-500/10 dark:text-red-400"
          >
            <LogOut className="h-5 w-5 shrink-0" />
            <span>Logout</span>
          </button>
        </nav>
      </aside>

      <div className="flex min-w-0 w-full max-w-full flex-1 flex-col xl:ml-64">
        <header className="divshadow sticky top-0 z-30 flex items-center justify-between border-b bg-background/50 p-2 backdrop-blur sm:p-4">
          <div className="flex items-center gap-2 rounded-lg bg-background/50 py-1 sm:px-2">
            <button
              type="button"
              onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
              className="inline-flex h-10 w-10 items-center justify-center rounded-md text-foreground hover:bg-accent xl:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-6 w-6" />
            </button>
            {showBack && (
              <button
                type="button"
                onClick={() => window.history.back()}
                className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm font-medium text-foreground transition hover:bg-muted"
              >
                <ArrowLeft className="h-5 w-5" />
                <span>Back</span>
              </button>
            )}
          </div>

          <div ref={themeMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setThemeMenuOpen((prev) => !prev)}
              className="rounded-md p-2 text-foreground transition hover:bg-muted"
              aria-label="Theme"
            >
              {theme === 'LIGHT' ? (
                <Sun className="h-5 w-5" />
              ) : (
                <Moon className="h-5 w-5" />
              )}
            </button>

            {themeMenuOpen && (
              <div className="dropdown-animate-in absolute right-0 top-11 z-50 w-56 overflow-hidden rounded-md border bg-popover p-1 text-popover-foreground shadow-md">
                <button
                  type="button"
                  onClick={() => handleSelectTheme('LIGHT')}
                  className={`flex w-full cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-sm transition-colors hover:bg-accent hover:text-accent-foreground ${
                    theme === 'LIGHT' ? 'bg-accent font-medium' : ''
                  }`}
                >
                  <Sun className="h-4 w-4" />
                  <span>Light</span>
                </button>
                <div className="-mx-1 my-1 h-px bg-muted" />
                <button
                  type="button"
                  onClick={() => handleSelectTheme('DARK')}
                  className={`flex w-full cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-sm transition-colors hover:bg-accent hover:text-accent-foreground ${
                    theme === 'DARK' ? 'bg-accent font-medium' : ''
                  }`}
                >
                  <Moon className="h-4 w-4" />
                  <span>Dark</span>
                </button>
                <div className="-mx-1 my-1 h-px bg-muted" />
                <button
                  type="button"
                  onClick={() => handleSelectTheme('SYSTEM')}
                  className={`flex w-full cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-sm transition-colors hover:bg-accent hover:text-accent-foreground ${
                    theme === 'SYSTEM' ? 'bg-accent font-medium' : ''
                  }`}
                >
                  <Laptop className="h-4 w-4" />
                  <span>System</span>
                </button>
              </div>
            )}
          </div>
        </header>

        <main className="min-w-0 w-full max-w-full flex-1 overflow-x-hidden">
          {children}
        </main>
      </div>

      {syncModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <div className="dropdown-animate-in w-full max-w-md rounded-xl border bg-background p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-bold text-foreground">RWA Account</h2>
              <button
                type="button"
                onClick={() => setSyncModalOpen(false)}
                className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-4">
              <div className="rounded-lg border bg-muted/30 p-3.5 text-sm">
                <p className="text-xs font-medium text-muted-foreground">Signed in account</p>
                {rwaName && (
                  <p className="mt-0.5 font-semibold text-foreground">{rwaName}</p>
                )}
                <p className="mt-0.5 text-sm font-semibold text-foreground">
                  {formatIdentifier(rwaPhone) || 'Active RWA Session'}
                </p>
              </div>
              <p className="text-xs text-muted-foreground">
                Your RWA account is verified. Batches, live classes, recordings, notes &amp; DPPs are unlocked.
              </p>
              <button
                type="button"
                onClick={handleLogoutRwa}
                className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-md bg-red-600 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-red-700"
              >
                <LogOut className="h-4 w-4" />
                <span>Logout</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
