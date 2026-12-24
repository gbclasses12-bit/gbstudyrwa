import React, { useEffect, useMemo, useState } from 'react';
import { FileText, History as HistoryIcon, Play } from 'lucide-react';
import type { StudyHistoryItem } from '../types/rwa';
import { getStudyHistory } from '../utils/storage';
import { PdfViewerModal } from '../components/PdfViewerModal';

interface HistoryPageProps {
  navigate: (to: string) => void;
}

function formatWatchedTime(ts: number): string {
  const date = new Date(ts);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatDayHeader(ts: number): string {
  const date = new Date(ts);
  if (Number.isNaN(date.getTime())) return 'History';
  return date.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

export function HistoryPage({ navigate }: HistoryPageProps) {
  const [items, setItems] = useState<StudyHistoryItem[]>(() => getStudyHistory());
  const [pdfModal, setPdfModal] = useState<{ title: string; url: string } | null>(null);

  useEffect(() => {
    const sync = () => setItems(getStudyHistory());
    window.addEventListener('studyHistoryUpdated', sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('studyHistoryUpdated', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const grouped = useMemo(() => {
    const map = new Map<string, StudyHistoryItem[]>();
    items.forEach((item) => {
      const key = formatDayHeader(item.watchedAt);
      map.set(key, [...(map.get(key) || []), item]);
    });
    return Array.from(map.entries());
  }, [items]);

  const handleOpen = (item: StudyHistoryItem) => {
    if (item.meta?.route) {
      navigate(item.meta.route);
      return;
    }
    if (item.url) {
      setPdfModal({ title: item.title, url: item.url });
    }
  };

  return (
    <div className="mx-auto w-full max-w-5xl px-3 py-5 sm:px-4">
      <div className="mb-6">
        <h1 className="text-lg font-semibold text-foreground">History</h1>
        <p className="text-xs text-muted-foreground">Your recent study activity</p>
      </div>

      {items.length === 0 ? (
        <div className="grid min-h-[55vh] place-items-center text-center">
          <div>
            <HistoryIcon className="mx-auto h-12 w-12 text-muted-foreground/60" />
            <h2 className="mt-4 text-lg font-semibold text-foreground">
              No history yet
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Lectures, notes and DPP activity will appear here.
            </p>
          </div>
        </div>
      ) : (
        <div className="space-y-8">
          {grouped.map(([day, list]) => (
            <section key={day}>
              <h2 className="mb-3 text-sm font-semibold text-muted-foreground">
                {day}
              </h2>
              <div className="grid grid-cols-1 gap-4">
                {list.map((item) => {
                  const timeStr = formatWatchedTime(item.watchedAt);
                  const isNote = item.type === 'note' || item.type === 'dpp-pdf';

                  if (!isNote) {
                    return (
                      <article
                        key={item._id}
                        className="rounded-2xl border bg-background p-4 shadow-sm transition hover:shadow-md"
                      >
                        <div className="flex items-start gap-3">
                          <img
                            src={item.meta?.thumbnail || '/assets/aistudio/gb-study-icon_5c58945d.png'}
                            alt={item.title}
                            referrerPolicy="no-referrer"
                            className="h-14 w-24 shrink-0 rounded-lg bg-muted object-cover"
                            onError={(e) => {
                              e.currentTarget.src = '/assets/aistudio/gb-study-icon_5c58945d.png';
                            }}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="mb-1 flex items-center gap-2 text-xs text-muted-foreground">
                              <span>Lecture</span>
                              {timeStr && <span>• {timeStr}</span>}
                            </div>
                            <h3 className="line-clamp-2 text-sm font-semibold text-foreground sm:text-base">
                              {item.title}
                            </h3>
                            {item.meta?.batchTitle && (
                              <p className="mt-1 truncate text-xs text-muted-foreground">
                                {item.meta.batchTitle}
                              </p>
                            )}
                          </div>
                        </div>
                        <div className="mt-4 grid grid-cols-2 gap-2 sm:max-w-md sm:pl-[108px]">
                          <button
                            type="button"
                            onClick={() => handleOpen(item)}
                            className="flex items-center justify-center gap-2 rounded-md bg-muted px-4 py-2 text-sm font-medium text-foreground transition hover:bg-[#7567ee] hover:text-white"
                          >
                            <Play className="h-4 w-4" />
                            Resume
                          </button>
                          {item.meta?.courseId && (
                            <button
                              type="button"
                              onClick={() => navigate(`/rwa/${item.meta!.courseId}`)}
                              className="rounded-md bg-muted px-4 py-2 text-sm font-medium text-foreground transition hover:bg-muted/70"
                            >
                              Notes &amp; more
                            </button>
                          )}
                        </div>
                      </article>
                    );
                  }

                  return (
                    <article
                      key={item._id}
                      className="rounded-2xl border bg-background p-4 shadow-sm transition hover:shadow-md"
                    >
                      <div className="flex items-center gap-3">
                        <div className="grid h-14 w-14 shrink-0 place-items-center rounded-xl bg-[#7567ee]/10 text-[#5a4bda] dark:bg-[#3dc280]/10 dark:text-[#29ff94]">
                          <FileText className="h-6 w-6" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="mb-1 flex items-center gap-2 text-xs uppercase text-muted-foreground">
                            <span>{item.type === 'dpp-pdf' ? 'DPP PDF' : 'Notes'}</span>
                            {timeStr && <span>• {timeStr}</span>}
                          </div>
                          <h3 className="truncate text-sm font-semibold text-foreground sm:text-base">
                            {item.title}
                          </h3>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleOpen(item)}
                        className="mt-3 flex w-full items-center justify-center gap-2 rounded-md bg-muted px-4 py-2 text-sm font-medium text-foreground transition hover:bg-[#7567ee] hover:text-white"
                      >
                        <FileText className="h-4 w-4" />
                        {item.type === 'dpp-pdf' ? 'View DPP PDF' : 'View Note'}
                      </button>
                    </article>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      {pdfModal && (
        <PdfViewerModal
          title={pdfModal.title}
          url={pdfModal.url}
          onClose={() => setPdfModal(null)}
        />
      )}
    </div>
  );
}
