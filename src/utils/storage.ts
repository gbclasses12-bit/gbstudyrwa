import type { RwaBatch, StudyHistoryItem } from '../types/rwa';

export type UserTheme = 'LIGHT' | 'DARK' | 'SYSTEM';

const THEME_KEY = 'USER_THEME';
const ENROLLED_KEY = 'gb_enrolled_batches';
const HISTORY_KEY = 'studyHistory';
const RWA_TOKEN_KEY = 'studypanda_rwa_token';
const RWA_PHONE_KEY = 'studypanda_rwa_phone';
const RWA_NAME_KEY = 'studypanda_rwa_name';

export function getStoredTheme(): UserTheme {
  try {
    const val = localStorage.getItem(THEME_KEY);
    if (val === 'LIGHT' || val === 'DARK' || val === 'SYSTEM') return val;
  } catch {
    // Ignore storage errors
  }
  return 'SYSTEM';
}

export function setStoredTheme(theme: UserTheme): void {
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Ignore
  }
  applyThemeToDocument(theme);
}

export function applyThemeToDocument(theme: UserTheme): void {
  const root = document.documentElement;
  if (theme === 'DARK') {
    root.classList.add('dark');
  } else if (theme === 'LIGHT') {
    root.classList.remove('dark');
  } else {
    root.classList.toggle(
      'dark',
      window.matchMedia('(prefers-color-scheme: dark)').matches
    );
  }
}

export function getEnrolledBatches(): RwaBatch[] {
  try {
    const raw = localStorage.getItem(ENROLLED_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function isBatchEnrolled(batchId: string): boolean {
  return getEnrolledBatches().some((b) => String(b.id) === String(batchId));
}

export function enrollBatch(batch: RwaBatch): void {
  const current = getEnrolledBatches();
  if (!current.some((b) => String(b.id) === String(batch.id))) {
    current.push(batch);
    try {
      localStorage.setItem(ENROLLED_KEY, JSON.stringify(current));
      window.dispatchEvent(new Event('batchesUpdated'));
    } catch {
      // Ignore
    }
  }
}

export function unenrollBatch(batchId: string): void {
  const next = getEnrolledBatches().filter((b) => String(b.id) !== String(batchId));
  try {
    localStorage.setItem(ENROLLED_KEY, JSON.stringify(next));
    window.dispatchEvent(new Event('batchesUpdated'));
  } catch {
    // Ignore
  }
}

export function getStudyHistory(): StudyHistoryItem[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function recordStudyHistory(item: Omit<StudyHistoryItem, '_id' | 'watchedAt'>): void {
  try {
    const list = getStudyHistory().filter(
      (x) => !(x.type === item.type && x.contentId === item.contentId)
    );
    const entry: StudyHistoryItem = {
      ...item,
      _id: `${item.type}-${item.contentId}-${Date.now()}`,
      watchedAt: Date.now(),
    };
    const next = [entry, ...list].slice(0, 80);
    localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
    window.dispatchEvent(new Event('studyHistoryUpdated'));
  } catch {
    // Ignore
  }
}

export function getRwaToken(): string | null {
  try {
    return localStorage.getItem(RWA_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function getRwaPhone(): string | null {
  try {
    return localStorage.getItem(RWA_PHONE_KEY);
  } catch {
    return null;
  }
}

export function getRwaName(): string | null {
  try {
    return localStorage.getItem(RWA_NAME_KEY);
  } catch {
    return null;
  }
}

export function setRwaSession(token: string, identifier?: string, name?: string | null): void {
  try {
    localStorage.setItem(RWA_TOKEN_KEY, token);
    if (identifier) localStorage.setItem(RWA_PHONE_KEY, identifier);
    if (name) localStorage.setItem(RWA_NAME_KEY, name);
    window.dispatchEvent(new Event('rwaAuthUpdated'));
  } catch {
    // Ignore
  }
}

export function clearRwaSession(): void {
  try {
    localStorage.removeItem(RWA_TOKEN_KEY);
    localStorage.removeItem('studypanda_token');
    localStorage.removeItem(RWA_PHONE_KEY);
    localStorage.removeItem(RWA_NAME_KEY);
    window.dispatchEvent(new Event('rwaAuthUpdated'));
  } catch {
    // Ignore
  }
}
