import React, { useCallback, useEffect, useRef, useState } from 'react';
import Hls from 'hls.js';
import {
  ArrowLeft,
  Check,
  Maximize,
  Minimize,
  MoreVertical,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Settings,
  Sliders,
  Volume2,
  VolumeX,
  Gauge,
} from 'lucide-react';
import type { RwaQuality } from '../types/rwa';

interface PlayerQualityOption {
  id: string;
  label: string;
  hlsLevel?: number;
  url?: string;
}

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '00:00';
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function PlayerPage() {
  const params = new URLSearchParams(window.location.search);
  const initialUrl = params.get('url') || '';
  const ytParam = params.get('yt') || '';
  const title = params.get('title') || 'GB STUDY Lecture';
  const qKey = params.get('qkey') || '';
  const isLiveParam = params.get('live') === '1';

  const [presetQualities] = useState<RwaQuality[]>(() => {
    if (!qKey) return [];
    try {
      const raw = sessionStorage.getItem(qKey);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  const [activeSrc, setActiveSrc] = useState(initialUrl);
  const [reloadCounter, setReloadCounter] = useState(0);

  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const settingsRef = useRef<HTMLDivElement>(null);
  const moreRef = useRef<HTMLDivElement>(null);
  const hideTimerRef = useRef<number | null>(null);
  const lastVolRef = useRef(1);

  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(true);
  const [buffering, setBuffering] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isLiveStream, setIsLiveStream] = useState(isLiveParam);
  const [bufferedEnd, setBufferedEnd] = useState(0);
  const [volume, setVolume] = useState(1);
  const [speed, setSpeed] = useState(1);
  const [fullscreen, setFullscreen] = useState(false);

  const [controlsVisible, setControlsVisible] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsView, setSettingsView] = useState<'main' | 'speed' | 'quality'>('main');
  const [moreOpen, setMoreOpen] = useState(false);

  const [qualities, setQualities] = useState<PlayerQualityOption[]>([]);
  const [selectedQuality, setSelectedQuality] = useState<string>('auto');

  const showControlsTemporarily = useCallback(() => {
    setControlsVisible(true);
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
    }
    hideTimerRef.current = window.setTimeout(() => {
      if (!settingsOpen && !moreOpen) {
        setControlsVisible(false);
      }
    }, 3000);
  }, [moreOpen, settingsOpen]);

  useEffect(() => {
    const onFsChange = () => {
      setFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  useEffect(() => {
    const onDocDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (settingsRef.current && !settingsRef.current.contains(target)) {
        setSettingsOpen(false);
      }
      if (moreRef.current && !moreRef.current.contains(target)) {
        setMoreOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocDown);
    return () => document.removeEventListener('mousedown', onDocDown);
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || ytParam || !activeSrc) return;

    let cancelled = false;
    setLoading(true);
    setBuffering(false);
    setErrorMsg(null);
    setCurrentTime(0);
    setDuration(0);
    setBufferedEnd(0);

    const onPlay = () => setPlaying(true);
    const onPause = () => {
      setPlaying(false);
      setControlsVisible(true);
    };
    const onPlaying = () => {
      setLoading(false);
      setBuffering(false);
    };
    const onWaiting = () => setBuffering(true);
    const onTimeUpdate = () => setCurrentTime(video.currentTime || 0);
    const onMeta = () => {
      if (video.duration === Infinity) {
        setIsLiveStream(true);
      } else if (Number.isFinite(video.duration) && video.duration > 0) {
        setDuration(video.duration);
      }
    };
    const onRateChange = () => setSpeed(video.playbackRate || 1);

    video.addEventListener('play', onPlay);
    video.addEventListener('pause', onPause);
    video.addEventListener('playing', onPlaying);
    video.addEventListener('waiting', onWaiting);
    video.addEventListener('timeupdate', onTimeUpdate);
    video.addEventListener('loadedmetadata', onMeta);
    video.addEventListener('durationchange', onMeta);
    video.addEventListener('ratechange', onRateChange);

    const bufTimer = window.setInterval(() => {
      const b = video.buffered;
      const ct = video.currentTime;
      let end = ct;
      for (let i = 0; i < b.length; i += 1) {
        if (ct >= b.start(i) && ct <= b.end(i)) {
          end = b.end(i);
          break;
        }
      }
      setBufferedEnd(end);
    }, 500);

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    const isHls = activeSrc.includes('.m3u8');

    if (isHls && Hls.isSupported()) {
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: isLiveParam,
      });
      hlsRef.current = hls;
      hls.loadSource(activeSrc);
      hls.attachMedia(video);

      hls.on(Hls.Events.LEVEL_LOADED, (_evt, data) => {
        if (cancelled) return;
        if (data.details?.live) {
          setIsLiveStream(true);
        }
      });

      hls.on(Hls.Events.MANIFEST_PARSED, (_evt, data) => {
        if (cancelled) return;
        const levelOpts: PlayerQualityOption[] = data.levels
          .map((lvl, idx) => ({
            id: `hls-${idx}`,
            label: lvl.height ? `${lvl.height}p` : `Track ${idx + 1}`,
            hlsLevel: idx,
          }))
          .filter(
            (opt, idx, arr) =>
              arr.findIndex((o) => o.label === opt.label) === idx
          );

        if (levelOpts.length > 0) {
          setQualities(levelOpts);
        } else if (presetQualities.length > 0) {
          setQualities(
            presetQualities.map((q, idx) => ({
              id: `preset-${idx}`,
              label: q.quality,
              url: q.url,
            }))
          );
        }
        setLoading(false);
        void video.play().catch(() => {});
      });

      hls.on(Hls.Events.ERROR, (_evt, data) => {
        if (cancelled) return;
        if (data.fatal) {
          setLoading(false);
          setBuffering(false);
          setErrorMsg('Unable to load video stream. Try reloading.');
        }
      });
    } else {
      video.src = activeSrc;
      if (presetQualities.length > 0) {
        setQualities(
          presetQualities.map((q, idx) => ({
            id: `preset-${idx}`,
            label: q.quality,
            url: q.url,
          }))
        );
      }
      video.oncanplay = () => {
        if (!cancelled) {
          setLoading(false);
          void video.play().catch(() => {});
        }
      };
      video.onerror = () => {
        if (!cancelled) {
          setLoading(false);
          setErrorMsg('Unable to play this video source.');
        }
      };
    }

    return () => {
      cancelled = true;
      window.clearInterval(bufTimer);
      video.removeEventListener('play', onPlay);
      video.removeEventListener('pause', onPause);
      video.removeEventListener('playing', onPlaying);
      video.removeEventListener('waiting', onWaiting);
      video.removeEventListener('timeupdate', onTimeUpdate);
      video.removeEventListener('loadedmetadata', onMeta);
      video.removeEventListener('durationchange', onMeta);
      video.removeEventListener('ratechange', onRateChange);
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      video.pause();
      video.removeAttribute('src');
      video.load();
    };
  }, [activeSrc, isLiveParam, presetQualities, reloadCounter, ytParam]);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.volume = volume;
    }
  }, [volume]);

  const togglePlay = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      void v.play().catch(() => {});
    } else {
      v.pause();
    }
  }, []);

  const seekBy = useCallback(
    (delta: number) => {
      const v = videoRef.current;
      if (!v) return;
      const maxDur = duration > 0 ? duration : v.duration || 0;
      const next = Math.min(maxDur, Math.max(0, v.currentTime + delta));
      v.currentTime = next;
      setCurrentTime(next);
    },
    [duration]
  );

  const toggleMute = useCallback(() => {
    if (volume > 0) {
      lastVolRef.current = volume;
      setVolume(0);
    } else {
      setVolume(lastVolRef.current || 1);
    }
  }, [volume]);

  const toggleFullscreen = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    if (document.fullscreenElement === el) {
      void document.exitFullscreen().catch(() => {});
    } else {
      void el.requestFullscreen().catch(() => {});
    }
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && target.matches('input, textarea, select, button')) return;
      if (e.key === ' ') {
        e.preventDefault();
        togglePlay();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        seekBy(-10);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        seekBy(10);
      } else if (e.key.toLowerCase() === 'f') {
        e.preventDefault();
        toggleFullscreen();
      } else if (e.key.toLowerCase() === 'm') {
        e.preventDefault();
        toggleMute();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [seekBy, toggleFullscreen, toggleMute, togglePlay]);

  const handleSpeedChange = (nextSpeed: number) => {
    if (videoRef.current) {
      videoRef.current.playbackRate = nextSpeed;
      setSpeed(nextSpeed);
    }
    setSettingsView('main');
  };

  const handleQualityChange = (optId: string) => {
    setSelectedQuality(optId);
    if (optId === 'auto') {
      if (hlsRef.current) {
        hlsRef.current.currentLevel = -1;
      }
      setSettingsView('main');
      return;
    }

    const found = qualities.find((q) => q.id === optId);
    if (found?.hlsLevel !== undefined && hlsRef.current) {
      hlsRef.current.currentLevel = found.hlsLevel;
    } else if (found?.url) {
      setActiveSrc(found.url);
    }
    setSettingsView('main');
  };

  if (ytParam) {
    const ytMatch = ytParam.match(/(?:v=|youtu\.be\/)([a-zA-Z0-9_-]{6,})/);
    const embedSrc = ytMatch
      ? `https://www.youtube.com/embed/${ytMatch[1]}?autoplay=1`
      : ytParam;
    return (
      <div className="relative flex h-[100dvh] w-full flex-col bg-black text-white">
        <header className="flex items-center gap-3 bg-black/90 px-4 py-3">
          <button
            type="button"
            onClick={() => window.history.back()}
            className="rounded-full p-2 hover:bg-white/10"
            aria-label="Go back"
          >
            <ArrowLeft className="h-6 w-6" />
          </button>
          <span className="truncate text-sm font-semibold">{title}</span>
        </header>
        <iframe
          src={embedSrc}
          title={title}
          allowFullScreen
          allow="autoplay; encrypted-media"
          className="h-full w-full flex-1 border-0"
        />
      </div>
    );
  }

  const playedPct = duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;
  const bufferedPct =
    duration > 0 ? Math.min(100, Math.max(playedPct, (bufferedEnd / duration) * 100)) : 0;

  const activeQualityLabel =
    selectedQuality === 'auto'
      ? 'Auto'
      : qualities.find((q) => q.id === selectedQuality)?.label || 'Auto';

  return (
    <div
      ref={containerRef}
      onMouseMove={showControlsTemporarily}
      onPointerDown={showControlsTemporarily}
      style={{ touchAction: 'manipulation' }}
      className="relative h-[100dvh] min-h-[320px] w-full select-none overflow-hidden bg-black text-white"
    >
      <video
        ref={videoRef}
        playsInline
        preload="auto"
        className="absolute inset-0 h-full w-full bg-black object-contain object-center"
      />

      {(loading || buffering) && !errorMsg && (
        <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center bg-black/60">
          <div className="h-8 w-8 animate-spin rounded-full border-[5px] border-[#3f3f3f] border-r-[#777] border-t-[#dedede]" />
        </div>
      )}

      {errorMsg && (
        <div className="absolute inset-0 z-50 grid place-items-center bg-black px-5">
          <div className="max-w-md text-center">
            <p className="text-base font-semibold">Video unavailable</p>
            <p className="mt-2 text-sm text-white/55">{errorMsg}</p>
            <div className="mt-5 flex justify-center gap-2">
              <button
                type="button"
                onClick={() => window.history.back()}
                className="rounded-md bg-white/10 px-4 py-2 text-sm hover:bg-white/15"
              >
                Go back
              </button>
              <button
                type="button"
                onClick={() => {
                  setErrorMsg(null);
                  setReloadCounter((c) => c + 1);
                }}
                className="rounded-md bg-white px-4 py-2 text-sm font-semibold text-black"
              >
                Retry
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Overlay Controls */}
      <div
        className={`absolute inset-0 z-30 flex flex-col ${
          controlsVisible ? 'pointer-events-auto' : 'pointer-events-none'
        }`}
      >
        <header
          className={`flex items-center justify-between bg-gradient-to-b from-black/70 to-transparent p-4 pt-[max(16px,env(safe-area-inset-top))] transition-all duration-200 lg:p-6 ${
            controlsVisible ? 'translate-y-0 opacity-100' : '-translate-y-3 opacity-0'
          }`}
        >
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => window.history.back()}
              aria-label="Go back"
              className="cursor-pointer transition-transform hover:scale-105"
            >
              <ArrowLeft className="h-8 w-8" strokeWidth={1.5} />
            </button>
            <h1 className="truncate text-sm font-semibold text-white/95 sm:text-base">
              {title}
            </h1>
          </div>

          <div ref={moreRef} className="relative">
            <button
              type="button"
              aria-label="More options"
              onClick={() => {
                setMoreOpen((v) => !v);
                setSettingsOpen(false);
                setSettingsView('main');
              }}
              className="grid h-[35px] w-[35px] cursor-pointer place-items-center transition-transform hover:scale-105"
            >
              <MoreVertical className="h-7 w-7" />
            </button>

            {moreOpen && (
              <div className="nt-player-menu absolute right-0 top-12 z-50 w-[min(270px,calc(100vw-24px))] rounded-lg bg-[#23232a]/95 p-1.5 shadow-2xl backdrop-blur-md">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setMoreOpen(false);
                    setErrorMsg(null);
                    setReloadCounter((c) => c + 1);
                  }}
                  className="flex min-h-12 w-full cursor-pointer items-center gap-3 rounded-md px-3 py-2 text-left text-sm font-medium hover:bg-white/10"
                >
                  <RotateCw className="h-5 w-5" />
                  <span>Reload video</span>
                </button>
              </div>
            )}
          </div>
        </header>

        <button
          type="button"
          aria-label={playing ? 'Pause video' : 'Play video'}
          onClick={(e) => {
            e.stopPropagation();
            if (controlsVisible) {
              togglePlay();
            } else {
              showControlsTemporarily();
            }
          }}
          className="min-h-0 flex-1 cursor-pointer focus-visible:outline-none"
        />

        <footer
          className={`flex flex-col space-y-2 bg-gradient-to-t from-black/80 via-black/40 to-transparent transition-all duration-200 ${
            controlsVisible ? 'translate-y-0 opacity-100' : 'translate-y-3 opacity-0'
          }`}
        >
          <div className="mb-1 flex items-center gap-2 px-6 pb-1 text-sm font-semibold sm:text-base">
            {isLiveStream && (
              <span className="inline-flex items-center gap-1.5 rounded bg-red-600 px-2 py-0.5 text-xs font-bold tracking-wide text-white">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" />
                LIVE
              </span>
            )}
            {(!isLiveStream || (Number.isFinite(duration) && duration > 0)) && (
              <span className="flex items-center gap-1">
                <span>{formatTime(currentTime)}</span>
                <span className="text-[#b5bbc5]">/</span>
                <span className="text-[#b5bbc5]">{formatTime(duration)}</span>
              </span>
            )}
          </div>

          <div className="relative h-1 w-full">
            <input
              aria-label="Video progress"
              type="range"
              min={0}
              max={duration > 0 ? duration : 1}
              step={0.1}
              value={
                isLiveStream && (!Number.isFinite(duration) || duration <= 0)
                  ? 1
                  : Math.min(currentTime, duration > 0 ? duration : 1)
              }
              disabled={isLiveStream && (!Number.isFinite(duration) || duration <= 0)}
              onPointerDown={(e) => e.stopPropagation()}
              onChange={(e) => {
                if (isLiveStream && (!Number.isFinite(duration) || duration <= 0)) return;
                const next = Number(e.currentTarget.value);
                if (videoRef.current) {
                  videoRef.current.currentTime = next;
                }
                setCurrentTime(next);
              }}
              style={
                {
                  '--played': `${
                    isLiveStream && (!Number.isFinite(duration) || duration <= 0)
                      ? 100
                      : playedPct
                  }%`,
                  '--buffered': `${
                    isLiveStream && (!Number.isFinite(duration) || duration <= 0)
                      ? 100
                      : bufferedPct
                  }%`,
                } as React.CSSProperties
              }
              className="nt-player-progress absolute inset-0 block h-1 w-full cursor-pointer appearance-none"
            />
          </div>

          <div className="flex items-center justify-between px-4 pb-[max(24px,env(safe-area-inset-bottom))] pt-2">
            <div className="flex flex-1 items-center space-x-2 pl-2 sm:space-x-3">
              <button
                type="button"
                aria-label={playing ? 'Pause' : 'Play'}
                onClick={togglePlay}
                className="cursor-pointer transition-transform hover:scale-105"
              >
                {playing ? (
                  <Pause className="h-8 w-8 fill-white" strokeWidth={1.5} />
                ) : (
                  <Play className="h-8 w-8 fill-white" strokeWidth={1.5} />
                )}
              </button>

              <button
                type="button"
                aria-label="Rewind 10 seconds"
                onClick={() => seekBy(-10)}
                className="flex cursor-pointer items-center gap-0.5 rounded px-1.5 py-1 text-xs font-bold transition-transform hover:scale-105"
              >
                <RotateCcw className="h-6 w-6" strokeWidth={1.75} />
                <span>10</span>
              </button>

              <button
                type="button"
                aria-label="Forward 10 seconds"
                onClick={() => seekBy(10)}
                className="flex cursor-pointer items-center gap-0.5 rounded px-1.5 py-1 text-xs font-bold transition-transform hover:scale-105"
              >
                <span>10</span>
                <RotateCw className="h-6 w-6" strokeWidth={1.75} />
              </button>

              <div className="group flex max-w-[130px] items-center gap-1.5">
                <button
                  type="button"
                  aria-label={volume === 0 ? 'Unmute' : 'Mute'}
                  onClick={toggleMute}
                  className="cursor-pointer"
                >
                  {volume === 0 ? (
                    <VolumeX className="h-7 w-7" strokeWidth={2} />
                  ) : (
                    <Volume2 className="h-7 w-7" strokeWidth={1.75} />
                  )}
                </button>
                <input
                  aria-label="Volume"
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={volume}
                  onPointerDown={(e) => e.stopPropagation()}
                  onChange={(e) => {
                    const v = Number(e.currentTarget.value);
                    setVolume(v);
                    if (v > 0) lastVolRef.current = v;
                  }}
                  className="h-1 w-0 cursor-pointer appearance-none rounded-lg bg-white opacity-0 transition-all duration-300 group-hover:w-20 group-hover:opacity-100"
                />
              </div>
            </div>

            <div className="mr-2 flex items-center justify-end space-x-2 sm:mr-4 sm:space-x-3">
              <div ref={settingsRef} className="relative">
                <button
                  type="button"
                  aria-label="Player settings"
                  onClick={() => {
                    setSettingsOpen((v) => !v);
                    setMoreOpen(false);
                    setSettingsView('main');
                  }}
                  className="cursor-pointer transition-transform hover:scale-105"
                >
                  <Settings className="h-7 w-7" strokeWidth={1.6} />
                </button>

                {settingsOpen && (
                  <div
                    onPointerDown={(e) => e.stopPropagation()}
                    className="nt-player-menu absolute bottom-12 right-0 z-50 max-h-[min(70vh,430px)] w-[min(270px,calc(100vw-24px))] overflow-y-auto rounded-lg bg-[#23232a]/95 p-1.5 shadow-2xl backdrop-blur-md"
                  >
                    {settingsView === 'main' && (
                      <div className="space-y-1">
                        <button
                          type="button"
                          onClick={() => setSettingsView('speed')}
                          className="flex min-h-12 w-full cursor-pointer items-center gap-3 rounded-md px-3 py-2 text-left text-sm font-medium hover:bg-white/10"
                        >
                          <Gauge className="h-5 w-5" />
                          <span>Speed</span>
                          <span className="ml-auto text-xs text-[#d9d9da]">
                            {speed === 1 ? 'Normal' : `${speed}x`}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setSettingsView('quality')}
                          className="flex min-h-12 w-full cursor-pointer items-center gap-3 rounded-md px-3 py-2 text-left text-sm font-medium hover:bg-white/10"
                        >
                          <Sliders className="h-5 w-5" />
                          <span>Quality</span>
                          <span className="ml-auto text-xs text-[#d9d9da]">
                            {activeQualityLabel}
                          </span>
                        </button>
                      </div>
                    )}

                    {settingsView === 'speed' && (
                      <div>
                        <button
                          type="button"
                          onClick={() => setSettingsView('main')}
                          className="mb-1 flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-lg px-3 text-left font-semibold hover:bg-white/10"
                        >
                          <ArrowLeft className="h-5 w-5" />
                          <span>Speed</span>
                        </button>
                        <div className="h-px bg-[#31313a]" />
                        {[0.5, 0.75, 1, 1.25, 1.5, 1.75, 2].map((s) => (
                          <button
                            key={s}
                            type="button"
                            onClick={() => handleSpeedChange(s)}
                            className="flex min-h-11 w-full cursor-pointer items-center justify-between rounded-lg px-3 text-sm hover:bg-white/10"
                          >
                            <span>{s === 1 ? 'Normal' : `${s}x`}</span>
                            {speed === s && <Check className="h-4 w-4 text-white" />}
                          </button>
                        ))}
                      </div>
                    )}

                    {settingsView === 'quality' && (
                      <div>
                        <button
                          type="button"
                          onClick={() => setSettingsView('main')}
                          className="mb-1 flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-lg px-3 text-left font-semibold hover:bg-white/10"
                        >
                          <ArrowLeft className="h-5 w-5" />
                          <span>Quality</span>
                        </button>
                        <div className="h-px bg-[#31313a]" />
                        <button
                          type="button"
                          onClick={() => handleQualityChange('auto')}
                          className="flex min-h-11 w-full cursor-pointer items-center justify-between rounded-lg px-3 text-sm hover:bg-white/10"
                        >
                          <span>Auto</span>
                          {selectedQuality === 'auto' && (
                            <Check className="h-4 w-4 text-white" />
                          )}
                        </button>
                        {[...qualities].reverse().map((q) => (
                          <button
                            key={q.id}
                            type="button"
                            onClick={() => handleQualityChange(q.id)}
                            className="flex min-h-11 w-full cursor-pointer items-center justify-between rounded-lg px-3 text-sm hover:bg-white/10"
                          >
                            <span>{q.label}</span>
                            {selectedQuality === q.id && (
                              <Check className="h-4 w-4 text-white" />
                            )}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <button
                type="button"
                aria-label={fullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
                onClick={toggleFullscreen}
                className="grid h-8 w-8 cursor-pointer place-items-center transition-transform hover:scale-105"
              >
                {fullscreen ? (
                  <Minimize className="h-7 w-7" strokeWidth={2} />
                ) : (
                  <Maximize className="h-7 w-7" strokeWidth={2} />
                )}
              </button>
            </div>
          </div>
        </footer>
      </div>
    </div>
  );
}
