import React, { useCallback, useEffect, useState } from 'react';
import { CalendarClock, FolderOpen, Play, Radio, RefreshCw, Search } from 'lucide-react';
import type { RwaBatch, RwaItem, RwaQuality } from '../types/rwa';
import { BatchCard } from '../components/BatchCard';
import {
  enrollBatch,
  getEnrolledBatches,
  getRwaToken,
  recordStudyHistory,
  unenrollBatch,
} from '../utils/storage';
import { useToast } from '../components/Toast';

interface BatchesPageProps {
  navigate: (to: string) => void;
}

const FALLBACK_ICON = '/assets/aistudio/gb-study-icon_5c58945d.png';

export function BatchesPage({ navigate }: BatchesPageProps) {
  const [batches, setBatches] = useState<RwaBatch[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [viewMode, setViewMode] = useState<'batches' | 'live'>('batches');

  const [liveItems, setLiveItems] = useState<RwaItem[]>([]);
  const [liveLoading, setLiveLoading] = useState(false);
  const [liveLoadedOnce, setLiveLoadedOnce] = useState(false);
  const [busyLiveId, setBusyLiveId] = useState<string | null>(null);

  const [enrolledIds, setEnrolledIds] = useState<Set<string>>(() => {
    return new Set(getEnrolledBatches().map((b) => String(b.id)));
  });
  const { showToast } = useToast();

  const loadBatches = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const headers: Record<string, string> = {};
      const tok = getRwaToken();
      if (tok) {
        headers.Authorization = `Bearer ${tok}`;
        headers['x-rwa-token'] = tok;
      }
      const res = await fetch('/api/rwa/batches', { headers, cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      const rawList: RwaBatch[] = Array.isArray(json)
        ? json
        : Array.isArray(json?.data)
        ? json.data
        : [];
      const sorted = [...rawList].sort((a, b) => {
        const idA = Number(a.id) || 0;
        const idB = Number(b.id) || 0;
        return idB - idA;
      });
      setBatches(sorted);
    } catch {
      setError('Failed to load batches. Please try again.');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadLiveFeed = useCallback(async () => {
    setLiveLoading(true);
    try {
      const headers: Record<string, string> = {};
      const tok = getRwaToken();
      if (tok) headers['x-rwa-token'] = tok;
      const res = await fetch('/api/rwa/live-feed', {
        headers,
        cache: 'no-store',
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      const items: RwaItem[] = Array.isArray(json?.items)
        ? json.items.map((x: RwaItem) => ({ ...x, _fromHub: true }))
        : [];
      setLiveItems(items);
    } catch {
      setLiveItems([]);
    } finally {
      setLiveLoading(false);
      setLiveLoadedOnce(true);
    }
  }, []);

  useEffect(() => {
    void loadBatches();
    void loadLiveFeed();
    const syncEnrolled = () => {
      setEnrolledIds(new Set(getEnrolledBatches().map((b) => String(b.id))));
    };
    window.addEventListener('batchesUpdated', syncEnrolled);
    window.addEventListener('rwaAuthUpdated', loadBatches);
    return () => {
      window.removeEventListener('batchesUpdated', syncEnrolled);
      window.removeEventListener('rwaAuthUpdated', loadBatches);
    };
  }, [loadBatches, loadLiveFeed]);

  const handleOpen = (batch: RwaBatch) => {
    try {
      sessionStorage.setItem(
        `rwa_meta_${batch.id}`,
        JSON.stringify({
          id: batch.id,
          title: batch.title,
          thumbnail: batch.thumbnail || '',
        })
      );
    } catch {
      // Ignore
    }
    navigate(`/rwa/${encodeURIComponent(String(batch.id))}`);
  };

  const handleEnroll = (batch: RwaBatch) => {
    enrollBatch(batch);
    setEnrolledIds((prev) => new Set(prev).add(String(batch.id)));
    showToast(`You've successfully enrolled in "${batch.title}".`, 'success');
  };

  const handleUnenroll = (batch: RwaBatch) => {
    unenrollBatch(String(batch.id));
    setEnrolledIds((prev) => {
      const next = new Set(prev);
      next.delete(String(batch.id));
      return next;
    });
    showToast(`You have been unenrolled from "${batch.title}".`, 'info');
  };

  const handleWatchLiveItem = async (item: RwaItem) => {
    const title = item.Title || item.title || 'Live Class';
    const cId = String(item.courseId || '').split('-')[0];
    setBusyLiveId(String(item.id));
    try {
      const headers: Record<string, string> = {};
      const tok = getRwaToken();
      if (tok) headers['x-rwa-token'] = tok;

      const res = await fetch(
        `/api/rwa/hub?action=live_access&id=${encodeURIComponent(String(item.id))}&courseId=${encodeURIComponent(cId)}`,
        { headers, cache: 'no-store' }
      );
      const data = await res.json().catch(() => null);

      if (res.status === 409 || data?.error?.code === 'LIVE_NOT_STARTED') {
        showToast(
          data?.error?.message ||
            (item.dateLabel
              ? `Class starts at ${item.dateLabel}`
              : 'This class has not started yet.'),
          'info'
        );
        return;
      }

      const rawUrl: string =
        data?.url ||
        data?.directUrl ||
        data?.video?.url ||
        data?.streamUrl ||
        data?.hlsUrl ||
        (data?.video?.youtubeId
          ? `https://www.youtube.com/watch?v=${data.video.youtubeId}`
          : '');

      if (!rawUrl) {
        showToast(
          data?.error?.message ||
            (item.status === 'upcoming'
              ? `Scheduled for ${item.dateLabel || 'soon'}`
              : 'Live stream is currently unavailable.'),
          'info'
        );
        return;
      }

      const isLiveNow = item.status === 'live' || data?.kind === 'live';
      let playerUrl = '';
      if (rawUrl.includes('youtube.com') || rawUrl.includes('youtu.be')) {
        playerUrl = `/rwa/player?yt=${encodeURIComponent(rawUrl)}&title=${encodeURIComponent(title)}`;
      } else {
        const proxied =
          rawUrl.includes('.m3u8') ||
          rawUrl.includes('classx.co.in') ||
          rawUrl.includes('rojgarwithankit.co.in')
            ? `/api/proxy/video?url=${encodeURIComponent(rawUrl)}`
            : rawUrl;
        const qualities: RwaQuality[] = Array.isArray(data?.qualities)
          ? data.qualities
          : [];
        let qKey = '';
        if (qualities.length > 0) {
          qKey = `rwa_q_${item.id}_${Date.now()}`;
          try {
            const mapped = qualities.map((q) => ({
              quality: q.quality,
              url:
                q.url.includes('.m3u8') || q.url.includes('classx.co.in')
                  ? `/api/proxy/video?url=${encodeURIComponent(q.url)}`
                  : q.url,
            }));
            sessionStorage.setItem(qKey, JSON.stringify(mapped));
          } catch {
            qKey = '';
          }
        }
        playerUrl = `/rwa/player?url=${encodeURIComponent(proxied)}&title=${encodeURIComponent(title)}${
          qKey ? `&qkey=${encodeURIComponent(qKey)}` : ''
        }${isLiveNow ? '&live=1' : ''}`;
      }

      recordStudyHistory({
        type: 'lecture',
        contentId: String(item.id),
        title,
        meta: {
          route: playerUrl,
          courseId: cId,
          batchTitle: item.courseTitle || `Batch ${cId}`,
          thumbnail: item.thumbnailUrl || item.thumbnail || FALLBACK_ICON,
        },
      });
      navigate(playerUrl);
    } catch {
      showToast('Failed to load live class stream.', 'error');
    } finally {
      setBusyLiveId(null);
    }
  };

  const query = search.trim().toLowerCase();
  const filteredBatches = query
    ? batches.filter(
        (b) =>
          b.title.toLowerCase().includes(query) ||
          (b.exam && b.exam.toLowerCase().includes(query))
      )
    : batches;

  const filteredLive = query
    ? liveItems.filter(
        (item) =>
          (item.Title || item.title || '').toLowerCase().includes(query) ||
          (item.courseTitle || '').toLowerCase().includes(query)
      )
    : liveItems;

  const liveCount = liveItems.filter((i) => i.status === 'live').length;
  const upcomingCount = liveItems.filter((i) => i.status === 'upcoming').length;

  return (
    <div className="container mx-auto px-4 py-6">
      <form
        onSubmit={(e) => e.preventDefault()}
        className="divshadow mb-5 flex flex-wrap items-center gap-3 sm:gap-5"
      >
        <div className="relative w-full">
          <div className="pointer-events-none absolute inset-y-0 start-0 flex items-center ps-3">
            <Search strokeWidth={3} className="h-4 w-4 text-muted-foreground" />
          </div>
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={
              viewMode === 'batches'
                ? 'Search Your Batch'
                : 'Search Live or Upcoming Classes'
            }
            className="divshadow block w-full rounded-md border bg-foreground/10 p-4 ps-10 text-sm text-foreground outline-none placeholder:text-muted-foreground focus:outline-none"
          />
          <button
            type="submit"
            className="absolute bottom-2.5 end-2.5 rounded-lg bg-green-400 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-green-600 dark:bg-green-500"
          >
            Search
          </button>
        </div>
      </form>

      {/* Segmented View Switcher: All Batches | Live & Upcoming */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 rounded-xl border bg-background p-1 divshadow">
          <button
            type="button"
            onClick={() => setViewMode('batches')}
            className={`cursor-pointer rounded-lg px-4 py-2 text-xs font-semibold transition-all sm:text-sm ${
              viewMode === 'batches'
                ? 'bg-[#5a4bda] text-white shadow-sm dark:bg-[#29ff94] dark:text-black'
                : 'text-foreground hover:bg-muted'
            }`}
          >
            All Batches
          </button>
          <button
            type="button"
            onClick={() => {
              setViewMode('live');
              if (!liveLoadedOnce) void loadLiveFeed();
            }}
            className={`inline-flex cursor-pointer items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-all sm:text-sm ${
              viewMode === 'live'
                ? 'bg-[#5a4bda] text-white shadow-sm dark:bg-[#29ff94] dark:text-black'
                : 'text-foreground hover:bg-muted'
            }`}
          >
            <span className="relative flex h-2.5 w-2.5">
              {liveCount > 0 && (
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-400 opacity-75" />
              )}
              <span
                className={`relative inline-flex h-2.5 w-2.5 rounded-full ${
                  liveCount > 0 ? 'bg-red-500' : 'bg-amber-500'
                }`}
              />
            </span>
            <span>Live &amp; Upcoming</span>
            {(liveCount > 0 || upcomingCount > 0) && (
              <span
                className={`rounded-md px-1.5 py-0.5 text-[11px] font-bold ${
                  viewMode === 'live'
                    ? 'bg-black/20 text-inherit'
                    : 'bg-red-500/15 text-red-600 dark:text-red-400'
                }`}
              >
                {liveCount > 0 ? `${liveCount} Live` : `${upcomingCount} Soon`}
              </span>
            )}
          </button>
        </div>

        {viewMode === 'live' && (
          <button
            type="button"
            onClick={() => void loadLiveFeed()}
            disabled={liveLoading}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border bg-background px-3 py-2 text-xs font-medium text-foreground transition hover:bg-muted disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${liveLoading ? 'animate-spin' : ''}`} />
            <span>Refresh Feed</span>
          </button>
        )}
      </div>

      {viewMode === 'batches' ? (
        loading ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={idx}
                className="overflow-hidden rounded-xl border bg-background p-4 divshadow"
              >
                <div className="skeleton-shimmer mb-3 h-6 w-3/4 rounded" />
                <div className="skeleton-shimmer aspect-video w-full rounded-lg" />
                <div className="mt-4 space-y-2.5">
                  <div className="skeleton-shimmer h-4 w-1/2 rounded" />
                  <div className="skeleton-shimmer h-4 w-2/3 rounded" />
                  <div className="flex gap-2 pt-2">
                    <div className="skeleton-shimmer h-10 flex-1 rounded-md" />
                    <div className="skeleton-shimmer h-10 flex-1 rounded-md" />
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : error ? (
          <div className="rounded-xl border bg-background p-8 text-center divshadow">
            <p className="text-sm text-muted-foreground">{error}</p>
            <button
              type="button"
              onClick={() => void loadBatches()}
              className="mt-4 rounded-lg bg-green-500 px-4 py-2 text-sm font-medium text-white hover:bg-green-600"
            >
              Retry
            </button>
          </div>
        ) : filteredBatches.length > 0 ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {filteredBatches.map((batch) => (
              <BatchCard
                key={batch.id}
                batch={batch}
                enrolled={enrolledIds.has(String(batch.id))}
                onOpen={() => handleOpen(batch)}
                onEnroll={() => handleEnroll(batch)}
                onUnenroll={() => handleUnenroll(batch)}
              />
            ))}
          </div>
        ) : (
          <p className="py-10 text-center text-sm text-muted-foreground">
            No batches found.
          </p>
        )
      ) : liveLoading && liveItems.length === 0 ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="overflow-hidden rounded-xl border bg-background p-4 divshadow"
            >
              <div className="skeleton-shimmer aspect-video w-full rounded-lg" />
              <div className="mt-4 space-y-2.5">
                <div className="skeleton-shimmer h-4 w-4/5 rounded" />
                <div className="skeleton-shimmer h-4 w-1/2 rounded" />
                <div className="skeleton-shimmer h-10 w-full rounded-md" />
              </div>
            </div>
          ))}
        </div>
      ) : filteredLive.length > 0 ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {filteredLive.map((item, idx) => {
            const status = item.status || (Number(item.is_live) === 1 ? 'live' : 'upcoming');
            const isLive = status === 'live';
            const isUpcoming = status === 'upcoming';
            const title = item.Title || item.title || 'Live Class';
            const thumb = item.thumbnailUrl || item.thumbnail || FALLBACK_ICON;
            const cId = String(item.courseId || '');
            const scheduleText = item.dateLabel || item.date_and_time || '';

            return (
              <article
                key={`${item.id}-${idx}`}
                className="divshadow flex flex-col overflow-hidden rounded-xl border bg-background transition hover:shadow-md"
              >
                <div
                  onClick={() => void handleWatchLiveItem(item)}
                  className="relative aspect-video cursor-pointer overflow-hidden bg-muted/30"
                >
                  <img
                    src={thumb}
                    alt={title}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-contain"
                    onError={(e) => {
                      e.currentTarget.src = FALLBACK_ICON;
                    }}
                  />
                  <span
                    className={`absolute left-2.5 top-2.5 inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-bold tracking-wide text-white shadow ${
                      isLive
                        ? 'bg-red-600'
                        : isUpcoming
                        ? 'bg-amber-600'
                        : 'bg-emerald-600'
                    }`}
                  >
                    {isLive && (
                      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" />
                    )}
                    {isLive ? 'LIVE NOW' : isUpcoming ? 'UPCOMING' : 'RECORDED'}
                  </span>
                </div>

                <div className="flex flex-1 flex-col p-4">
                  {item.courseTitle && (
                    <p className="mb-1 line-clamp-1 text-xs font-semibold text-[#5a4bda] dark:text-[#29ff94]">
                      {item.courseTitle}
                    </p>
                  )}
                  <h3 className="line-clamp-2 text-sm font-semibold text-foreground sm:text-base">
                    {title}
                  </h3>
                  {scheduleText && (
                    <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
                      <CalendarClock className="h-3.5 w-3.5 shrink-0" />
                      <span>{scheduleText}</span>
                    </p>
                  )}

                  <div className="mt-auto flex gap-2 pt-4">
                    <button
                      type="button"
                      disabled={busyLiveId === String(item.id)}
                      onClick={() => void handleWatchLiveItem(item)}
                      className={`inline-flex h-10 flex-1 cursor-pointer items-center justify-center rounded-md px-3 text-sm font-medium text-white transition disabled:opacity-60 ${
                        isLive
                          ? 'bg-red-600 hover:bg-red-700'
                          : isUpcoming
                          ? 'bg-amber-500 hover:bg-amber-600'
                          : 'bg-green-400 hover:bg-green-600 dark:bg-green-500'
                      }`}
                    >
                      {isLive ? (
                        <Radio className="mr-1.5 h-4 w-4" />
                      ) : (
                        <Play className="mr-1.5 h-4 w-4" />
                      )}
                      {busyLiveId === String(item.id)
                        ? 'Loading...'
                        : isLive
                        ? 'Watch Live'
                        : isUpcoming
                        ? 'Class Info'
                        : 'Watch Recording'}
                    </button>

                    {cId && (
                      <button
                        type="button"
                        onClick={() => {
                          try {
                            sessionStorage.setItem(
                              `rwa_meta_${cId}`,
                              JSON.stringify({
                                id: cId,
                                title: item.courseTitle || `Batch ${cId}`,
                                thumbnail: thumb,
                              })
                            );
                          } catch {
                            // Ignore
                          }
                          navigate(`/rwa/${encodeURIComponent(cId)}`);
                        }}
                        title="Open Batch"
                        className="inline-flex h-10 cursor-pointer items-center justify-center rounded-md border px-3 text-xs font-semibold text-foreground transition hover:bg-muted"
                      >
                        <FolderOpen className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="divshadow rounded-xl border bg-background p-8 text-center">
          <p className="text-sm text-muted-foreground">
            No live or upcoming classes match right now.
          </p>
        </div>
      )}
    </div>
  );
}
