import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronRight,
  Clock3,
  FileText,
  FolderOpen,
  Play,
  Radio,
  ClipboardCheck,
} from 'lucide-react';
import type {
  RwaBatch,
  RwaExtras,
  RwaItem,
  RwaQuality,
  RwaSubject,
  RwaTopic,
} from '../types/rwa';
import { decryptRwaUrl, formatDuration, normalizeRwaUrl } from '../utils/rwaCrypto';
import { clearRwaSession, getRwaToken, recordStudyHistory } from '../utils/storage';
import { useToast } from '../components/Toast';
import { PdfViewerModal } from '../components/PdfViewerModal';

interface CourseDetailPageProps {
  courseId: string;
  navigate: (to: string) => void;
}

type TabKey = 'content' | 'extras' | 'live';
type DrillLevel = 'subjects' | 'topics' | 'items';

interface BreadcrumbEntry {
  id: string;
  title: string;
  level: DrillLevel;
}

export function CourseDetailPage({ courseId, navigate }: CourseDetailPageProps) {
  const { showToast } = useToast();
  const [batchTitle, setBatchTitle] = useState<string>(() => {
    try {
      const saved = sessionStorage.getItem(`rwa_meta_${courseId}`);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed?.title) return parsed.title;
      }
    } catch {
      // Ignore
    }
    return `Batch ${courseId}`;
  });
  const [batchThumb, setBatchThumb] = useState<string>(() => {
    try {
      const saved = sessionStorage.getItem(`rwa_meta_${courseId}`);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed?.thumbnail) return parsed.thumbnail;
      }
    } catch {
      // Ignore
    }
    return '/assets/aistudio/gb-study-icon_5c58945d.png';
  });

  const [activeTab, setActiveTab] = useState<TabKey>('content');
  const [level, setLevel] = useState<DrillLevel>('subjects');
  const [breadcrumbs, setBreadcrumbs] = useState<BreadcrumbEntry[]>([]);
  const [subjects, setSubjects] = useState<RwaSubject[]>([]);
  const [topics, setTopics] = useState<RwaTopic[]>([]);
  const [items, setItems] = useState<RwaItem[]>([]);
  const [selectedSubject, setSelectedSubject] = useState<RwaSubject | null>(null);
  const [contentFilter, setContentFilter] = useState<'all' | 'lectures' | 'notes'>('all');

  const [extras, setExtras] = useState<RwaExtras | null>(null);
  const [liveItems, setLiveItems] = useState<RwaItem[]>([]);

  const [loading, setLoading] = useState(true);
  const [extrasLoading, setExtrasLoading] = useState(false);
  const [liveLoading, setLiveLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pdfModal, setPdfModal] = useState<{ title: string; url: string } | null>(null);

  const reqSeq = useRef(0);
  const rwaToken = getRwaToken();

  const fetchRwaGet = useCallback(
    async (endpoint: string) => {
      const headers: Record<string, string> = { 'cache-control': 'no-store' };
      const token = getRwaToken();
      if (token) headers.Authorization = `Bearer ${token}`;
      const cleanPath = endpoint.startsWith('details')
        ? endpoint
        : `get/${endpoint.replace(/^get\//, '')}`;
      const res = await fetch(`/api/rwa/${cleanPath}`, { headers });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      return json?.data || json?.decodedResponse || json || [];
    },
    []
  );

  // Fetch batch metadata if not cached
  useEffect(() => {
    fetch('/api/rwa/batches', { cache: 'no-store' })
      .then((r) => r.json())
      .then((data) => {
        const list: RwaBatch[] = Array.isArray(data)
          ? data
          : Array.isArray(data?.data)
          ? data.data
          : [];
        const match = list.find((b) => String(b.id) === String(courseId));
        if (match) {
          if (match.title) setBatchTitle(match.title);
          if (match.thumbnail) setBatchThumb(match.thumbnail);
        }
      })
      .catch(() => {});
  }, [courseId]);

  // Load subjects initially
  const loadSubjects = useCallback(async () => {
    const seq = ++reqSeq.current;
    setLoading(true);
    try {
      const data = await fetchRwaGet(
        `allsubjectfrmlivecourseclass?courseid=${encodeURIComponent(courseId)}`
      );
      if (reqSeq.current !== seq) return;
      setSubjects(Array.isArray(data) ? data : []);
    } catch {
      if (reqSeq.current !== seq) return;
      setSubjects([]);
    } finally {
      if (reqSeq.current === seq) setLoading(false);
    }
  }, [courseId, fetchRwaGet]);

  useEffect(() => {
    setLevel('subjects');
    setBreadcrumbs([]);
    setSelectedSubject(null);
    void loadSubjects();
  }, [loadSubjects]);

  // Load extras when Extras tab is selected
  useEffect(() => {
    if (activeTab !== 'extras' || extras !== null) return;
    setExtrasLoading(true);
    const baseId = courseId.split('-')[0];
    const headers: Record<string, string> = {};
    if (rwaToken) headers['x-rwa-token'] = rwaToken;
    fetch(`/api/rwa/hub?action=course_extras&courseId=${encodeURIComponent(baseId)}`, {
      headers,
      cache: 'no-store',
    })
      .then((r) => r.json())
      .then((data) => {
        setExtras({
          demoLessons: Array.isArray(data?.demoLessons) ? data.demoLessons : [],
          pdfs: Array.isArray(data?.pdfs) ? data.pdfs : [],
          notes: Array.isArray(data?.notes) ? data.notes : [],
          testSeries: Array.isArray(data?.testSeries) ? data.testSeries : [],
          links: Array.isArray(data?.links) ? data.links : [],
        });
      })
      .catch(() => {
        setExtras({ demoLessons: [], pdfs: [], notes: [], testSeries: [], links: [] });
      })
      .finally(() => setExtrasLoading(false));
  }, [activeTab, courseId, extras, rwaToken]);

  // Load live & upcoming classes when Live tab is selected
  useEffect(() => {
    if (activeTab !== 'live') return;
    setLiveLoading(true);
    const baseId = courseId.split('-')[0];
    const headers: Record<string, string> = {};
    if (rwaToken) headers['x-rwa-token'] = rwaToken;

    fetch(`/api/rwa/live-feed?courseId=${encodeURIComponent(baseId)}`, {
      headers,
      cache: 'no-store',
    })
      .then((r) => (r.ok ? r.json() : null))
      .then(async (feedJson) => {
        const itemsFromFeed: RwaItem[] = Array.isArray(feedJson?.items)
          ? feedJson.items.map((x: RwaItem) => ({ ...x, _fromHub: true }))
          : [];
        if (itemsFromFeed.length > 0) {
          setLiveItems(itemsFromFeed);
          return;
        }
        const courseLive = await fetchRwaGet(
          `live_upcoming_course_classv2?courseid=${encodeURIComponent(courseId)}&start=-1`
        ).catch(() => null);
        const list: RwaItem[] = [];
        if (Array.isArray(courseLive?.live)) {
          for (const raw of courseLive.live) {
            const st = String(raw?.status || '').toLowerCase();
            list.push({
              ...raw,
              status:
                st === 'live'
                  ? 'live'
                  : st === 'upcoming' || st === 'scheduled'
                  ? 'upcoming'
                  : 'completed',
              dateLabel: raw?.date_and_time || '',
              _fromHub: true,
            });
          }
        }
        if (Array.isArray(courseLive?.upcoming)) {
          for (const raw of courseLive.upcoming) {
            const st = String(raw?.status || '').toLowerCase();
            list.push({
              ...raw,
              status: st === 'live' ? 'live' : 'upcoming',
              dateLabel: raw?.date_and_time || '',
              _fromHub: true,
            });
          }
        }
        setLiveItems(list);
      })
      .catch(() => setLiveItems([]))
      .finally(() => setLiveLoading(false));
  }, [activeTab, courseId, fetchRwaGet, rwaToken]);

  const handleOpenSubject = async (sub: RwaSubject) => {
    const seq = ++reqSeq.current;
    setSelectedSubject(sub);
    setLevel('topics');
    setBreadcrumbs([{ id: sub.subjectid, title: sub.subject_name, level: 'topics' }]);
    setLoading(true);
    try {
      const data = await fetchRwaGet(
        `alltopicfrmlivecourseclass?courseid=${encodeURIComponent(courseId)}&subjectid=${encodeURIComponent(sub.subjectid)}&start=-3`
      );
      if (reqSeq.current !== seq) return;
      const sorted = Array.isArray(data)
        ? [...data].sort(
            (a: RwaTopic, b: RwaTopic) =>
              Number(a.sortingparam || 0) - Number(b.sortingparam || 0)
          )
        : [];
      setTopics(sorted);
    } catch {
      if (reqSeq.current !== seq) return;
      setTopics([]);
    } finally {
      if (reqSeq.current === seq) setLoading(false);
    }
  };

  const handleOpenTopic = async (topic: RwaTopic) => {
    if (!selectedSubject) return;
    const seq = ++reqSeq.current;
    setLevel('items');
    setContentFilter('all');
    setBreadcrumbs([
      { id: selectedSubject.subjectid, title: selectedSubject.subject_name, level: 'topics' },
      { id: topic.topicid, title: topic.topic_name, level: 'items' },
    ]);
    setLoading(true);
    try {
      const raw = await fetchRwaGet(
        `livecourseclassbycoursesubtopconceptapiv3?courseid=${encodeURIComponent(courseId)}&subjectid=${encodeURIComponent(selectedSubject.subjectid)}&topicid=${encodeURIComponent(topic.topicid)}&conceptid=&start=-1`
      );
      if (reqSeq.current !== seq) return;
      const sorted: RwaItem[] = Array.isArray(raw)
        ? [...raw].sort(
            (a: { sortingparam?: number | string }, b: { sortingparam?: number | string }) =>
              Number(a.sortingparam || 0) - Number(b.sortingparam || 0)
          )
        : [];

      const expanded: RwaItem[] = [];
      for (const entry of sorted) {
        const matType = (entry.material_type || '').toUpperCase();
        if (matType === 'VIDEO') {
          expanded.push({ ...entry, _cat: 'lectures' });
          const pdf1 = await decryptRwaUrl(entry.pdf_link);
          const pdf2 = await decryptRwaUrl(entry.pdf_link2);
          const hasCount = Number(entry.pdf_count || 0) > 0;
          if (pdf1 || hasCount) {
            expanded.push({
              ...entry,
              id: `${entry.id}_pdf1`,
              video_id: entry.id,
              title: pdf2
                ? `${entry.Title || entry.title} (PDF 1)`
                : `${entry.Title || entry.title} (Class PDF)`,
              duration: null,
              _cat: 'classpdf',
              _pdfUrlClean: pdf1,
              _pdfUrlEnc: entry.pdf_link || '',
              _pdfSlot: 1,
            });
          }
          if (pdf2) {
            expanded.push({
              ...entry,
              id: `${entry.id}_pdf2`,
              video_id: entry.id,
              title: pdf1
                ? `${entry.Title || entry.title} (PDF 2)`
                : `${entry.Title || entry.title} (Class PDF)`,
              duration: null,
              _cat: 'classpdf',
              _pdfUrlClean: pdf2,
              _pdfUrlEnc: entry.pdf_link2 || '',
              _pdfSlot: 2,
            });
          }
        } else if (matType === 'PDF') {
          const clean = await decryptRwaUrl(
            entry.file_url || entry.url || entry.pdf_link2 || entry.pdf_link
          );
          expanded.push({
            ...entry,
            duration: null,
            _cat: 'notes',
            _pdfUrlClean: clean,
            _pdfUrlEnc: entry.file_url || entry.url || entry.pdf_link2 || entry.pdf_link,
          });
        } else {
          expanded.push({ ...entry, _cat: 'lectures' });
        }
      }
      setItems(expanded);
    } catch {
      if (reqSeq.current !== seq) return;
      setItems([]);
    } finally {
      if (reqSeq.current === seq) setLoading(false);
    }
  };

  const handleBreadcrumbClick = (idx: number) => {
    if (idx < 0) {
      setLevel('subjects');
      setBreadcrumbs([]);
      return;
    }
    const target = breadcrumbs[idx];
    if (!target) return;
    if (target.level === 'topics') {
      setLevel('topics');
      setBreadcrumbs(breadcrumbs.slice(0, 1));
    }
  };

  const launchPlayer = (
    streamUrl: string,
    title: string,
    vid: string,
    qualities?: RwaQuality[],
    thumb?: string,
    isLiveStream = false
  ) => {
    let playerUrl = '';
    if (streamUrl.includes('youtube.com') || streamUrl.includes('youtu.be')) {
      playerUrl = `/rwa/player?yt=${encodeURIComponent(streamUrl)}&title=${encodeURIComponent(title)}`;
    } else {
      const proxied =
        streamUrl.includes('.m3u8') ||
        streamUrl.includes('classx.co.in') ||
        streamUrl.includes('rojgarwithankit.co.in')
          ? `/api/proxy/video?url=${encodeURIComponent(streamUrl)}`
          : streamUrl;

      let qKey = '';
      if (qualities && qualities.length > 0) {
        qKey = `rwa_q_${vid}_${Date.now()}`;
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
      }${isLiveStream ? '&live=1' : ''}`;
    }

    recordStudyHistory({
      type: 'lecture',
      contentId: String(vid),
      title,
      meta: {
        route: playerUrl,
        courseId,
        batchTitle,
        thumbnail: thumb || batchThumb,
      },
    });

    navigate(playerUrl);
  };

  const openPdf = (title: string, url: string, contentId: string, isDpp = false) => {
    recordStudyHistory({
      type: isDpp ? 'dpp-pdf' : 'note',
      contentId,
      title,
      url,
      meta: {
        courseId,
        batchTitle,
      },
    });
    setPdfModal({ title, url });
  };

  const handleOpenItem = async (item: RwaItem) => {
    const title = item.Title || item.title || 'Study Content';
    const isPdf = item._cat === 'classpdf' || item._cat === 'notes';

    if (isPdf) {
      let pdfUrl = item._pdfUrlClean || (await decryptRwaUrl(item._pdfUrlEnc));
      if (!pdfUrl && (item.video_id || item.id)) {
        setBusyId(item.id);
        try {
          const vid = String(item.video_id || item.id).replace(/_pdf[12]$/, '');
          const headers: Record<string, string> = {};
          const tok = getRwaToken();
          if (tok) headers.Authorization = `Bearer ${tok}`;
          const res = await fetch(
            `/api/rwa/details?course_id=${encodeURIComponent(courseId)}&video_id=${encodeURIComponent(vid)}`,
            { headers }
          );
          const json = await res.json();
          if (json?.data) {
            const rawPdf =
              item._pdfSlot === 2
                ? json.data.pdf2 || json.data.pdfs?.[1]?.url || json.data.pdf1 || json.data.pdfs?.[0]?.url
                : json.data.pdf1 || json.data.pdfs?.[0]?.url || json.data.pdf2;
            pdfUrl = await decryptRwaUrl(rawPdf);
          }
        } catch {
          // Ignore
        } finally {
          setBusyId(null);
        }
      }
      if (pdfUrl && pdfUrl.startsWith('http')) {
        openPdf(title, pdfUrl, String(item.id), /dpp/i.test(title));
      } else {
        showToast('PDF document not available for this item.', 'error');
      }
      return;
    }

    // Video lecture or live/upcoming class
    setBusyId(String(item.id));
    try {
      const ytFlag = item.ytFlag == 1 || item.ytFlagWeb == 1 ? 1 : 0;
      if (ytFlag === 1) {
        const ytCandidate = await decryptRwaUrl(
          String(item.video_id || item.file_link || item.url || '')
        );
        if (ytCandidate) {
          const ytUrl = ytCandidate.startsWith('http')
            ? ytCandidate
            : `https://www.youtube.com/watch?v=${ytCandidate}`;
          launchPlayer(
            ytUrl,
            title,
            String(item.id),
            undefined,
            item.thumbnailUrl || item.thumbnail,
            item.status === 'live'
          );
          return;
        }
      }

      const isLiveCandidate =
        Boolean(item._fromHub) ||
        Number(item.is_live) === 1 ||
        item.status === 'live' ||
        item.status === 'upcoming' ||
        item.status === 'completed';

      if (isLiveCandidate) {
        const headers: Record<string, string> = {};
        const tok = getRwaToken();
        if (tok) headers['x-rwa-token'] = tok;
        const targetCourse = (item.courseId || courseId).split('-')[0];
        const res = await fetch(
          `/api/rwa/hub?action=live_access&id=${encodeURIComponent(String(item.id))}&courseId=${encodeURIComponent(targetCourse)}`,
          { headers, cache: 'no-store' }
        );
        const data = await res.json().catch(() => null);

        if (res.status === 409 || data?.error?.code === 'LIVE_NOT_STARTED') {
          showToast(
            data?.error?.message ||
              (item.dateLabel || item.date_and_time
                ? `Class starts at ${item.dateLabel || item.date_and_time}`
                : 'This class has not started yet.'),
            'info'
          );
          return;
        }

        const url =
          data?.url ||
          data?.directUrl ||
          data?.video?.url ||
          data?.streamUrl ||
          data?.hlsUrl ||
          (data?.video?.youtubeId
            ? `https://www.youtube.com/watch?v=${data.video.youtubeId}`
            : '');
        if (url) {
          const liveFlag = item.status === 'live' || data?.kind === 'live';
          launchPlayer(
            url,
            title,
            String(item.id),
            data?.qualities,
            item.thumbnailUrl || item.thumbnail,
            liveFlag
          );
          return;
        }
      }

      const vid = String(item.video_id || item.id);
      const headers: Record<string, string> = {};
      const tok = getRwaToken();
      if (tok) headers.Authorization = `Bearer ${tok}`;
      const isLiveParam = item.is_live == 1 || item.status === 'live' ? '&is_live=1' : '';
      const res = await fetch(
        `/api/rwa/details?course_id=${encodeURIComponent(courseId)}&video_id=${encodeURIComponent(vid)}&ytflag=${ytFlag}${isLiveParam}`,
        { headers }
      );
      const json = await res.json();

      if (res.status === 401 || json?.code === 'TOKEN_EXPIRED') {
        clearRwaSession();
        showToast('Session expired. Sync RWA account or use free demo lessons.', 'error');
        return;
      }

      const qualities: RwaQuality[] = Array.isArray(json?.data?.qualities)
        ? json.data.qualities
        : [];
      const directUrl: string =
        json?.data?.directUrl || qualities[0]?.url || '';
      const pdf1 = await decryptRwaUrl(json?.data?.pdf1 || json?.data?.pdfs?.[0]?.url);
      const pdf2 = await decryptRwaUrl(json?.data?.pdf2 || json?.data?.pdfs?.[1]?.url);

      if (json?.code === 'PDF_AVAILABLE' && (pdf1 || pdf2)) {
        showToast(json?.message || 'Opening available class notes PDF', 'info');
        openPdf(title, (pdf1 || pdf2)!, `${vid}_pdf`);
        return;
      }

      if (directUrl) {
        launchPlayer(
          directUrl,
          json?.data?.title || title,
          vid,
          qualities,
          json?.data?.thumbnail || item.thumbnailUrl || item.thumbnail,
          item.status === 'live'
        );
      } else if (pdf1 || pdf2) {
        openPdf(title, (pdf1 || pdf2)!, `${vid}_pdf`);
      } else {
        showToast(json?.message || 'Video stream is locked or unavailable.', 'error');
      }
    } catch {
      showToast('Failed to load video stream.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const filteredItems = items.filter((item) => {
    if (contentFilter === 'lectures') return item._cat === 'lectures';
    if (contentFilter === 'notes') return item._cat === 'classpdf' || item._cat === 'notes';
    return true;
  });

  const lecturesOnly = filteredItems.filter((i) => i._cat === 'lectures');
  const notesOnly = filteredItems.filter((i) => i._cat !== 'lectures');

  const renderSkeletonGrid = () => (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
      {Array.from({ length: 6 }).map((_, idx) => (
        <div key={idx} className="overflow-hidden rounded-xl border bg-background p-4 divshadow">
          <div className="skeleton-shimmer aspect-video w-full rounded-lg" />
          <div className="mt-3 space-y-2">
            <div className="skeleton-shimmer h-4 w-4/5 rounded" />
            <div className="skeleton-shimmer h-9 w-full rounded" />
          </div>
        </div>
      ))}
    </div>
  );

  return (
    <div className="min-w-0 w-full max-w-full overflow-x-hidden px-3 py-5 sm:p-5">
      {/* Purple Geometric Course Header Banner */}
      <div className="rounded-[20px_20px_0_0] border bg-background">
        <div className="overflow-hidden rounded-[20px_20px_0_0]">
          <div className="container mx-auto bg-[url('/assets/img/descriptionHeader.svg')] bg-cover bg-center bg-no-repeat px-4 py-6">
            <h1 className="p-2 text-xl font-bold text-white sm:text-2xl">
              {batchTitle}
            </h1>
          </div>
        </div>

        {/* Underline Tabs */}
        <div className="divshadow flex min-w-0 w-full items-center px-0">
          <div className="mx-3 flex min-w-0 max-w-full gap-5 overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={() => setActiveTab('content')}
              className={`w-auto cursor-pointer whitespace-nowrap border-b-4 px-1 py-3 text-xs font-medium transition-all ${
                activeTab === 'content'
                  ? 'rounded border-[#7567ee] text-[#5a4bda] dark:border-[#3dc280] dark:text-[#29ff94]'
                  : 'border-transparent text-foreground hover:text-[#7567ee] dark:hover:text-[#29ff94]'
              }`}
            >
              📚 Subjects &amp; Lectures
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('extras')}
              className={`w-auto cursor-pointer whitespace-nowrap border-b-4 px-1 py-3 text-xs font-medium transition-all ${
                activeTab === 'extras'
                  ? 'rounded border-[#7567ee] text-[#5a4bda] dark:border-[#3dc280] dark:text-[#29ff94]'
                  : 'border-transparent text-foreground hover:text-[#7567ee] dark:hover:text-[#29ff94]'
              }`}
            >
              🎁 Demo &amp; Extras
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('live')}
              className={`w-auto cursor-pointer whitespace-nowrap border-b-4 px-1 py-3 text-xs font-medium transition-all ${
                activeTab === 'live'
                  ? 'rounded border-[#7567ee] text-[#5a4bda] dark:border-[#3dc280] dark:text-[#29ff94]'
                  : 'border-transparent text-foreground hover:text-[#7567ee] dark:hover:text-[#29ff94]'
              }`}
            >
              🔴 Live Classes
            </button>
          </div>
        </div>
      </div>

      {/* Main Tab Body */}
      <div className="container mx-auto min-w-0 max-w-full px-0 py-6">
        {activeTab === 'content' && (
          <>
            {breadcrumbs.length > 0 && (
              <div className="mb-4 flex flex-wrap items-center gap-1.5 text-sm">
                <button
                  type="button"
                  onClick={() => handleBreadcrumbClick(-1)}
                  className="cursor-pointer text-[#5a4bda] hover:underline dark:text-[#29ff94]"
                >
                  Subjects
                </button>
                {breadcrumbs.map((crumb, idx) => (
                  <div key={`${crumb.id}-${idx}`} className="flex items-center gap-1.5">
                    <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
                    <button
                      type="button"
                      onClick={() => handleBreadcrumbClick(idx)}
                      className={
                        idx === breadcrumbs.length - 1
                          ? 'font-semibold text-foreground'
                          : 'cursor-pointer text-[#5a4bda] hover:underline dark:text-[#29ff94]'
                      }
                    >
                      {crumb.title}
                    </button>
                  </div>
                ))}
              </div>
            )}

            {loading ? (
              renderSkeletonGrid()
            ) : level === 'subjects' ? (
              subjects.length > 0 ? (
                <section className="divshadow rounded-xl border bg-background p-4 sm:p-6">
                  <h2 className="mb-4 text-lg font-semibold text-foreground sm:text-xl">
                    Subjects
                  </h2>
                  <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-6 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
                    {subjects.map((sub) => (
                      <div
                        key={sub.subjectid}
                        onClick={() => void handleOpenSubject(sub)}
                        className="divshadow flex min-w-0 w-full cursor-pointer items-center gap-3 overflow-hidden rounded-lg border bg-background p-3 transition-shadow hover:shadow-md sm:p-4"
                      >
                        <div className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-md bg-[#7567ee]/10 text-[#5a4bda] dark:bg-[#3dc280]/10 dark:text-[#29ff94]">
                          {sub.subject_logo ? (
                            <img
                              src={sub.subject_logo}
                              alt={sub.subject_name}
                              referrerPolicy="no-referrer"
                              className="h-10 w-10 rounded-md object-contain"
                              onError={(e) => {
                                e.currentTarget.style.display = 'none';
                              }}
                            />
                          ) : (
                            <FolderOpen className="h-5 w-5" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="block w-full truncate text-sm font-semibold text-foreground sm:text-base">
                            {sub.subject_name}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {sub.topic_count ? `${sub.topic_count} Chapters` : 'View Chapters'}
                          </p>
                        </div>
                        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                      </div>
                    ))}
                  </div>
                </section>
              ) : (
                <div className="divshadow rounded-xl border bg-background p-8 text-center">
                  <p className="text-sm text-muted-foreground">
                    No subjects available in this section. Check Demo &amp; Extras tab!
                  </p>
                </div>
              )
            ) : level === 'topics' ? (
              topics.length > 0 ? (
                <section className="divshadow rounded-xl border bg-background p-4 sm:p-6">
                  <h2 className="mb-4 text-lg font-semibold text-foreground sm:text-xl">
                    Chapters
                  </h2>
                  <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-6 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
                    {topics.map((topic) => (
                      <div
                        key={topic.topicid}
                        onClick={() => void handleOpenTopic(topic)}
                        className="divshadow flex min-w-0 w-full cursor-pointer items-center gap-3 overflow-hidden rounded-lg border bg-background p-3 transition-shadow hover:shadow-md sm:p-4"
                      >
                        <div className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-md bg-[#7567ee]/10 text-[#5a4bda] dark:bg-[#3dc280]/10 dark:text-[#29ff94]">
                          {topic.topic_logo ? (
                            <img
                              src={topic.topic_logo}
                              alt={topic.topic_name}
                              referrerPolicy="no-referrer"
                              className="h-10 w-10 rounded-md object-contain"
                            />
                          ) : (
                            <FolderOpen className="h-5 w-5" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="block w-full truncate text-sm font-semibold text-foreground sm:text-base">
                            {topic.topic_name}
                          </p>
                          <p className="text-xs text-muted-foreground">Open content</p>
                        </div>
                        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                      </div>
                    ))}
                  </div>
                </section>
              ) : (
                <div className="divshadow rounded-xl border bg-background p-8 text-center">
                  <p className="text-sm text-muted-foreground">No chapters found.</p>
                </div>
              )
            ) : (
              <div className="space-y-6">
                <div className="flex flex-wrap items-center gap-2">
                  {(['all', 'lectures', 'notes'] as const).map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setContentFilter(tab)}
                      className={`cursor-pointer rounded-lg px-4 py-2 text-xs font-semibold transition ${
                        contentFilter === tab
                          ? 'bg-[#5a4bda] text-white dark:bg-[#29ff94] dark:text-black'
                          : 'border bg-background text-foreground hover:bg-muted'
                      }`}
                    >
                      {tab === 'all'
                        ? `All (${items.length})`
                        : tab === 'lectures'
                        ? `Lectures (${items.filter((i) => i._cat === 'lectures').length})`
                        : `Notes & PDFs (${items.filter((i) => i._cat !== 'lectures').length})`}
                    </button>
                  ))}
                </div>

                {lecturesOnly.length > 0 && (
                  <section className="divshadow rounded-xl border bg-background p-4 sm:p-6">
                    <h2 className="mb-4 text-lg font-semibold text-foreground">
                      Lectures
                    </h2>
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                      {lecturesOnly.map((item) => {
                        const title = item.Title || item.title || 'Lecture';
                        const dur = formatDuration(item.duration);
                        const thumb = item.thumbnailUrl || item.thumbnail || batchThumb;
                        return (
                          <article
                            key={item.id}
                            className="divshadow overflow-hidden rounded-xl border bg-background transition hover:shadow-md"
                          >
                            <div
                              onClick={() => void handleOpenItem(item)}
                              className="relative aspect-video w-full cursor-pointer overflow-hidden bg-muted/30"
                            >
                              <img
                                src={thumb}
                                alt={title}
                                referrerPolicy="no-referrer"
                                className="h-full w-full object-contain"
                                onError={(e) => {
                                  e.currentTarget.src = '/assets/aistudio/gb-study-icon_5c58945d.png';
                                }}
                              />
                              <div className="absolute inset-0 grid place-items-center">
                                <div className="grid h-12 w-12 place-items-center rounded-full bg-black/65 text-white backdrop-blur-sm">
                                  <Play className="h-6 w-6 fill-current" />
                                </div>
                              </div>
                            </div>
                            <div className="p-4">
                              <h3 className="line-clamp-2 text-sm font-semibold text-foreground sm:text-base">
                                {title}
                              </h3>
                              {dur && (
                                <p className="mt-2 flex items-center gap-1 text-xs text-muted-foreground">
                                  <Clock3 className="h-3.5 w-3.5" />
                                  <span>{dur}</span>
                                </p>
                              )}
                              <button
                                type="button"
                                disabled={busyId === item.id}
                                onClick={() => void handleOpenItem(item)}
                                className="mt-4 inline-flex h-10 w-full cursor-pointer items-center justify-center rounded-md bg-green-400 px-4 py-2 text-sm font-medium text-white transition hover:bg-green-600 disabled:opacity-60"
                              >
                                <Play className="mr-2 h-4 w-4" />
                                {busyId === item.id ? 'Loading...' : 'Watch'}
                              </button>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  </section>
                )}

                {notesOnly.length > 0 && (
                  <section className="divshadow rounded-xl border bg-background p-4 sm:p-6">
                    <h2 className="mb-4 text-lg font-semibold text-foreground">
                      Notes &amp; PDFs
                    </h2>
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                      {notesOnly.map((item) => {
                        const title = item.Title || item.title || 'Study Note';
                        return (
                          <article
                            key={item.id}
                            className="divshadow group overflow-hidden rounded-xl border bg-background p-4 transition hover:-translate-y-0.5 hover:shadow-md"
                          >
                            <div className="flex items-start gap-3">
                              <div className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-[#7567ee]/10 text-[#5a4bda] dark:bg-[#3dc280]/10 dark:text-[#29ff94]">
                                <FileText className="h-6 w-6" />
                              </div>
                              <div className="min-w-0 flex-1">
                                <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                                  {item._cat === 'classpdf' ? 'Class PDF' : 'Study Note'}
                                </p>
                                <h3 className="mt-1 line-clamp-2 text-sm font-semibold text-foreground sm:text-base">
                                  {title}
                                </h3>
                              </div>
                            </div>
                            <button
                              type="button"
                              disabled={busyId === item.id}
                              onClick={() => void handleOpenItem(item)}
                              className="mt-4 flex w-full cursor-pointer items-center justify-between rounded-lg border bg-foreground/[0.03] px-3 py-2.5 text-sm font-medium text-foreground transition hover:bg-foreground/[0.07] disabled:opacity-60"
                            >
                              <span>
                                {busyId === item.id ? 'Opening...' : 'Open Notes'}
                              </span>
                              <ChevronRight className="h-4 w-4 text-muted-foreground transition group-hover:translate-x-0.5" />
                            </button>
                          </article>
                        );
                      })}
                    </div>
                  </section>
                )}

                {filteredItems.length === 0 && (
                  <div className="divshadow rounded-xl border bg-background p-8 text-center">
                    <p className="text-sm text-muted-foreground">
                      No content available here.
                    </p>
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {activeTab === 'extras' && (
          <div className="space-y-6">
            {extrasLoading ? (
              renderSkeletonGrid()
            ) : (
              <>
                {extras?.demoLessons && extras.demoLessons.length > 0 && (
                  <section className="divshadow rounded-xl border bg-background p-4 sm:p-6">
                    <h2 className="mb-4 text-lg font-semibold text-foreground">
                      Demo Lectures
                    </h2>
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                      {extras.demoLessons.map((lesson) => (
                        <article
                          key={lesson.id}
                          className="divshadow overflow-hidden rounded-xl border bg-background transition hover:shadow-md"
                        >
                          <div
                            onClick={() =>
                              void handleOpenItem({
                                id: lesson.id,
                                title: lesson.title,
                                thumbnailUrl: lesson.thumbnailUrl,
                              })
                            }
                            className="relative aspect-video w-full cursor-pointer overflow-hidden bg-muted/30"
                          >
                            <img
                              src={lesson.thumbnailUrl || batchThumb}
                              alt={lesson.title}
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-contain"
                            />
                            <div className="absolute inset-0 grid place-items-center">
                              <div className="grid h-12 w-12 place-items-center rounded-full bg-black/65 text-white backdrop-blur-sm">
                                <Play className="h-6 w-6 fill-current" />
                              </div>
                            </div>
                          </div>
                          <div className="p-4">
                            <h3 className="line-clamp-2 text-sm font-semibold text-foreground sm:text-base">
                              {lesson.title}
                            </h3>
                            <div className="mt-4 flex gap-2">
                              <button
                                type="button"
                                disabled={busyId === lesson.id}
                                onClick={() =>
                                  void handleOpenItem({
                                    id: lesson.id,
                                    title: lesson.title,
                                    thumbnailUrl: lesson.thumbnailUrl,
                                  })
                                }
                                className="inline-flex h-10 flex-1 cursor-pointer items-center justify-center rounded-md bg-green-400 px-4 py-2 text-sm font-medium text-white transition hover:bg-green-600"
                              >
                                <Play className="mr-2 h-4 w-4" />
                                Watch
                              </button>
                              {Number(lesson.pdfCount || 0) > 0 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleOpenItem({
                                      id: `${lesson.id}_pdf1`,
                                      video_id: lesson.id,
                                      title: `${lesson.title} (Notes)`,
                                      _cat: 'classpdf',
                                      _pdfSlot: 1,
                                    })
                                  }
                                  className="inline-flex h-10 cursor-pointer items-center justify-center rounded-md border px-3 text-sm font-medium hover:bg-muted"
                                >
                                  <FileText className="mr-1.5 h-4 w-4" />
                                  PDF
                                </button>
                              )}
                            </div>
                          </div>
                        </article>
                      ))}
                    </div>
                  </section>
                )}

                {((extras?.pdfs && extras.pdfs.length > 0) ||
                  (extras?.notes && extras.notes.length > 0)) && (
                  <section className="divshadow rounded-xl border bg-background p-4 sm:p-6">
                    <h2 className="mb-4 text-lg font-semibold text-foreground">
                      Notes &amp; PDFs
                    </h2>
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                      {[...(extras.pdfs || []), ...(extras.notes || [])].map(
                        (doc, idx) => {
                          const docUrl = normalizeRwaUrl(doc.url || doc.pdfUrl);
                          return (
                            <article
                              key={doc.id || idx}
                              className="divshadow group overflow-hidden rounded-xl border bg-background p-4 transition hover:-translate-y-0.5 hover:shadow-md"
                            >
                              <div className="flex items-start gap-3">
                                <div className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-[#7567ee]/10 text-[#5a4bda] dark:bg-[#3dc280]/10 dark:text-[#29ff94]">
                                  <FileText className="h-6 w-6" />
                                </div>
                                <div className="min-w-0 flex-1">
                                  <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                                    Study Note
                                  </p>
                                  <h3 className="mt-1 line-clamp-2 text-sm font-semibold text-foreground sm:text-base">
                                    {doc.title}
                                  </h3>
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  if (docUrl) {
                                    openPdf(doc.title, docUrl, String(doc.id || idx));
                                  } else {
                                    showToast('PDF link unavailable.', 'error');
                                  }
                                }}
                                className="mt-4 flex w-full cursor-pointer items-center justify-between rounded-lg border bg-foreground/[0.03] px-3 py-2.5 text-sm font-medium text-foreground transition hover:bg-foreground/[0.07]"
                              >
                                <span>Open Notes</span>
                                <ChevronRight className="h-4 w-4 text-muted-foreground transition group-hover:translate-x-0.5" />
                              </button>
                            </article>
                          );
                        }
                      )}
                    </div>
                  </section>
                )}

                {extras?.testSeries && extras.testSeries.length > 0 && (
                  <section className="divshadow rounded-xl border bg-background p-4 sm:p-6">
                    <h2 className="mb-4 text-lg font-semibold text-foreground">
                      Test Series
                    </h2>
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                      {extras.testSeries.map((test) => (
                        <article
                          key={test.id}
                          className="overflow-hidden rounded-2xl border border-[#1693FA]/20 bg-background p-4 shadow-sm transition-shadow hover:shadow-md"
                        >
                          <div className="mb-4 flex gap-4">
                            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-[#1693FA]/10 bg-[#1693FA]/10">
                              <ClipboardCheck className="h-6 w-6 text-[#1693FA]" />
                            </div>
                            <div className="min-w-0 flex-1">
                              <h3 className="line-clamp-2 pt-1 text-base font-bold leading-tight text-foreground">
                                {test.title}
                              </h3>
                            </div>
                          </div>
                          <div className="mb-4 h-px bg-border" />
                          <button
                            type="button"
                            onClick={() =>
                              navigate(`/rwa/test/${encodeURIComponent(test.id)}`)
                            }
                            className="h-11 w-full cursor-pointer rounded-xl bg-[#1693FA] px-6 font-bold text-white shadow-lg shadow-[#1693FA]/20 hover:bg-[#1687e8]"
                          >
                            Start Test
                          </button>
                        </article>
                      ))}
                    </div>
                  </section>
                )}

                {!extras?.demoLessons?.length &&
                  !extras?.pdfs?.length &&
                  !extras?.notes?.length &&
                  !extras?.testSeries?.length && (
                    <div className="divshadow rounded-xl border bg-background p-8 text-center">
                      <p className="text-sm text-muted-foreground">
                        No extra demo materials available for this batch.
                      </p>
                    </div>
                  )}
              </>
            )}
          </div>
        )}

        {activeTab === 'live' && (
          <div>
            {liveLoading ? (
              renderSkeletonGrid()
            ) : liveItems.length > 0 ? (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                {liveItems.map((item, idx) => {
                  const status =
                    item.status || (Number(item.is_live) === 1 ? 'live' : 'upcoming');
                  const isLive = status === 'live';
                  const isUpcoming = status === 'upcoming';
                  const title = item.Title || item.title || 'Live Class';
                  const thumb = item.thumbnailUrl || item.thumbnail || batchThumb;
                  const scheduleLabel = item.dateLabel || item.date_and_time || '';
                  return (
                    <article
                      key={`${item.id}-${idx}`}
                      className="divshadow flex flex-col overflow-hidden rounded-xl border bg-background transition hover:shadow-md"
                    >
                      <div
                        onClick={() => void handleOpenItem(item)}
                        className="relative aspect-video cursor-pointer overflow-hidden bg-muted/30"
                      >
                        <img
                          src={thumb}
                          alt={title}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-contain"
                          onError={(e) => {
                            e.currentTarget.src = '/assets/aistudio/gb-study-icon_5c58945d.png';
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
                        <h3 className="line-clamp-2 text-sm font-semibold text-foreground sm:text-base">
                          {title}
                        </h3>
                        {scheduleLabel && (
                          <p className="mt-2 flex items-center gap-1 text-xs text-muted-foreground">
                            <Clock3 className="h-3.5 w-3.5 shrink-0" />
                            <span>{scheduleLabel}</span>
                          </p>
                        )}
                        <button
                          type="button"
                          disabled={busyId === String(item.id)}
                          onClick={() => void handleOpenItem(item)}
                          className={`mt-auto inline-flex h-10 w-full cursor-pointer items-center justify-center rounded-md px-4 py-2 text-sm font-medium text-white transition disabled:opacity-60 ${
                            isLive
                              ? 'bg-red-600 hover:bg-red-700'
                              : isUpcoming
                              ? 'bg-amber-500 hover:bg-amber-600'
                              : 'bg-green-400 hover:bg-green-600 dark:bg-green-500'
                          }`}
                          style={{ marginTop: '1rem' }}
                        >
                          {isLive ? (
                            <Radio className="mr-2 h-4 w-4" />
                          ) : (
                            <Play className="mr-2 h-4 w-4" />
                          )}
                          {busyId === String(item.id)
                            ? 'Loading...'
                            : isLive
                            ? 'Watch Live'
                            : isUpcoming
                            ? 'Class Schedule'
                            : 'Watch Recording'}
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            ) : (
              <div className="divshadow rounded-xl border bg-background p-8 text-center">
                <p className="text-sm text-muted-foreground">
                  No live or upcoming classes right now.
                </p>
              </div>
            )}
          </div>
        )}
      </div>

      {/* In-app PDF Viewer Modal */}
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
